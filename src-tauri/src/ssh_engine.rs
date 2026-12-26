use crate::models::{
    ActiveTunnelInfo, AuthMethod, HostEntry, HostKeyPrompt, KnownHostEntry, PortForwardRule,
    ServerTelemetry, TunnelKind,
};
use crate::vault::VaultManager;
use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use russh::client::{self, ChannelOpenHandle, Config, Handle, Handler, KeyboardInteractiveAuthResponse, Msg};
use russh::keys::{
    decode_secret_key, load_secret_key, ssh_key::HashAlg, PrivateKeyWithHashAlg,
    PublicKeyOrCertificate,
};
use russh::{Channel, ChannelMsg, ChannelOpenFailure, Disconnect};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot, Mutex};
use uuid::Uuid;

pub struct ResolvedSshAuth {
    pub username: String,
    pub auth_method: AuthMethod,
    pub password: Option<String>,
    pub private_key_pem: Option<String>,
    pub key_path: Option<String>,
    pub passphrase: Option<String>,
}

pub struct RemoteForwardTarget {
    pub target_host: String,
    pub target_port: u16,
    pub stats: Arc<TunnelStats>,
}

pub struct TunnelStats {
    pub active_connections: AtomicU64,
    pub bytes_tx: AtomicU64,
    pub bytes_rx: AtomicU64,
}

impl TunnelStats {
    pub fn new() -> Self {
        Self {
            active_connections: AtomicU64::new(0),
            bytes_tx: AtomicU64::new(0),
            bytes_rx: AtomicU64::new(0),
        }
    }
}

pub struct NexSshHandler {
    pub host_port: String,
    pub verify_host_keys: bool,
    pub app: AppHandle,
    pub vault: Arc<VaultManager>,
    pub pending_host_keys: Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>,
    pub remote_forwards: Arc<Mutex<HashMap<u32, RemoteForwardTarget>>>,
}

impl Handler for NexSshHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let pubkey = server_public_key.public_key();
        let fingerprint = pubkey.fingerprint(HashAlg::Sha256).to_string();
        let algorithm = pubkey.algorithm().to_string();
        let pub_b64 = pubkey.to_openssh().unwrap_or_default();

        if !self.verify_host_keys {
            return Ok(true);
        }

        // Check stored known_hosts in vault
        if let Ok(vault_data) = self.vault.get_data().await {
            if let Some(existing) = vault_data
                .known_hosts
                .iter()
                .find(|kh| kh.host_port == self.host_port)
            {
                if existing.fingerprint == fingerprint {
                    let hp = self.host_port.clone();
                    let _ = self
                        .vault
                        .update_data(|d| {
                            if let Some(e) = d.known_hosts.iter_mut().find(|k| k.host_port == hp) {
                                e.last_seen_at = Utc::now();
                            }
                            Ok(())
                        })
                        .await;
                    return Ok(true);
                }

                // Fingerprint mismatch! Ask user explicitly
                let req_id = Uuid::new_v4().to_string();
                let (tx, rx) = oneshot::channel();
                self.pending_host_keys
                    .lock()
                    .await
                    .insert(req_id.clone(), tx);

                let _ = self.app.emit(
                    "ssh://host-key-prompt",
                    HostKeyPrompt {
                        request_id: req_id.clone(),
                        host_port: self.host_port.clone(),
                        algorithm: algorithm.clone(),
                        fingerprint: fingerprint.clone(),
                        public_key_base64: pub_b64.clone(),
                        status: "mismatch".to_string(),
                        previous_fingerprint: Some(existing.fingerprint.clone()),
                    },
                );

                let accepted = tokio::time::timeout(Duration::from_secs(90), rx)
                    .await
                    .ok()
                    .and_then(|r| r.ok())
                    .unwrap_or(false);

                self.pending_host_keys.lock().await.remove(&req_id);

                if accepted {
                    let hp = self.host_port.clone();
                    let _ = self
                        .vault
                        .update_data(|d| {
                            if let Some(e) = d.known_hosts.iter_mut().find(|k| k.host_port == hp) {
                                e.algorithm = algorithm;
                                e.fingerprint = fingerprint;
                                e.public_key_base64 = pub_b64;
                                e.last_seen_at = Utc::now();
                            }
                            Ok(())
                        })
                        .await;
                }
                return Ok(accepted);
            }
        }

        // First time seeing this host (TOFU prompt)
        let req_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        self.pending_host_keys
            .lock()
            .await
            .insert(req_id.clone(), tx);

        let _ = self.app.emit(
            "ssh://host-key-prompt",
            HostKeyPrompt {
                request_id: req_id.clone(),
                host_port: self.host_port.clone(),
                algorithm: algorithm.clone(),
                fingerprint: fingerprint.clone(),
                public_key_base64: pub_b64.clone(),
                status: "unknown".to_string(),
                previous_fingerprint: None,
            },
        );

        let accepted = tokio::time::timeout(Duration::from_secs(90), rx)
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or(false);

        self.pending_host_keys.lock().await.remove(&req_id);

        if accepted {
            let hp = self.host_port.clone();
            let now = Utc::now();
            let _ = self
                .vault
                .update_data(|d| {
                    d.known_hosts.push(KnownHostEntry {
                        id: Uuid::new_v4().to_string(),
                        host_port: hp,
                        algorithm,
                        fingerprint,
                        public_key_base64: pub_b64,
                        added_at: now,
                        last_seen_at: now,
                    });
                    Ok(())
                })
                .await;
        }

        Ok(accepted)
    }

    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: Channel<Msg>,
        _connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: ChannelOpenHandle,
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let target = {
            let guard = self.remote_forwards.lock().await;
            guard.get(&connected_port).map(|t| {
                (
                    t.target_host.clone(),
                    t.target_port,
                    t.stats.clone(),
                )
            })
        };

        let Some((target_host, target_port, stats)) = target else {
            let _ = reply.reject(ChannelOpenFailure::AdministrativelyProhibited).await;
            return Ok(());
        };

        let _ = reply.accept().await;
        tokio::spawn(async move {
            stats.active_connections.fetch_add(1, Ordering::Relaxed);
            if let Ok(mut tcp) = TcpStream::connect((target_host.as_str(), target_port)).await {
                let mut ssh_stream = channel.into_stream();
                if let Ok((tx, rx)) = tokio::io::copy_bidirectional(&mut ssh_stream, &mut tcp).await {
                    stats.bytes_tx.fetch_add(tx, Ordering::Relaxed);
                    stats.bytes_rx.fetch_add(rx, Ordering::Relaxed);
                }
            }
            stats.active_connections.fetch_sub(1, Ordering::Relaxed);
        });

        Ok(())
    }
}

