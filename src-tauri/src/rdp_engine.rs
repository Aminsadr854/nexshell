use crate::models::HostEntry;
use crate::vault::VaultManager;
use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use ironrdp::connector::{
    connection_activation::ConnectionActivationState, AudioPlaybackMode, BitmapConfig,
    ClientConnector, Config, ConnectorError, ConnectorErrorExt as _, ConnectorResult, Credentials,
    DesktopSize, ServerName,
};
use ironrdp::core::{MonotonicInstant, WriteBuf};
use ironrdp::displaycontrol::client::DisplayControlClient;
use ironrdp::dvc::DrdynvcClient;
use ironrdp::graphics::image_processing::PixelFormat;
use ironrdp::input::{Database, MouseButton, MousePosition, Operation, Scancode, WheelRotations};
use ironrdp::pdu::gcc;
use ironrdp::pdu::geometry::InclusiveRectangle;
use ironrdp::pdu::rdp::capability_sets::{self, BitmapCodecs};
use ironrdp::pdu::rdp::client_info::{CompressionType, PerformanceFlags, TimezoneInfo};
use ironrdp::session::image::DecodedImage;
use ironrdp::session::{ActiveStageBuilder, ActiveStageOutput};
use ironrdp_egfx::client::{GraphicsPipelineClient, GraphicsPipelineHandler};
use ironrdp_egfx::pdu::{CapabilitySet, SurfaceToSurfacePdu};
use ironrdp_tls::CertificateValidation;
use ironrdp_tokio::{
    connect_begin, connect_finalize, mark_as_upgraded, single_sequence_step, split_tokio_framed,
    unsplit_tokio_framed, FramedWrite as _, NetworkClient, TokioFramed,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};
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
    InputBatch(Vec<RdpInputPayload>),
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

/// Shared hardware motion hints reported by Windows's MS-RDPEGFX SurfaceToSurface blits.
#[derive(Debug, Default, Clone, Copy)]
struct MotionHint {
    has_motion: bool,
    dx: i16,
    dy: i16,
    region_x: u16,
    region_y: u16,
    region_w: u16,
    region_h: u16,
}

struct SharedGfxState {
    egfx_active: AtomicBool,
    motion: StdMutex<MotionHint>,
}

impl SharedGfxState {
    fn new() -> Self {
        Self {
            egfx_active: AtomicBool::new(false),
            motion: StdMutex::new(MotionHint::default()),
        }
    }

    fn take_motion(&self) -> MotionHint {
        if let Ok(mut g) = self.motion.lock() {
            std::mem::take(&mut *g)
        } else {
            MotionHint::default()
        }
    }
}

struct NexGfxHandler {
    shared: Arc<SharedGfxState>,
}

impl GraphicsPipelineHandler for NexGfxHandler {
    fn on_capabilities_confirmed(&mut self, _caps: &CapabilitySet) {
        self.shared.egfx_active.store(true, Ordering::Relaxed);
    }

    fn on_surface_to_surface(&mut self, pdu: &SurfaceToSurfacePdu) {
        // Capture exact scroll/pan motion vector from Windows DWM surface copy!
        if pdu.source_surface_id == pdu.destination_surface_id {
            if let Some(dst) = pdu.destination_points.first() {
                let src = &pdu.source_rectangle;
                let w = src.right.saturating_sub(src.left);
                let h = src.bottom.saturating_sub(src.top);
                // Only record meaningful scroll/window shifts (ignore tiny cursor/icon blits)
                if w >= 120 && h >= 120 {
                    let dx = (dst.x as i32 - src.left as i32).clamp(-2000, 2000) as i16;
                    let dy = (dst.y as i32 - src.top as i32).clamp(-2000, 2000) as i16;
                    if dx != 0 || dy != 0 {
                        if let Ok(mut m) = self.shared.motion.lock() {
                            if !m.has_motion {
                                m.has_motion = true;
                                m.dx = dx;
                                m.dy = dy;
                                m.region_x = src.left.min(dst.x);
                                m.region_y = src.top.min(dst.y);
                                m.region_w = w;
                                m.region_h = h;
                            } else {
                                // Accumulate multiple scroll blits within one paced frame
                                m.dx = m.dx.saturating_add(dx);
                                m.dy = m.dy.saturating_add(dy);
                            }
                        }
                    }
                }
            }
        }
    }
}

