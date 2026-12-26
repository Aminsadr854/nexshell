use crate::models::HostEntry;
use crate::vault::VaultManager;
use anyhow::{anyhow, Context, Result};
use ironrdp::connector::{
    connection_activation::ConnectionActivationState, AudioPlaybackMode, BitmapConfig,
    ClientConnector, Config, ConnectorError, ConnectorErrorExt as _, ConnectorResult, Credentials,
    DesktopSize, ServerName,
};
use ironrdp::core::WriteBuf;
use ironrdp::displaycontrol::client::DisplayControlClient;
use ironrdp::dvc::DrdynvcClient;
use ironrdp::graphics::image_processing::PixelFormat;
use ironrdp::input::{Database, MouseButton, MousePosition, Operation, Scancode, WheelRotations};
use ironrdp::pdu::gcc;
use ironrdp::pdu::geometry::InclusiveRectangle;
use ironrdp::pdu::rdp::capability_sets::{self, BitmapCodecs};
use ironrdp::pdu::rdp::client_info::{PerformanceFlags, TimezoneInfo};
use ironrdp::session::image::DecodedImage;
use ironrdp::session::{ActiveStageBuilder, ActiveStageOutput};
use ironrdp_tls::CertificateValidation;
use ironrdp_tokio::{
    connect_begin, connect_finalize, mark_as_upgraded, single_sequence_step, split_tokio_framed,
    unsplit_tokio_framed, FramedWrite as _, NetworkClient, TokioFramed,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot, Mutex};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RdpInputPayload {
    MouseMove { x: u16, y: u16 },
    MouseDown { button: u8, x: u16, y: u16 },
    MouseUp { button: u8, x: u16, y: u16 },
    Wheel { vertical: bool, delta: i16 },
    KeyDown { scancode: u16 },
    KeyUp { scancode: u16 },
    UnicodeDown { ch: String },
    UnicodeUp { ch: String },
    SendCtrlAltDel,
    SendWinKey,
    SendAltTab,
    TypeText { text: String },
}

enum RdpSessionCmd {
    Input(RdpInputPayload),
    Resize { width: u16, height: u16 },
    Screenshot(oneshot::Sender<Result<Vec<u8>>>),
    Disconnect,
}

struct ActiveRdpSession {
    cmd_tx: mpsc::Sender<RdpSessionCmd>,
}

pub struct RdpManager {
    sessions: Arc<Mutex<HashMap<String, ActiveRdpSession>>>,
}

struct DummyNetworkClient;

impl NetworkClient for DummyNetworkClient {
    async fn send(
        &mut self,
        _network_request: &ironrdp::connector::sspi::generator::NetworkRequest,
    ) -> ConnectorResult<Vec<u8>> {
        Err(ConnectorError::general(
            "External KDC/Kerberos proxy not configured; falling back to NTLM CredSSP",
        ))
    }
}