enum ShellCommand {
    Input(Vec<u8>),
    Resize { cols: u32, rows: u32 },
    Close,
}

#[allow(dead_code)]
pub struct ActiveSshSession {
    pub session_id: String,
    pub host_id: String,
    pub handle: Arc<Mutex<Handle<NexSshHandler>>>,
    cmd_tx: mpsc::Sender<ShellCommand>,
}

struct ActiveTunnelRuntime {
    info: ActiveTunnelInfo,
    stats: Arc<TunnelStats>,
    cancel_tx: Option<oneshot::Sender<()>>,
    handle: Option<Arc<Mutex<Handle<NexSshHandler>>>>,
    remote_forwards: Arc<Mutex<HashMap<u32, RemoteForwardTarget>>>,
}

pub struct SshManager {
    sessions: Arc<Mutex<HashMap<String, ActiveSshSession>>>,
    tunnels: Arc<Mutex<HashMap<String, ActiveTunnelRuntime>>>,
    pending_host_keys: Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>,
}

impl SshManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            tunnels: Arc::new(Mutex::new(HashMap::new())),
            pending_host_keys: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn respond_host_key(&self, request_id: &str, accept: bool) -> Result<()> {
        if let Some(tx) = self.pending_host_keys.lock().await.remove(request_id) {
            let _ = tx.send(accept);
        }
        Ok(())
    }

    pub async fn get_session_handle(&self, session_id: &str) -> Option<Arc<Mutex<Handle<NexSshHandler>>>> {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .map(|s| s.handle.clone())
    }

    /// Resolve credentials for a host (checking linked Identity or SSH Key in vault).
    pub async fn resolve_auth(vault: &VaultManager, host: &HostEntry) -> Result<ResolvedSshAuth> {
        let data = vault.get_data().await?;
        let mut username = host.username.clone();
        let mut auth_method = host.auth_method.clone();
        let mut password = host.password.clone();
        let mut key_id = host.key_id.clone();
        let key_path = host.key_path.clone();
        let mut passphrase = host.key_passphrase.clone();

        if let Some(ref ident_id) = host.identity_id {
            if let Some(ident) = data.identities.iter().find(|i| &i.id == ident_id) {
                if username.is_empty() {
                    username = ident.username.clone();
                }
                auth_method = ident.auth_method.clone();
                if password.is_none() {
                    password = ident.password.clone();
                }
                if key_id.is_none() {
                    key_id = ident.key_id.clone();
                }
            }
        }

        let mut private_key_pem = None;
        if let Some(ref kid) = key_id {
            if let Some(k) = data.ssh_keys.iter().find(|k| &k.id == kid) {
                private_key_pem = Some(k.private_key_pem.clone());
                if passphrase.is_none() {
                    passphrase = k.passphrase.clone();
                }
            }
        }

        Ok(ResolvedSshAuth {
            username,
            auth_method,
            password,
            private_key_pem,
            key_path,
            passphrase,
        })
    }

    /// Establish an authenticated `russh` client Handle (with optional ProxyJump bastion chaining).
    pub async fn connect_handle(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        host: &HostEntry,
        remote_forwards: Arc<Mutex<HashMap<u32, RemoteForwardTarget>>>,
    ) -> Result<Handle<NexSshHandler>> {
        let vault_data = vault.get_data().await?;
        let verify_host_keys = vault_data.settings.verify_host_keys;

        let mut config = Config::default();
        if host.ssh_options.keepalive_secs > 0 {
            config.keepalive_interval = Some(Duration::from_secs(host.ssh_options.keepalive_secs));
            config.keepalive_max = 3;
        }
        config.inactivity_timeout = None;
        let config = Arc::new(config);

        let handler = NexSshHandler {
            host_port: format!("{}:{}", host.hostname, host.port),
            verify_host_keys,
            app: app.clone(),
            vault: vault.clone(),
            pending_host_keys: self.pending_host_keys.clone(),
            remote_forwards: remote_forwards.clone(),
        };

        let mut session = if let Some(ref jump_id) = host.ssh_options.jump_host_id {
            let jump_host = vault_data
                .hosts
                .iter()
                .find(|h| &h.id == jump_id)
                .cloned()
                .ok_or_else(|| anyhow!("Jump host not found in vault"))?;

            let jump_handle = Box::pin(self.connect_handle(
                app.clone(),
                vault.clone(),
                &jump_host,
                Arc::new(Mutex::new(HashMap::new())),
            ))
            .await
            .context("Failed to connect to Jump/Bastion host")?;

            let direct_ch = jump_handle
                .channel_open_direct_tcpip(&host.hostname, host.port as u32, "127.0.0.1", 0)
                .await
                .context("Jump host refused direct-tcpip forwarding to target")?;

            let stream = direct_ch.into_stream();
            client::connect_stream(config, stream, handler)
                .await
                .map_err(|e| anyhow!("SSH handshake through jump host failed: {e}"))?
        } else {
            let addr = format!("{}:{}", host.hostname, host.port);
            tokio::time::timeout(
                Duration::from_secs(20),
                client::connect(config, addr.as_str(), handler),
            )
            .await
            .map_err(|_| anyhow!("Connection to {addr} timed out after 20s"))?
            .map_err(|e| anyhow!("SSH connection failed: {e}"))?
        };

        let auth = Self::resolve_auth(&vault, host).await?;
        authenticate_session(&mut session, &auth).await?;

        // Update last_connected_at timestamp
        let hid = host.id.clone();
        let _ = vault
            .update_data(|d| {
                if let Some(h) = d.hosts.iter_mut().find(|x| x.id == hid) {
                    h.last_connected_at = Some(Utc::now());
                }
                Ok(())
            })
            .await;

        Ok(session)
    }

    /// Open a full interactive PTY SSH session and stream terminal I/O via Tauri events.
    pub async fn open_shell_session(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        host: HostEntry,
        cols: u32,
        rows: u32,
    ) -> Result<String> {
        let session_id = Uuid::new_v4().to_string();
        let remote_forwards = Arc::new(Mutex::new(HashMap::new()));
        let handle = self
            .connect_handle(app.clone(), vault.clone(), &host, remote_forwards)
            .await?;

        let mut channel = handle
            .channel_open_session()
            .await
            .map_err(|e| anyhow!("Failed to open SSH session channel: {e}"))?;

        let term = if host.ssh_options.term_type.is_empty() {
            "xterm-256color"
        } else {
            &host.ssh_options.term_type
        };

        channel
            .request_pty(false, term, cols.max(20), rows.max(6), 0, 0, &[])
            .await
            .map_err(|e| anyhow!("PTY allocation failed: {e}"))?;

        for (k, v) in &host.ssh_options.environment {
            let _ = channel.set_env(false, k, v).await;
        }

        channel
            .request_shell(false)
            .await
            .map_err(|e| anyhow!("Shell request failed: {e}"))?;

        if let Some(ref startup) = host.ssh_options.startup_command {
            if !startup.trim().is_empty() {
                let mut cmd_bytes = startup.as_bytes().to_vec();
                cmd_bytes.push(b'\n');
                let _ = channel.data(&cmd_bytes[..]).await;
            }
        }

        let handle_arc = Arc::new(Mutex::new(handle));
        let (cmd_tx, mut cmd_rx) = mpsc::channel::<ShellCommand>(256);

        let sid = session_id.clone();
        let sessions_ref = self.sessions.clone();
        let handle_for_close = handle_arc.clone();

        tokio::spawn(async move {
            let mut close_reason = "Remote shell closed".to_string();
            loop {
                tokio::select! {
                    msg = channel.wait() => {
                        match msg {
                            Some(ChannelMsg::Data { data }) => {
                                let _ = app.emit("terminal://data", serde_json::json!({
                                    "sessionId": sid,
                                    "dataB64": B64.encode(data.as_ref()),
                                }));
                            }
                            Some(ChannelMsg::ExtendedData { data, .. }) => {
                                let _ = app.emit("terminal://data", serde_json::json!({
                                    "sessionId": sid,
                                    "dataB64": B64.encode(data.as_ref()),
                                }));
                            }
                            Some(ChannelMsg::ExitStatus { exit_status }) => {
                                close_reason = format!("Session exited with status {exit_status}");
                            }
                            Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => {
                                break;
                            }
                            _ => {}
                        }
                    }
                    cmd = cmd_rx.recv() => {
                        match cmd {
                            Some(ShellCommand::Input(bytes)) => {
                                if channel.data(&bytes[..]).await.is_err() {
                                    break;
                                }
                            }
                            Some(ShellCommand::Resize { cols, rows }) => {
                                let _ = channel.window_change(cols.max(10), rows.max(4), 0, 0).await;
                            }
                            Some(ShellCommand::Close) | None => {
                                let _ = channel.eof().await;
                                let _ = channel.close().await;
                                close_reason = "Disconnected by user".to_string();
                                break;
                            }
                        }
                    }
                }
            }

            {
                let h = handle_for_close.lock().await;
                let _ = h.disconnect(Disconnect::ByApplication, "", "en").await;
            }
            sessions_ref.lock().await.remove(&sid);
            let _ = app.emit(
                "terminal://closed",
                serde_json::json!({
                    "sessionId": sid,
                    "reason": close_reason,
                }),
            );
        });

        self.sessions.lock().await.insert(
            session_id.clone(),
            ActiveSshSession {
                session_id: session_id.clone(),
                host_id: host.id,
                handle: handle_arc,
                cmd_tx,
            },
        );

        Ok(session_id)
    }

    pub async fn send_input(&self, session_id: &str, data: Vec<u8>) -> Result<()> {
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("SSH session not found"))?
        };
        tx.send(ShellCommand::Input(data))
            .await
            .map_err(|_| anyhow!("SSH session channel closed"))?;
        Ok(())
    }

    pub async fn resize(&self, session_id: &str, cols: u32, rows: u32) -> Result<()> {
        let tx = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.cmd_tx.clone())
                .ok_or_else(|| anyhow!("SSH session not found"))?
        };
        let _ = tx.send(ShellCommand::Resize { cols, rows }).await;
        Ok(())
    }

    pub async fn close_session(&self, session_id: &str) -> Result<()> {
        if let Some(sess) = self.sessions.lock().await.remove(session_id) {
            let _ = sess.cmd_tx.send(ShellCommand::Close).await;
        }
        Ok(())
    }

    /// Execute a one-shot command on an active SSH session channel.
    pub async fn exec_on_session(&self, session_id: &str, command: &str) -> Result<String> {
        let handle_arc = self
            .get_session_handle(session_id)
            .await
            .ok_or_else(|| anyhow!("SSH session not found"))?;
        let mut channel = {
            let handle = handle_arc.lock().await;
            handle
                .channel_open_session()
                .await
                .map_err(|e| anyhow!("Exec channel open failed: {e}"))?
        };
        channel
            .exec(true, command)
            .await
            .map_err(|e| anyhow!("Exec request failed: {e}"))?;

        let mut output = Vec::new();
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } => output.extend_from_slice(&data),
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
        Ok(String::from_utf8_lossy(&output).to_string())
    }

    /// Lightweight Linux/Unix live server resource telemetry collector (runs cleanly over an exec channel).
    pub async fn collect_telemetry(&self, session_id: &str) -> Result<ServerTelemetry> {
        let script = r#"sh -c '
HN=$(hostname 2>/dev/null || echo unknown)
OS=$(grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d "\"" || uname -sr)
UP=$(uptime -p 2>/dev/null || uptime | sed "s/.*up //;s/, *[0-9]* user.*//")
LOAD=$(cat /proc/loadavg 2>/dev/null | awk "{print \$1\" \"\$2\" \"\$3}" || uptime | awk -F"load average:" "{print \$2}" | xargs)
CPU=$(top -bn1 2>/dev/null | awk "/Cpu\(s\)/{print 100-\$8; exit}" || awk "/^cpu /{u=\$2+\$4; t=\$2+\$4+\$5; if(t>0) printf \"%.1f\", u*100/t}" /proc/stat 2>/dev/null || echo 0)
MEM=$(free -m 2>/dev/null | awk "/^Mem:/{print \$3\" \"\$2}" || echo "0 0")
DISK=$(df -kP / 2>/dev/null | awk "NR==2{printf \"%.2f %.2f %.1f\", \$3/1048576, \$2/1048576, (\$3*100)/(\$2>0?\$2:1)}" || echo "0 0 0")
printf "%s\n%s\n%s\n%s\n%s\n%s\n%s\n" "$HN" "$OS" "$UP" "$LOAD" "$CPU" "$MEM" "$DISK"
'"#;

        let raw = tokio::time::timeout(
            Duration::from_secs(6),
            self.exec_on_session(session_id, script),
        )
        .await
        .map_err(|_| anyhow!("Telemetry sample timed out"))??;

        let lines: Vec<&str> = raw.lines().collect();
        let get = |i: usize| lines.get(i).copied().unwrap_or("").trim().to_string();

        let hostname = get(0);
        let os_name = get(1);
        let uptime = get(2);
        let load_avg = get(3);
        let cpu_percent = get(4).parse::<f32>().unwrap_or(0.0).clamp(0.0, 100.0);

        let mem_line = get(5);
        let mem_parts: Vec<&str> = mem_line.split_whitespace().collect();
        let mem_used_mb = mem_parts.first().and_then(|s| s.parse().ok()).unwrap_or(0);
        let mem_total_mb = mem_parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0);

        let disk_line = get(6);
        let disk_parts: Vec<&str> = disk_line.split_whitespace().collect();
        let disk_used_gb = disk_parts.first().and_then(|s| s.parse().ok()).unwrap_or(0.0);
        let disk_total_gb = disk_parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0.0);
        let disk_percent = disk_parts.get(2).and_then(|s| s.parse().ok()).unwrap_or(0.0);

        Ok(ServerTelemetry {
            session_id: session_id.to_string(),
            hostname,
            os_name,
            uptime,
            load_avg,
            cpu_percent,
            mem_used_mb,
            mem_total_mb,
            disk_used_gb,
            disk_total_gb,
            disk_percent,
            sampled_at: Utc::now(),
        })
    }

    /// Deploy a public key to a remote server's `~/.ssh/authorized_keys` (`ssh-copy-id` equivalent).
    pub async fn deploy_public_key(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        host: HostEntry,
        public_key: String,
    ) -> Result<String> {
        let remote_forwards = Arc::new(Mutex::new(HashMap::new()));
        let handle = self
            .connect_handle(app, vault, &host, remote_forwards)
            .await?;

        let clean_key = public_key.trim().replace('\'', "'\\''");
        let cmd = format!(
            "mkdir -p ~/.ssh && chmod 700 ~/.ssh && grep -qxF '{clean_key}' ~/.ssh/authorized_keys 2>/dev/null || echo '{clean_key}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo OK"
        );

        let mut ch = handle.channel_open_session().await?;
        ch.exec(true, cmd).await?;
        let mut out = Vec::new();
        while let Some(msg) = ch.wait().await {
            match msg {
                ChannelMsg::Data { data } => out.extend_from_slice(&data),
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
        let _ = handle.disconnect(Disconnect::ByApplication, "", "en").await;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    }

    /// Start a Local (`-L`), Remote (`-R`), or Dynamic SOCKS5 (`-D`) SSH port-forwarding tunnel.
    pub async fn start_tunnel(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        rule: PortForwardRule,
        host: HostEntry,
    ) -> Result<ActiveTunnelInfo> {
        let tunnel_id = Uuid::new_v4().to_string();
        let remote_forwards = Arc::new(Mutex::new(HashMap::new()));
        let handle = self
            .connect_handle(app.clone(), vault, &host, remote_forwards.clone())
            .await?;
        let handle_arc = Arc::new(Mutex::new(handle));
        let stats = Arc::new(TunnelStats::new());
        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();

        let bind_addr = if rule.bind_address.is_empty() {
            "127.0.0.1".to_string()
        } else {
            rule.bind_address.clone()
        };

        match rule.kind {
            TunnelKind::Local => {
                let listener = TcpListener::bind((bind_addr.as_str(), rule.bind_port))
                    .await
                    .with_context(|| {
                        format!("Failed to bind local port {}:{}", bind_addr, rule.bind_port)
                    })?;
                let target_host = rule.target_host.clone();
                let target_port = rule.target_port as u32;
                let h_clone = handle_arc.clone();
                let stats_clone = stats.clone();

                tokio::spawn(async move {
                    loop {
                        tokio::select! {
                            _ = &mut cancel_rx => break,
                            accepted = listener.accept() => {
                                let Ok((mut tcp, peer)) = accepted else { break; };
                                let h = h_clone.clone();
                                let th = target_host.clone();
                                let st = stats_clone.clone();
                                tokio::spawn(async move {
                                    st.active_connections.fetch_add(1, Ordering::Relaxed);
                                    let ch_res = {
                                        let guard = h.lock().await;
                                        guard.channel_open_direct_tcpip(
                                            &th,
                                            target_port,
                                            &peer.ip().to_string(),
                                            peer.port() as u32,
                                        ).await
                                    };
                                    if let Ok(ch) = ch_res {
                                        let mut ssh_stream = ch.into_stream();
                                        if let Ok((tx, rx)) = tokio::io::copy_bidirectional(&mut tcp, &mut ssh_stream).await {
                                            st.bytes_tx.fetch_add(tx, Ordering::Relaxed);
                                            st.bytes_rx.fetch_add(rx, Ordering::Relaxed);
                                        }
                                    }
                                    st.active_connections.fetch_sub(1, Ordering::Relaxed);
                                });
                            }
                        }
                    }
                    let h = h_clone.lock().await;
                    let _ = h.disconnect(Disconnect::ByApplication, "", "en").await;
                });
            }
            TunnelKind::Remote => {
                let actual_port = {
                    let guard = handle_arc.lock().await;
                    guard
                        .tcpip_forward(&bind_addr, rule.bind_port as u32)
                        .await
                        .map_err(|e| anyhow!("Remote tcpip_forward failed: {e}"))?
                };
                let key_port = if actual_port == 0 {
                    rule.bind_port as u32
                } else {
                    actual_port
                };
                remote_forwards.lock().await.insert(
                    key_port,
                    RemoteForwardTarget {
                        target_host: rule.target_host.clone(),
                        target_port: rule.target_port,
                        stats: stats.clone(),
                    },
                );
                let h_clone = handle_arc.clone();
                let rf_clone = remote_forwards.clone();
                let ba = bind_addr.clone();
                tokio::spawn(async move {
                    let _ = cancel_rx.await;
                    rf_clone.lock().await.remove(&key_port);
                    let guard = h_clone.lock().await;
                    let _ = guard.cancel_tcpip_forward(&ba, key_port).await;
                    let _ = guard.disconnect(Disconnect::ByApplication, "", "en").await;
                });
            }
            TunnelKind::Dynamic => {
                // Full RFC 1928 SOCKS5 dynamic proxy over SSH!
                let listener = TcpListener::bind((bind_addr.as_str(), rule.bind_port))
                    .await
                    .with_context(|| {
                        format!("Failed to bind SOCKS5 proxy {}:{}", bind_addr, rule.bind_port)
                    })?;
                let h_clone = handle_arc.clone();
                let stats_clone = stats.clone();

                tokio::spawn(async move {
                    loop {
                        tokio::select! {
                            _ = &mut cancel_rx => break,
                            accepted = listener.accept() => {
                                let Ok((tcp, peer)) = accepted else { break; };
                                let h = h_clone.clone();
                                let st = stats_clone.clone();
                                tokio::spawn(async move {
                                    st.active_connections.fetch_add(1, Ordering::Relaxed);
                                    let _ = handle_socks5_client(tcp, peer, h, st.clone()).await;
                                    st.active_connections.fetch_sub(1, Ordering::Relaxed);
                                });
                            }
                        }
                    }
                    let h = h_clone.lock().await;
                    let _ = h.disconnect(Disconnect::ByApplication, "", "en").await;
                });
            }
        }

        let info = ActiveTunnelInfo {
            id: tunnel_id.clone(),
            rule_id: rule.id,
            name: rule.name,
            host_id: rule.host_id,
            kind: rule.kind,
            bind_address: bind_addr,
            bind_port: rule.bind_port,
            target_host: rule.target_host,
            target_port: rule.target_port,
            active_connections: 0,
            bytes_tx: 0,
            bytes_rx: 0,
            started_at: Utc::now(),
        };

        self.tunnels.lock().await.insert(
            tunnel_id,
            ActiveTunnelRuntime {
                info: info.clone(),
                stats,
                cancel_tx: Some(cancel_tx),
                handle: Some(handle_arc),
                remote_forwards,
            },
        );

        Ok(info)
    }

    pub async fn stop_tunnel(&self, tunnel_id: &str) -> Result<()> {
        if let Some(mut rt) = self.tunnels.lock().await.remove(tunnel_id) {
            if let Some(tx) = rt.cancel_tx.take() {
                let _ = tx.send(());
            }
            let _ = rt.remote_forwards.lock().await.clear();
            let _ = rt.handle.take();
        }
        Ok(())
    }

    pub async fn list_active_tunnels(&self) -> Vec<ActiveTunnelInfo> {
        let guard = self.tunnels.lock().await;
        guard
            .values()
            .map(|rt| {
                let mut info = rt.info.clone();
                info.active_connections = rt.stats.active_connections.load(Ordering::Relaxed);
                info.bytes_tx = rt.stats.bytes_tx.load(Ordering::Relaxed);
                info.bytes_rx = rt.stats.bytes_rx.load(Ordering::Relaxed);
                info
            })
            .collect()
    }
}

async fn authenticate_session(
    session: &mut Handle<NexSshHandler>,
    auth: &ResolvedSshAuth,
) -> Result<()> {
    match auth.auth_method {
        AuthMethod::Password => {
            let pw = auth.password.as_deref().unwrap_or("");
            let res = session
                .authenticate_password(&auth.username, pw)
                .await
                .map_err(|e| anyhow!("Password authentication error: {e}"))?;
            if res.success() {
                return Ok(());
            }
            // Fallback to keyboard-interactive with password (common on hardened Linux/OpenSSH)
            if try_keyboard_interactive(session, &auth.username, pw).await? {
                return Ok(());
            }
            Err(anyhow!("SSH authentication rejected (invalid username or password)"))
        }
        AuthMethod::KeyboardInteractive => {
            let pw = auth.password.as_deref().unwrap_or("");
            if try_keyboard_interactive(session, &auth.username, pw).await? {
                return Ok(());
            }
            Err(anyhow!("Keyboard-interactive SSH authentication failed"))
        }
        AuthMethod::PrivateKey => {
            let pass = auth.passphrase.as_deref().filter(|s| !s.is_empty());
            let key = if let Some(ref pem) = auth.private_key_pem {
                decode_secret_key(pem, pass)
                    .map_err(|e| anyhow!("Failed to unlock vault private key: {e}"))?
            } else if let Some(ref path) = auth.key_path {
                load_secret_key(path, pass)
                    .map_err(|e| anyhow!("Failed to load private key from `{path}`: {e}"))?
            } else {
                return Err(anyhow!("No private key selected for this host"));
            };

            let hash_alg = session
                .best_supported_rsa_hash()
                .await
                .ok()
                .flatten()
                .flatten();
            let key_with_alg = PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg);
            let res = session
                .authenticate_publickey(&auth.username, key_with_alg)
                .await
                .map_err(|e| anyhow!("Public key authentication error: {e}"))?;
            if res.success() {
                Ok(())
            } else {
                Err(anyhow!("Server rejected the SSH public key"))
            }
        }
        AuthMethod::Agent => authenticate_via_agent(session, &auth.username).await,
    }
}