/// Coalesces dozens of incoming bitmap/EGFX dirty tiles into a compact rect batch per frame tick.
struct DirtyAccumulator {
    rects: Vec<InclusiveRectangle>,
}

impl DirtyAccumulator {
    fn new() -> Self {
        Self {
            rects: Vec::with_capacity(16),
        }
    }

    fn is_empty(&self) -> bool {
        self.rects.is_empty()
    }

    fn clear(&mut self) {
        self.rects.clear();
    }

    fn push(&mut self, incoming: InclusiveRectangle, img_w: u16, img_h: u16) {
        if img_w == 0 || img_h == 0 {
            return;
        }
        let mut r = InclusiveRectangle {
            left: incoming.left.min(img_w - 1),
            top: incoming.top.min(img_h - 1),
            right: incoming.right.min(img_w - 1),
            bottom: incoming.bottom.min(img_h - 1),
        };
        if r.right < r.left || r.bottom < r.top {
            return;
        }

        // Merge with any existing overlapping or closely-adjacent rectangle (within 8px padding)
        let mut merged = true;
        while merged {
            merged = false;
            let mut i = 0;
            while i < self.rects.len() {
                let e = &self.rects[i];
                let overlaps = r.left <= e.right.saturating_add(8)
                    && r.right.saturating_add(8) >= e.left
                    && r.top <= e.bottom.saturating_add(8)
                    && r.bottom.saturating_add(8) >= e.top;
                if overlaps {
                    r = InclusiveRectangle {
                        left: r.left.min(e.left),
                        top: r.top.min(e.top),
                        right: r.right.max(e.right),
                        bottom: r.bottom.max(e.bottom),
                    };
                    self.rects.swap_remove(i);
                    merged = true;
                } else {
                    i += 1;
                }
            }
        }

        self.rects.push(r);

        // Collapse to a single bounding rectangle if fragmented into too many small tiles
        if self.rects.len() > 10 {
            let mut bbox = self.rects[0].clone();
            for item in &self.rects[1..] {
                bbox.left = bbox.left.min(item.left);
                bbox.top = bbox.top.min(item.top);
                bbox.right = bbox.right.max(item.right);
                bbox.bottom = bbox.bottom.max(item.bottom);
            }
            self.rects.clear();
            self.rects.push(bbox);
        }
    }