impl RdpManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn connect(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        host: HostEntry,
        width: Option<u16>,
        height: Option<u16>,
        frame_channel: Channel<InvokeResponseBody>,
    ) -> Result<String> {
        let sessions_ref = self.sessions.clone();
        let (ready_tx, ready_rx) = oneshot::channel::<Result<String>>();

        // IronRDP's async `NetworkClient::send` returns a `!Send` future, so drive each
        // RDP session on its own lightweight single-threaded Tokio runtime.
        std::thread::Builder::new()
            .name("nexshell-rdp".to_string())
            .spawn(move || {
                let rt = match tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                {
                    Ok(rt) => rt,
                    Err(e) => {
                        let _ = ready_tx.send(Err(anyhow!("Failed to start RDP runtime: {e}")));
                        return;
                    }
                };
                rt.block_on(run_rdp_session(
                    sessions_ref,
                    ready_tx,
                    app,
                    vault,
                    host,
                    width,
                    height,
                    frame_channel,
                ));
            })
            .map_err(|e| anyhow!("Failed to spawn RDP worker thread: {e}"))?;

        ready_rx
            .await
            .map_err(|_| anyhow!("RDP worker thread terminated unexpectedly"))?
    }

    pub async fn send_input(&self, session_id: &str, payload: RdpInputPayload) -> Result<()> {
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("RDP session not found"))?
        };
        let _ = tx.send(RdpSessionCmd::Input(payload)).await;
        Ok(())
    }

    pub async fn resize(&self, session_id: &str, width: u16, height: u16) -> Result<()> {
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("RDP session not found"))?
        };
        let _ = tx.send(RdpSessionCmd::Resize { width, height }).await;
        Ok(())
    }

    pub async fn capture_screenshot(&self, session_id: &str) -> Result<Vec<u8>> {
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("RDP session not found"))?
        };
        let (reply_tx, reply_rx) = oneshot::channel();
        tx.send(RdpSessionCmd::Screenshot(reply_tx))
            .await
            .map_err(|_| anyhow!("RDP session closed"))?;
        reply_rx.await.map_err(|_| anyhow!("Screenshot cancelled"))?
    }

    pub async fn disconnect(&self, session_id: &str) -> Result<()> {
        if let Some(sess) = self.sessions.lock().await.remove(session_id) {
            let _ = sess.cmd_tx.send(RdpSessionCmd::Disconnect).await;
        }
        Ok(())
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_rdp_session(
    sessions_ref: Arc<Mutex<HashMap<String, ActiveRdpSession>>>,
    ready_tx: oneshot::Sender<Result<String>>,
    app: AppHandle,
    vault: Arc<VaultManager>,
    host: HostEntry,
    width: Option<u16>,
    height: Option<u16>,
    frame_channel: Channel<InvokeResponseBody>,
) {
    let connect_result = establish_rdp_connection(&vault, &host, width, height).await;
    let (mut framed, conn_res) = match connect_result {
        Ok(res) => res,
        Err(e) => {
            let _ = ready_tx.send(Err(e));
            return;
        }
    };

    let session_id = Uuid::new_v4().to_string();
    let initial_w = conn_res.desktop_size.width;
    let initial_h = conn_res.desktop_size.height;

    let mut image = DecodedImage::new(PixelFormat::RgbA32, initial_w, initial_h);
    let mut active_stage = ActiveStageBuilder {
        static_channels: conn_res.static_channels,
        user_channel_id: conn_res.user_channel_id,
        io_channel_id: conn_res.io_channel_id,
        message_channel_id: conn_res.message_channel_id,
        share_id: conn_res.share_id,
        compression_type: conn_res.compression_type,
        enable_server_pointer: conn_res.enable_server_pointer,
        pointer_software_rendering: conn_res.pointer_software_rendering,
    }
    .build();

    let activation_factory = conn_res.activation_factory;
    let mut input_db = Database::new();

    // Update host last_connected_at
    let hid = host.id.clone();
    let _ = vault
        .update_data(|d| {
            if let Some(h) = d.hosts.iter_mut().find(|x| x.id == hid) {
                h.last_connected_at = Some(chrono::Utc::now());
            }
            Ok(())
        })
        .await;

    let (cmd_tx, mut cmd_rx) = mpsc::channel::<RdpSessionCmd>(256);
    sessions_ref
        .lock()
        .await
        .insert(session_id.clone(), ActiveRdpSession { cmd_tx });

    let _ = app.emit(
        "rdp://connected",
        serde_json::json!({
            "sessionId": session_id,
            "width": initial_w,
            "height": initial_h,
        }),
    );

    if ready_tx.send(Ok(session_id.clone())).is_err() {
        sessions_ref.lock().await.remove(&session_id);
        return;
    }

    let mut close_reason = "RDP session closed".to_string();

    'session: loop {
        let (mut reader, mut writer) = split_tokio_framed(framed);
        let mut need_reactivate = false;

        loop {
            tokio::select! {
                pdu_res = reader.read_pdu() => {
                    match pdu_res {
                        Ok((action, payload)) => {
                            match active_stage.process(&mut image, action, &payload, None) {
                                Ok(outputs) => {
                                    for output in outputs {
                                        match output {
                                            ActiveStageOutput::ResponseFrame(frame) => {
                                                if !frame.is_empty() && writer.write_all(&frame).await.is_err() {
                                                    close_reason = "Write to RDP server failed".into();
                                                    break 'session;
                                                }
                                            }
                                            ActiveStageOutput::GraphicsUpdate(rect) => {
                                                send_dirty_rect(&frame_channel, &image, &rect);
                                            }
                                            ActiveStageOutput::DeactivateAll => {
                                                need_reactivate = true;
                                                break;
                                            }
                                            ActiveStageOutput::Terminate(reason) => {
                                                close_reason = format!("Disconnected: {reason:?}");
                                                break 'session;
                                            }
                                            _ => {}
                                        }
                                    }
                                    if need_reactivate {
                                        break;
                                    }
                                }
                                Err(e) => {
                                    close_reason = format!("RDP protocol error: {e}");
                                    break 'session;
                                }
                            }
                        }
                        Err(e) => {
                            close_reason = format!("RDP connection lost: {e}");
                            break 'session;
                        }
                    }
                }
                cmd = cmd_rx.recv() => {
                    match cmd {
                        Some(RdpSessionCmd::Input(payload)) => {
                            let ops = translate_input_payload(payload);
                            let fastpath_events = input_db.apply(ops);
                            if !fastpath_events.is_empty() {
                                if let Ok(outputs) = active_stage.process_fastpath_input(&mut image, &fastpath_events) {
                                    for out in outputs {
                                        match out {
                                            ActiveStageOutput::ResponseFrame(frame) => {
                                                if !frame.is_empty() {
                                                    let _ = writer.write_all(&frame).await;
                                                }
                                            }
                                            ActiveStageOutput::GraphicsUpdate(rect) => {
                                                send_dirty_rect(&frame_channel, &image, &rect);
                                            }
                                            _ => {}
                                        }
                                    }
                                }
                            }
                        }
                        Some(RdpSessionCmd::Resize { width, height }) => {
                            let w = (width.clamp(640, 3840) & !1) as u32;
                            let h = (height.clamp(480, 2160) & !1) as u32;
                            if let Some(Ok(frame)) = active_stage.encode_resize(w, h, None, None) {
                                let _ = writer.write_all(&frame).await;
                            }
                        }
                        Some(RdpSessionCmd::Screenshot(reply)) => {
                            let _ = reply.send(encode_png_rgba(image.data(), image.width() as u32, image.height() as u32));
                        }
                        Some(RdpSessionCmd::Disconnect) | None => {
                            if let Ok(outputs) = active_stage.graceful_shutdown() {
                                for out in outputs {
                                    if let ActiveStageOutput::ResponseFrame(frame) = out {
                                        let _ = writer.write_all(&frame).await;
                                    }
                                }
                            }
                            close_reason = "Disconnected by user".into();
                            break 'session;
                        }
                    }
                }
            }
        }

        // Handle Server Deactivate All (logon transition / dynamic display resize!)
        if need_reactivate {
            framed = unsplit_tokio_framed(reader, writer);
            let mut seq = activation_factory.create();
            let mut buf = WriteBuf::new();
            let mut reactivated = false;
            loop {
                match single_sequence_step(&mut framed, &mut seq, &mut buf).await {
                    Ok(_) => {
                        if let ConnectionActivationState::Finalized {
                            desktop_size,
                            share_id,
                            static_channel_chunk_size,
                            enable_server_pointer,
                            pointer_software_rendering,
                            ..
                        } = seq.connection_activation_state()
                        {
                            active_stage.reactivate(
                                activation_factory.io_channel_id(),
                                activation_factory.user_channel_id(),
                                share_id,
                                enable_server_pointer,
                                pointer_software_rendering,
                                static_channel_chunk_size,
                            );
                            if image.width() != desktop_size.width || image.height() != desktop_size.height {
                                image = DecodedImage::new(
                                    PixelFormat::RgbA32,
                                    desktop_size.width,
                                    desktop_size.height,
                                );
                                let _ = app.emit(
                                    "rdp://resized",
                                    serde_json::json!({
                                        "sessionId": session_id,
                                        "width": desktop_size.width,
                                        "height": desktop_size.height,
                                    }),
                                );
                            }
                            reactivated = true;
                            break;
                        }
                    }
                    Err(e) => {
                        close_reason = format!("RDP reactivation failed: {e}");
                        break;
                    }
                }
            }
            if !reactivated {
                break 'session;
            }
        } else {
            break 'session;
        }
    }

    sessions_ref.lock().await.remove(&session_id);
    let _ = app.emit(
        "rdp://closed",
        serde_json::json!({
            "sessionId": session_id,
            "reason": close_reason,
        }),
    );
}