async fn try_keyboard_interactive(
    session: &mut Handle<NexSshHandler>,
    username: &str,
    password: &str,
) -> Result<bool> {
    let mut resp = session
        .authenticate_keyboard_interactive_start(username, None)
        .await
        .map_err(|e| anyhow!("Keyboard-interactive start error: {e}"))?;

    for _ in 0..5 {
        match resp {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                let answers = prompts.iter().map(|_| password.to_string()).collect();
                resp = session
                    .authenticate_keyboard_interactive_respond(answers)
                    .await
                    .map_err(|e| anyhow!("Keyboard-interactive respond error: {e}"))?;
            }
        }
    }
    Ok(false)
}

async fn authenticate_via_agent(
    session: &mut Handle<NexSshHandler>,
    username: &str,
) -> Result<()> {
    #[cfg(unix)]
    {
        let mut agent = russh::keys::agent::client::AgentClient::connect_env()
            .await
            .map_err(|e| anyhow!("Could not connect to SSH agent (SSH_AUTH_SOCK): {e}"))?;
        let identities = agent
            .request_identities()
            .await
            .map_err(|e| anyhow!("SSH agent failed to list keys: {e}"))?;
        let hash_alg = session
            .best_supported_rsa_hash()
            .await
            .ok()
            .flatten()
            .flatten();

        for identity in identities {
            let pubkey = match identity {
                russh::keys::agent::AgentIdentity::PublicKey { key, .. } => key,
                russh::keys::agent::AgentIdentity::Certificate { certificate, .. } => {
                    russh::keys::PublicKey::new(certificate.public_key().clone(), "")
                }
            };
            let res = session
                .authenticate_publickey_with(username, pubkey, hash_alg, &mut agent)
                .await;
            if let Ok(r) = res {
                if r.success() {
                    return Ok(());
                }
            }
        }
        Err(anyhow!("No SSH agent identity was accepted by the server"))
    }
    #[cfg(windows)]
    {
        let mut agent = russh::keys::agent::client::AgentClient::connect_pageant()
            .await
            .map_err(|e| anyhow!("Could not connect to Pageant SSH agent: {e}"))?;
        let identities = agent
            .request_identities()
            .await
            .map_err(|e| anyhow!("SSH agent failed to list keys: {e}"))?;
        let hash_alg = session
            .best_supported_rsa_hash()
            .await
            .ok()
            .flatten()
            .flatten();

        for identity in identities {
            let pubkey = match identity {
                russh::keys::agent::AgentIdentity::PublicKey { key, .. } => key,
                russh::keys::agent::AgentIdentity::Certificate { certificate, .. } => {
                    russh::keys::PublicKey::new(certificate.public_key().clone(), "")
                }
            };
            let res = session
                .authenticate_publickey_with(username, pubkey, hash_alg, &mut agent)
                .await;
            if let Ok(r) = res {
                if r.success() {
                    return Ok(());
                }
            }
        }
        Err(anyhow!("No SSH agent identity was accepted by the server"))
    }
}