    fn take(&mut self, img_w: u16, img_h: u16) -> Vec<InclusiveRectangle> {
        if self.rects.is_empty() {
            return Vec::new();
        }
        // If total dirty pixels exceed 70% of desktop, collapse to 1 single contiguous copy
        let total_area = (img_w as u64) * (img_h as u64);
        let dirty_area: u64 = self
            .rects
            .iter()
            .map(|r| (r.right - r.left + 1) as u64 * (r.bottom - r.top + 1) as u64)
            .sum();
        if self.rects.len() > 1 && total_area > 0 && dirty_area * 10 > total_area * 7 {
            let mut bbox = self.rects[0].clone();
            for item in &self.rects[1..] {
                bbox.left = bbox.left.min(item.left);
                bbox.top = bbox.top.min(item.top);
                bbox.right = bbox.right.max(item.right);
                bbox.bottom = bbox.bottom.max(item.bottom);
            }
            self.rects.clear();
            return vec![bbox];
        }
        std::mem::take(&mut self.rects)
    }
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
        self.send_input_batch(session_id, vec![payload]).await
    }

    pub async fn send_input_batch(
        &self,
        session_id: &str,
        payloads: Vec<RdpInputPayload>,
    ) -> Result<()> {
        if payloads.is_empty() {
            return Ok(());
        }
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("RDP session not found"))?
        };
        let _ = tx.send(RdpSessionCmd::InputBatch(payloads)).await;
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
    let shared_gfx = Arc::new(SharedGfxState::new());
    let connect_result =
        establish_rdp_connection(&vault, &host, width, height, shared_gfx.clone()).await;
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
    let mut dirty = DirtyAccumulator::new();
    let session_start = Instant::now();
    let mut last_flush = Instant::now() - Duration::from_millis(20);
    let mut egfx_notified = false;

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
    // 120Hz frame pacer tick (8ms) coalesces bursts of small bitmap tiles into clean frames
    let mut pacer_tick = tokio::time::interval(Duration::from_millis(8));
    pacer_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    'session: loop {
        let (mut reader, mut writer) = split_tokio_framed(framed);
        let mut need_reactivate = false;

        loop {
            tokio::select! {
                biased;

                // Prioritize incoming user input so clicks/scrolls hit the wire immediately
                cmd = cmd_rx.recv() => {
                    match cmd {
                        Some(RdpSessionCmd::InputBatch(batch)) => {
                            let mut ops = Vec::with_capacity(batch.len() * 2);
                            for payload in batch {
                                ops.extend(translate_input_payload(payload));
                            }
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
                                                dirty.push(rect, image.width(), image.height());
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

                pdu_res = reader.read_pdu() => {
                    match pdu_res {
                        Ok((action, payload)) => {
                            let now_ms = session_start.elapsed().as_millis() as u64;
                            let received_at = Some(MonotonicInstant::from_millis(now_ms));

                            match active_stage.process(&mut image, action, &payload, received_at) {
                                Ok(outputs) => {
                                    // Notify UI once MS-RDPEGFX modern Graphics Pipeline confirms
                                    if !egfx_notified && shared_gfx.egfx_active.load(Ordering::Relaxed) {
                                        egfx_notified = true;
                                        let _ = app.emit(
                                            "rdp://egfx",
                                            serde_json::json!({ "sessionId": session_id, "active": true }),
                                        );
                                    }

                                    // Handle EGFX dynamic desktop resize reset
                                    if let Some((new_w, new_h)) = active_stage.take_graphics_output_reset() {
                                        dirty.clear();
                                        let _ = app.emit(
                                            "rdp://resized",
                                            serde_json::json!({
                                                "sessionId": session_id,
                                                "width": new_w,
                                                "height": new_h,
                                            }),
                                        );
                                    }

                                    // Prefer exact damage regions when available, fall back to GraphicsUpdate union
                                    let exact_damage = active_stage.take_damage_regions();
                                    let mut used_exact = false;
                                    if !exact_damage.is_empty() {
                                        used_exact = true;
                                        for r in exact_damage {
                                            dirty.push(r, image.width(), image.height());
                                        }
                                    }

                                    for output in outputs {
                                        match output {
                                            ActiveStageOutput::ResponseFrame(frame) => {
                                                if !frame.is_empty() && writer.write_all(&frame).await.is_err() {
                                                    close_reason = "Write to RDP server failed".into();
                                                    break 'session;
                                                }
                                            }
                                            ActiveStageOutput::GraphicsUpdate(rect) => {
                                                if !used_exact {
                                                    dirty.push(rect, image.width(), image.height());
                                                }
                                            }
                                            ActiveStageOutput::PointerDefault => {
                                                let _ = app.emit(
                                                    "rdp://cursor",
                                                    serde_json::json!({ "sessionId": session_id, "kind": "default" }),
                                                );
                                            }
                                            ActiveStageOutput::PointerHidden => {
                                                let _ = app.emit(
                                                    "rdp://cursor",
                                                    serde_json::json!({ "sessionId": session_id, "kind": "hidden" }),
                                                );
                                            }
                                            ActiveStageOutput::PointerBitmap(ptr) => {
                                                if ptr.width > 0 && ptr.height > 0 && ptr.width <= 128 && ptr.height <= 128 {
                                                    if let Ok(png) = encode_png_rgba(&ptr.bitmap_data, ptr.width as u32, ptr.height as u32) {
                                                        let _ = app.emit(
                                                            "rdp://cursor",
                                                            serde_json::json!({
                                                                "sessionId": session_id,
                                                                "kind": "bitmap",
                                                                "pngB64": B64.encode(png),
                                                                "hotspotX": ptr.hotspot_x,
                                                                "hotspotY": ptr.hotspot_y,
                                                            }),
                                                        );
                                                    }
                                                }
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

                                    // Low-latency immediate flush if >= 8ms passed since last frame push
                                    if !dirty.is_empty() && last_flush.elapsed() >= Duration::from_millis(8) {
                                        let rects = dirty.take(image.width(), image.height());
                                        let motion = shared_gfx.take_motion();
                                        let egfx_on = shared_gfx.egfx_active.load(Ordering::Relaxed);
                                        send_dirty_batch(&frame_channel, &image, &rects, motion, egfx_on);
                                        last_flush = Instant::now();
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

                // Paced flush ensures coalesced tail rects are always delivered within <= 8ms
                _ = pacer_tick.tick() => {
                    if !dirty.is_empty() {
                        let rects = dirty.take(image.width(), image.height());
                        let motion = shared_gfx.take_motion();
                        let egfx_on = shared_gfx.egfx_active.load(Ordering::Relaxed);
                        send_dirty_batch(&frame_channel, &image, &rects, motion, egfx_on);
                        last_flush = Instant::now();
                    }
                }
            }
        }

        // Handle Server Deactivate All (logon transition / dynamic display resize!)
        if need_reactivate {
            dirty.clear();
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
                            if image.width() != desktop_size.width
                                || image.height() != desktop_size.height
                            {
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
    shared_gfx: Arc<SharedGfxState>,
) -> Result<(
    TokioFramed<ironrdp_tls::TlsStream<TcpStream>>,
    ironrdp::connector::ConnectionResult,
)> {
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
        keyboard_layout: 0x0000_0409,
        connection_type: gcc::ConnectionType::Lan,
        ime_file_name: String::new(),
        bitmap: Some(BitmapConfig {
            lossy_compression: true,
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
        performance_flags: PerformanceFlags::DISABLE_WALLPAPER
            | PerformanceFlags::DISABLE_FULLWINDOWDRAG
            | PerformanceFlags::DISABLE_MENUANIMATIONS
            | PerformanceFlags::DISABLE_CURSOR_SHADOW
            | PerformanceFlags::ENABLE_FONT_SMOOTHING,
        license_cache: None,
        timezone_info: TimezoneInfo::default(),
        dynamic_time_zone: None,
        // Enable XCRUSH (RDP 6.1) bulk compression for fast fallback on non-EGFX servers
        compression_type: Some(CompressionType::Rdp61),
        // Hardware client-side cursor: zero mouse lag & zero cursor-induced framebuffer redraws
        enable_server_pointer: true,
        pointer_software_rendering: false,
        multitransport_flags: None,
        // Enable MS-RDPEGFX modern graphics pipeline (ClearCodec, RFX Progressive, SurfaceToSurface!)
        support_dyn_vc_gfx_protocol: true,
        rdp_version: gcc::RdpVersion::V10_12,
    };

    let mut drdynvc = DrdynvcClient::new().with_dynamic_channel(GraphicsPipelineClient::new(
        Box::new(NexGfxHandler { shared: shared_gfx }),
        None,
    ));

    if host.rdp_options.dynamic_resize {
        drdynvc =
            drdynvc.with_dynamic_channel(DisplayControlClient::new(|_caps| Ok(Vec::new())));
    }

    let mut connector = ClientConnector::new(config, client_addr).with_static_channel(drdynvc);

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

/// Multi-Rect Binary Frame Packet v2 sent via zero-overhead Tauri `Channel<InvokeResponseBody>`:
/// Header (20 bytes little-endian):
///   [0..2]   desktop_width (u16)
///   [2..4]   desktop_height (u16)
///   [4..6]   rect_count (u16)
///   [6..8]   scroll_dx (i16)   — hardware scroll delta X from MS-RDPEGFX SurfaceToSurface
///   [8..10]  scroll_dy (i16)   — hardware scroll delta Y from MS-RDPEGFX SurfaceToSurface
///   [10..12] motion_x (u16)
///   [12..14] motion_y (u16)
///   [14..16] motion_w (u16)
///   [16..18] motion_h (u16)
///   [18..20] flags (u16)       — bit 0: EGFX active, bit 1: hardware motion vector valid
/// Body (repeated `rect_count` times):
///   [0..2] x (u16), [2..4] y (u16), [4..6] w (u16), [6..8] h (u16), [8..] tightly packed RGBA8888
fn send_dirty_batch(
    channel: &Channel<InvokeResponseBody>,
    image: &DecodedImage,
    rects: &[InclusiveRectangle],
    motion: MotionHint,
    egfx_active: bool,
) {
    let img_w = image.width();
    let img_h = image.height();
    if img_w == 0 || img_h == 0 || rects.is_empty() {
        return;
    }

    let stride = image.stride();
    let bpp = image.bytes_per_pixel();
    let src = image.data();

    let mut valid_rects: Vec<(u16, u16, usize, usize)> = Vec::with_capacity(rects.len());
    let mut payload_bytes = 20usize;

    for rect in rects {
        let left = rect.left.min(img_w - 1);
        let top = rect.top.min(img_h - 1);
        let right = rect.right.min(img_w - 1);
        let bottom = rect.bottom.min(img_h - 1);
        if right < left || bottom < top {
            continue;
        }
        let w = (right - left + 1) as usize;
        let h = (bottom - top + 1) as usize;
        payload_bytes += 8 + w * h * bpp;
        valid_rects.push((left, top, w, h));
    }

    if valid_rects.is_empty() {
        return;
    }

    let mut flags: u16 = 0;
    if egfx_active {
        flags |= 0x0001;
    }
    if motion.has_motion {
        flags |= 0x0002;
    }

    let mut packet = Vec::with_capacity(payload_bytes);
    packet.extend_from_slice(&img_w.to_le_bytes());
    packet.extend_from_slice(&img_h.to_le_bytes());
    packet.extend_from_slice(&(valid_rects.len() as u16).to_le_bytes());
    packet.extend_from_slice(&motion.dx.to_le_bytes());
    packet.extend_from_slice(&motion.dy.to_le_bytes());
    packet.extend_from_slice(&motion.region_x.to_le_bytes());
    packet.extend_from_slice(&motion.region_y.to_le_bytes());
    packet.extend_from_slice(&motion.region_w.to_le_bytes());
    packet.extend_from_slice(&motion.region_h.to_le_bytes());
    packet.extend_from_slice(&flags.to_le_bytes());

    for (left, top, rect_w, rect_h) in valid_rects {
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
                rotation_units: delta.clamp(-256, 255),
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

/// Optional external OS-native RDP launcher (`mstsc.exe` on Windows, Windows App on macOS).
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dirty_accumulator_merges_overlapping_tiles() {
        let mut acc = DirtyAccumulator::new();
        acc.push(
            InclusiveRectangle {
                left: 0,
                top: 0,
                right: 63,
                bottom: 63,
            },
            1280,
            800,
        );
        acc.push(
            InclusiveRectangle {
                left: 64,
                top: 0,
                right: 127,
                bottom: 63,
            },
            1280,
            800,
        );
        let rects = acc.take(1280, 800);
        assert_eq!(rects.len(), 1);
        assert_eq!(rects[0].left, 0);
        assert_eq!(rects[0].right, 127);
    }
}