async fn establish_rdp_connection(
    vault: &VaultManager,
    host: &HostEntry,
    width: Option<u16>,
    height: Option<u16>,
) -> Result<(
    TokioFramed<ironrdp_tls::TlsStream<TcpStream>>,
    ironrdp::connector::ConnectionResult,
)> {
    // Resolve credentials (including linked Identity)
    let vault_data = vault.get_data().await?;
    let mut username = host.username.clone();
    let mut password = host.password.clone().unwrap_or_default();
    let mut domain = host.rdp_options.domain.clone();

    if let Some(ref ident_id) = host.identity_id {
        if let Some(ident) = vault_data.identities.iter().find(|i| &i.id == ident_id) {
            if username.is_empty() {
                username = ident.username.clone();
            }
            if password.is_empty() {
                if let Some(ref pw) = ident.password {
                    password = pw.clone();
                }
            }
            if domain.is_none() {
                domain = ident.domain.clone();
            }
        }
    }

    // Parse DOMAIN\user if domain wasn't set explicitly
    if domain.as_deref().map(str::trim).unwrap_or("").is_empty() {
        if let Some((dom, usr)) = username.split_once('\\') {
            domain = Some(dom.to_string());
            username = usr.to_string();
        }
    }

    let req_w = width.unwrap_or(host.rdp_options.width).clamp(640, 3840) & !1;
    let req_h = height.unwrap_or(host.rdp_options.height).clamp(480, 2160) & !1;

    let addr = format!("{}:{}", host.hostname, host.port);
    let tcp = tokio::time::timeout(Duration::from_secs(15), TcpStream::connect(&addr))
        .await
        .map_err(|_| anyhow!("RDP connection to {addr} timed out after 15s"))?
        .with_context(|| format!("Cannot reach RDP server {addr}"))?;

    let _ = tcp.set_nodelay(true);
    let client_addr = tcp.local_addr()?;

    #[allow(deprecated)]
    let config = Config {
        desktop_size: DesktopSize {
            width: req_w,
            height: req_h,
        },
        monitor_layout: None,
        desktop_scale_factor: 100,
        desktop_physical_size: None,
        desktop_orientation: None,
        device_scale_factor: None,
        monitor_extended_layout: None,
        relative_mouse_input: false,
        enable_tls: true,
        enable_credssp: host.rdp_options.enable_nla,
        enable_standard_rdp_security: false,
        credentials: Credentials::UsernamePassword { username, password },
        domain: domain.filter(|d| !d.trim().is_empty()),
        client_build: 0,
        client_name: "NexShell".to_string(),
        keyboard_type: gcc::KeyboardType::IBM_ENHANCED,
        keyboard_subtype: 0,
        keyboard_functional_keys_count: 12,
        keyboard_layout: 0x0000_0409, // US English
        connection_type: gcc::ConnectionType::Lan,
        ime_file_name: String::new(),
        bitmap: Some(BitmapConfig {
            lossy_compression: false,
            color_depth: host.rdp_options.color_depth as u32,
            codecs: BitmapCodecs(Vec::new()),
            drawing_orders: false,
        }),
        dig_product_id: String::new(),
        client_dir: "C:\\Windows\\System32\\mstscax.dll".to_string(),
        alternate_shell: String::new(),
        work_dir: String::new(),
        remote_application_mode: false,
        rail_support_level: capability_sets::RailSupportLevel::empty(),
        platform: {
            #[cfg(target_os = "macos")]
            {
                capability_sets::MajorPlatformType::MACINTOSH
            }
            #[cfg(target_os = "windows")]
            {
                capability_sets::MajorPlatformType::WINDOWS
            }
            #[cfg(not(any(target_os = "macos", target_os = "windows")))]
            {
                capability_sets::MajorPlatformType::UNIX
            }
        },
        hardware_id: None,
        request_data: None,
        autologon: true,
        enable_audio_playback: false,
        enable_audio_capture: false,
        redirect_multiple_audio_devices: false,
        audio_playback_mode: Some(AudioPlaybackMode::Disabled),
        performance_flags: PerformanceFlags::default(),
        license_cache: None,
        timezone_info: TimezoneInfo::default(),
        dynamic_time_zone: None,
        compression_type: None,
        enable_server_pointer: true,
        pointer_software_rendering: true,
        multitransport_flags: None,
        support_dyn_vc_gfx_protocol: false,
        rdp_version: gcc::RdpVersion::V5_PLUS,
    };

    let mut connector = ClientConnector::new(config, client_addr);
    if host.rdp_options.dynamic_resize {
        let drdynvc = DrdynvcClient::new()
            .with_dynamic_channel(DisplayControlClient::new(|_caps| Ok(Vec::new())));
        connector = connector.with_static_channel(drdynvc);
    }

    let mut framed = TokioFramed::new(tcp);
    let should_upgrade = connect_begin(&mut framed, &mut connector)
        .await
        .map_err(|e| anyhow!("RDP negotiation failed: {e}"))?;

    let initial_stream = framed.into_inner_no_leftover();
    let cert_policy = if host.rdp_options.ignore_certificate {
        CertificateValidation::DangerouslyAcceptInvalidCertificate
    } else {
        CertificateValidation::Strict
    };

    let (upgraded_stream, server_cert) = ironrdp_tls::upgrade_with_certificate_validation(
        initial_stream,
        &host.hostname,
        cert_policy,
    )
    .await
    .map_err(|e| anyhow!("RDP TLS handshake failed: {e}"))?;

    let server_public_key = ironrdp_tls::extract_tls_server_public_key(&server_cert)
        .ok_or_else(|| anyhow!("Missing server public key in RDP TLS certificate"))?
        .to_vec();

    let upgraded = mark_as_upgraded(should_upgrade, &mut connector);
    let mut upgraded_framed = TokioFramed::new(upgraded_stream);
    let mut net_client = DummyNetworkClient;

    let outcome = connect_finalize(
        upgraded,
        connector,
        &mut upgraded_framed,
        &mut net_client,
        ServerName::new(&host.hostname),
        server_public_key,
        None,
    )
    .await
    .map_err(|e| anyhow!("RDP authentication / connection finalization failed: {e}"))?;

    let conn_res = outcome
        .into_connected()
        .map_err(|e| anyhow!("RDP server redirection not followed: {e}"))?;

    Ok((upgraded_framed, conn_res))
}