/// Minimal RFC 1928 SOCKS5 server forwarding TCP connections through an SSH direct-tcpip channel.
async fn handle_socks5_client(
    mut tcp: TcpStream,
    peer: SocketAddr,
    handle: Arc<Mutex<Handle<NexSshHandler>>>,
    stats: Arc<TunnelStats>,
) -> Result<()> {
    let mut header = [0u8; 2];
    tcp.read_exact(&mut header).await?;
    if header[0] != 0x05 {
        return Err(anyhow!("Not SOCKS5"));
    }
    let nmethods = header[1] as usize;
    let mut methods = vec![0u8; nmethods];
    tcp.read_exact(&mut methods).await?;
    // Reply: version 5, No Authentication (0x00)
    tcp.write_all(&[0x05, 0x00]).await?;

    // Request: VER CMD RSV ATYP DST.ADDR DST.PORT
    let mut req = [0u8; 4];
    tcp.read_exact(&mut req).await?;
    if req[0] != 0x05 || req[1] != 0x01 {
        tcp.write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
            .await?;
        return Err(anyhow!("Unsupported SOCKS5 command"));
    }

    let dest_host = match req[3] {
        0x01 => {
            let mut ip = [0u8; 4];
            tcp.read_exact(&mut ip).await?;
            std::net::Ipv4Addr::from(ip).to_string()
        }
        0x03 => {
            let mut len = [0u8; 1];
            tcp.read_exact(&mut len).await?;
            let mut domain = vec![0u8; len[0] as usize];
            tcp.read_exact(&mut domain).await?;
            String::from_utf8_lossy(&domain).to_string()
        }
        0x04 => {
            let mut ip = [0u8; 16];
            tcp.read_exact(&mut ip).await?;
            std::net::Ipv6Addr::from(ip).to_string()
        }
        _ => return Err(anyhow!("Invalid SOCKS5 address type")),
    };

    let mut port_buf = [0u8; 2];
    tcp.read_exact(&mut port_buf).await?;
    let dest_port = u16::from_be_bytes(port_buf) as u32;

    let ch = {
        let guard = handle.lock().await;
        guard
            .channel_open_direct_tcpip(&dest_host, dest_port, &peer.ip().to_string(), peer.port() as u32)
            .await
    };

    match ch {
        Ok(channel) => {
            tcp.write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await?;
            let mut ssh_stream = channel.into_stream();
            if let Ok((tx, rx)) = tokio::io::copy_bidirectional(&mut tcp, &mut ssh_stream).await {
                stats.bytes_tx.fetch_add(tx, Ordering::Relaxed);
                stats.bytes_rx.fetch_add(rx, Ordering::Relaxed);
            }
            Ok(())
        }
        Err(e) => {
            let _ = tcp
                .write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
                .await;
            Err(anyhow!("SOCKS5 target refused: {e}"))
        }
    }
}