/// Binary packet format sent via zero-overhead Tauri `Channel<InvokeResponseBody>`:
/// Header (12 bytes little-endian):
///   [0..2]  desktop_width (u16)
///   [2..4]  desktop_height (u16)
///   [4..6]  rect_x (u16)
///   [6..8]  rect_y (u16)
///   [8..10] rect_w (u16)
///   [10..12] rect_h (u16)
/// Payload:
///   [12..]  tightly packed RGBA8888 pixels (rect_w * rect_h * 4 bytes)
fn send_dirty_rect(
    channel: &Channel<InvokeResponseBody>,
    image: &DecodedImage,
    rect: &InclusiveRectangle,
) {
    let img_w = image.width();
    let img_h = image.height();
    if img_w == 0 || img_h == 0 {
        return;
    }

    let left = rect.left.min(img_w.saturating_sub(1));
    let top = rect.top.min(img_h.saturating_sub(1));
    let right = rect.right.min(img_w.saturating_sub(1));
    let bottom = rect.bottom.min(img_h.saturating_sub(1));

    if right < left || bottom < top {
        return;
    }

    let rect_w = (right - left + 1) as usize;
    let rect_h = (bottom - top + 1) as usize;
    let stride = image.stride();
    let bpp = image.bytes_per_pixel();
    let src = image.data();

    let mut packet = Vec::with_capacity(12 + rect_w * rect_h * bpp);
    packet.extend_from_slice(&img_w.to_le_bytes());
    packet.extend_from_slice(&img_h.to_le_bytes());
    packet.extend_from_slice(&left.to_le_bytes());
    packet.extend_from_slice(&top.to_le_bytes());
    packet.extend_from_slice(&(rect_w as u16).to_le_bytes());
    packet.extend_from_slice(&(rect_h as u16).to_le_bytes());

    let row_bytes = rect_w * bpp;
    for row in 0..rect_h {
        let start = (top as usize + row) * stride + (left as usize) * bpp;
        let end = start + row_bytes;
        if end <= src.len() {
            packet.extend_from_slice(&src[start..end]);
        }
    }

    let _ = channel.send(InvokeResponseBody::Raw(packet));
}

fn translate_input_payload(payload: RdpInputPayload) -> Vec<Operation> {
    match payload {
        RdpInputPayload::MouseMove { x, y } => vec![Operation::MouseMove(MousePosition { x, y })],
        RdpInputPayload::MouseDown { button, x, y } => {
            let mut ops = vec![Operation::MouseMove(MousePosition { x, y })];
            if let Some(btn) = MouseButton::from_web_button(button) {
                ops.push(Operation::MouseButtonPressed(btn));
            }
            ops
        }
        RdpInputPayload::MouseUp { button, x, y } => {
            let mut ops = vec![Operation::MouseMove(MousePosition { x, y })];
            if let Some(btn) = MouseButton::from_web_button(button) {
                ops.push(Operation::MouseButtonReleased(btn));
            }
            ops
        }
        RdpInputPayload::Wheel { vertical, delta } => vec![Operation::WheelRotations(
            WheelRotations {
                is_vertical: vertical,
                rotation_units: delta,
            },
        )],
        RdpInputPayload::KeyDown { scancode } => {
            vec![Operation::KeyPressed(Scancode::from_u16(scancode))]
        }
        RdpInputPayload::KeyUp { scancode } => {
            vec![Operation::KeyReleased(Scancode::from_u16(scancode))]
        }
        RdpInputPayload::UnicodeDown { ch } => ch
            .chars()
            .next()
            .map(|c| vec![Operation::UnicodeKeyPressed(c)])
            .unwrap_or_default(),
        RdpInputPayload::UnicodeUp { ch } => ch
            .chars()
            .next()
            .map(|c| vec![Operation::UnicodeKeyReleased(c)])
            .unwrap_or_default(),
        RdpInputPayload::SendCtrlAltDel => {
            let ctrl = Scancode::from_u16(0x001D);
            let alt = Scancode::from_u16(0x0038);
            let del = Scancode::from_u16(0xE053);
            vec![
                Operation::KeyPressed(ctrl),
                Operation::KeyPressed(alt),
                Operation::KeyPressed(del),
                Operation::KeyReleased(del),
                Operation::KeyReleased(alt),
                Operation::KeyReleased(ctrl),
            ]
        }
        RdpInputPayload::SendWinKey => {
            let win = Scancode::from_u16(0xE05B);
            vec![Operation::KeyPressed(win), Operation::KeyReleased(win)]
        }
        RdpInputPayload::SendAltTab => {
            let alt = Scancode::from_u16(0x0038);
            let tab = Scancode::from_u16(0x000F);
            vec![
                Operation::KeyPressed(alt),
                Operation::KeyPressed(tab),
                Operation::KeyReleased(tab),
                Operation::KeyReleased(alt),
            ]
        }
        RdpInputPayload::TypeText { text } => {
            let mut ops = Vec::with_capacity(text.len() * 2);
            for c in text.chars() {
                if c == '\n' {
                    let enter = Scancode::from_u16(0x001C);
                    ops.push(Operation::KeyPressed(enter));
                    ops.push(Operation::KeyReleased(enter));
                } else if c != '\r' {
                    ops.push(Operation::UnicodeKeyPressed(c));
                    ops.push(Operation::UnicodeKeyReleased(c));
                }
            }
            ops
        }
    }
}

fn encode_png_rgba(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header()?;
        writer.write_image_data(rgba)?;
    }
    Ok(out)
}

/// Optional external OS-native RDP launcher (`mstsc.exe` on Windows, Windows App / `xfreerdp` on macOS).
pub fn launch_native_rdp(host: &HostEntry) -> Result<String> {
    let rdp_dir = std::env::temp_dir().join("nexshell-rdp");
    std::fs::create_dir_all(&rdp_dir)?;
    let rdp_file = rdp_dir.join(format!("{}.rdp", host.id));

    let full_user = match host.rdp_options.domain.as_deref().filter(|d| !d.is_empty()) {
        Some(dom) => format!("{dom}\\{}", host.username),
        None => host.username.clone(),
    };

    let content = format!(
        "full address:s:{}:{}\r\nusername:s:{}\r\ndesktopwidth:i:{}\r\ndesktopheight:i:{}\r\nsmart sizing:i:1\r\ndynamic resolution:i:{}\r\nredirectclipboard:i:{}\r\nauthentication level:i:{}\r\nenablecredsspsupport:i:{}\r\n",
        host.hostname,
        host.port,
        full_user,
        host.rdp_options.width,
        host.rdp_options.height,
        if host.rdp_options.dynamic_resize { 1 } else { 0 },
        if host.rdp_options.clipboard { 1 } else { 0 },
        if host.rdp_options.ignore_certificate { 0 } else { 2 },
        if host.rdp_options.enable_nla { 1 } else { 0 },
    );

    std::fs::write(&rdp_file, content)?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("mstsc")
            .arg(&rdp_file)
            .spawn()
            .context("Failed to launch Windows mstsc.exe")?;
        return Ok("Launched native Windows Remote Desktop (mstsc.exe)".into());
    }

    #[cfg(target_os = "macos")]
    {
        // Try default .rdp handler (Windows App / Microsoft Remote Desktop), fallback to xfreerdp if installed
        let opened = std::process::Command::new("open").arg(&rdp_file).status();
        if matches!(opened, Ok(s) if s.success()) {
            return Ok("Opened .rdp profile in macOS Remote Desktop app".into());
        }
        return Err(anyhow!(
            "No native macOS .rdp app registered. Use NexShell's built-in IronRDP tab or install Windows App."
        ));
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::process::Command::new("xdg-open").arg(&rdp_file).spawn()?;
        Ok("Opened .rdp file with system handler".into())
    }
}
