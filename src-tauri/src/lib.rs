mod local_pty;
mod models;
mod rdp_engine;
mod sftp_engine;
mod ssh_config;
mod ssh_engine;
mod ssh_keys;
mod updater;
mod vault;

use crate::local_pty::LocalPtyManager;
use crate::models::{
    ActiveTunnelInfo, AppSettings, HostEntry, IdentityEntry, ImportedSshHost, PortForwardRule,
    Protocol, ServerTelemetry, SftpFileEntry, SnippetEntry, SshKeyEntry, UpdateInfo, VaultData,
    VaultStatus,
};
use crate::rdp_engine::{RdpInputPayload, RdpManager};
use crate::sftp_engine::SftpManager;
use crate::ssh_engine::SshManager;
use crate::vault::VaultManager;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

pub struct AppState {
    pub vault: Arc<VaultManager>,
    pub ssh: Arc<SshManager>,
    pub sftp: Arc<SftpManager>,
    pub rdp: Arc<RdpManager>,
    pub local_pty: Arc<LocalPtyManager>,
}

fn err_str<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ============================================================================
// Vault & Data Management Commands
// ============================================================================

#[tauri::command]
async fn vault_status(state: State<'_, AppState>) -> Result<VaultStatus, String> {
    Ok(state.vault.status().await)
}

#[tauri::command]
async fn vault_unlock(
    state: State<'_, AppState>,
    master_password: String,
) -> Result<VaultData, String> {
    state.vault.unlock(&master_password).await.map_err(err_str)
}

#[tauri::command]
async fn vault_lock(state: State<'_, AppState>) -> Result<(), String> {
    state.vault.lock().await.map_err(err_str)
}

#[tauri::command]
async fn vault_set_master_password(
    state: State<'_, AppState>,
    new_password: Option<String>,
) -> Result<VaultStatus, String> {
    state
        .vault
        .set_master_password(new_password)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn vault_get_data(state: State<'_, AppState>) -> Result<VaultData, String> {
    state.vault.get_data().await.map_err(err_str)
}

#[tauri::command]
async fn vault_export(
    state: State<'_, AppState>,
    export_password: String,
    target_path: String,
) -> Result<String, String> {
    let payload = state
        .vault
        .export_encrypted(&export_password)
        .await
        .map_err(err_str)?;
    std::fs::write(&target_path, payload).map_err(err_str)?;
    Ok(target_path)
}

#[tauri::command]
async fn vault_import(
    state: State<'_, AppState>,
    source_path: String,
    import_password: String,
) -> Result<VaultData, String> {
    let raw = std::fs::read_to_string(&source_path).map_err(err_str)?;
    state
        .vault
        .import_encrypted(&raw, &import_password)
        .await
        .map_err(err_str)
}

// ============================================================================
// Hosts, Identities, Keys, Snippets, Port Forwards, Known Hosts, Settings
// ============================================================================

#[tauri::command]
async fn save_host(state: State<'_, AppState>, mut host: HostEntry) -> Result<VaultData, String> {
    let now = Utc::now();
    if host.id.is_empty() {
        host.id = Uuid::new_v4().to_string();
        host.created_at = now;
    }
    host.updated_at = now;

    state
        .vault
        .update_data(|d| {
            if let Some(pos) = d.hosts.iter().position(|x| x.id == host.id) {
                d.hosts[pos] = host;
            } else {
                d.hosts.push(host);
            }
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn delete_host(state: State<'_, AppState>, host_id: String) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.hosts.retain(|h| h.id != host_id);
            d.port_forwards.retain(|pf| pf.host_id != host_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn save_identity(
    state: State<'_, AppState>,
    mut identity: IdentityEntry,
) -> Result<VaultData, String> {
    if identity.id.is_empty() {
        identity.id = Uuid::new_v4().to_string();
        identity.created_at = Utc::now();
    }
    state
        .vault
        .update_data(|d| {
            if let Some(pos) = d.identities.iter().position(|x| x.id == identity.id) {
                d.identities[pos] = identity;
            } else {
                d.identities.push(identity);
            }
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn delete_identity(
    state: State<'_, AppState>,
    identity_id: String,
) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.identities.retain(|i| i.id != identity_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn generate_ssh_key(
    state: State<'_, AppState>,
    name: String,
    algorithm: String,
    passphrase: Option<String>,
) -> Result<(SshKeyEntry, VaultData), String> {
    let key = ssh_keys::generate_ssh_key(name, &algorithm, passphrase).map_err(err_str)?;
    let key_clone = key.clone();
    let data = state
        .vault
        .update_data(|d| {
            d.ssh_keys.push(key);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)?;
    Ok((key_clone, data))
}

#[tauri::command]
async fn import_ssh_key(
    state: State<'_, AppState>,
    name: Option<String>,
    path: Option<String>,
    pem: Option<String>,
    passphrase: Option<String>,
) -> Result<(SshKeyEntry, VaultData), String> {
    let key = if let Some(p) = path.filter(|s| !s.trim().is_empty()) {
        ssh_keys::import_ssh_key_from_path(name, &PathBuf::from(p), passphrase).map_err(err_str)?
    } else if let Some(raw_pem) = pem.filter(|s| !s.trim().is_empty()) {
        ssh_keys::import_ssh_key_from_pem(
            name.unwrap_or_else(|| "Imported Key".into()),
            raw_pem,
            passphrase,
            None,
        )
        .map_err(err_str)?
    } else {
        return Err("Provide either a key file path or private key PEM".into());
    };
    let key_clone = key.clone();
    let data = state
        .vault
        .update_data(|d| {
            d.ssh_keys.push(key);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)?;
    Ok((key_clone, data))
}

#[tauri::command]
async fn discover_local_ssh_keys() -> Vec<String> {
    ssh_keys::discover_local_ssh_keys()
}

#[tauri::command]
async fn delete_ssh_key(state: State<'_, AppState>, key_id: String) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.ssh_keys.retain(|k| k.id != key_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn save_snippet(
    state: State<'_, AppState>,
    mut snippet: SnippetEntry,
) -> Result<VaultData, String> {
    if snippet.id.is_empty() {
        snippet.id = Uuid::new_v4().to_string();
        snippet.created_at = Utc::now();
    }
    state
        .vault
        .update_data(|d| {
            if let Some(pos) = d.snippets.iter().position(|x| x.id == snippet.id) {
                d.snippets[pos] = snippet;
            } else {
                d.snippets.push(snippet);
            }
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn delete_snippet(
    state: State<'_, AppState>,
    snippet_id: String,
) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.snippets.retain(|s| s.id != snippet_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn save_port_forward(
    state: State<'_, AppState>,
    mut rule: PortForwardRule,
) -> Result<VaultData, String> {
    if rule.id.is_empty() {
        rule.id = Uuid::new_v4().to_string();
        rule.created_at = Utc::now();
    }
    state
        .vault
        .update_data(|d| {
            if let Some(pos) = d.port_forwards.iter().position(|x| x.id == rule.id) {
                d.port_forwards[pos] = rule;
            } else {
                d.port_forwards.push(rule);
            }
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn delete_port_forward(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.port_forwards.retain(|pf| pf.id != rule_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn delete_known_host(
    state: State<'_, AppState>,
    known_host_id: String,
) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.known_hosts.retain(|kh| kh.id != known_host_id);
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<VaultData, String> {
    state
        .vault
        .update_data(|d| {
            d.settings = settings;
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn parse_ssh_config() -> Result<Vec<ImportedSshHost>, String> {
    ssh_config::parse_ssh_config_file(None).map_err(err_str)
}

#[tauri::command]
async fn import_ssh_config_hosts(
    state: State<'_, AppState>,
    hosts: Vec<ImportedSshHost>,
) -> Result<VaultData, String> {
    let now = Utc::now();
    state
        .vault
        .update_data(|d| {
            for item in hosts {
                let exists = d.hosts.iter().any(|h| {
                    h.protocol == Protocol::Ssh
                        && h.hostname == item.hostname
                        && h.port == item.port
                        && h.username == item.username
                });
                if exists {
                    continue;
                }
                let auth_method = if item.identity_file.is_some() {
                    models::AuthMethod::PrivateKey
                } else {
                    models::AuthMethod::Agent
                };
                d.hosts.push(HostEntry {
                    id: Uuid::new_v4().to_string(),
                    name: item.alias,
                    protocol: Protocol::Ssh,
                    hostname: item.hostname,
                    port: item.port,
                    username: item.username,
                    auth_method,
                    password: None,
                    key_id: None,
                    key_path: item.identity_file,
                    key_passphrase: None,
                    identity_id: None,
                    group: "Imported SSH Config".to_string(),
                    tags: vec!["ssh-config".into()],
                    color: Some("#38bdf8".into()),
                    notes: String::new(),
                    favorite: false,
                    ssh_options: models::SshOptions {
                        forward_agent: item.forward_agent,
                        ..Default::default()
                    },
                    rdp_options: Default::default(),
                    created_at: now,
                    updated_at: now,
                    last_connected_at: None,
                });
            }
            Ok(d.clone())
        })
        .await
        .map_err(err_str)
}

// ============================================================================
// SSH Terminal, Telemetry, Key Deploy & Port Forwarding Commands
// ============================================================================

#[tauri::command]
async fn ssh_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    host: HostEntry,
    cols: u32,
    rows: u32,
) -> Result<String, String> {
    state
        .ssh
        .open_shell_session(app, state.vault.clone(), host, cols, rows)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn ssh_send(
    state: State<'_, AppState>,
    session_id: String,
    data_b64: String,
) -> Result<(), String> {
    let bytes = B64.decode(data_b64).map_err(err_str)?;
    state.ssh.send_input(&session_id, bytes).await.map_err(err_str)
}

#[tauri::command]
async fn ssh_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    state.ssh.resize(&session_id, cols, rows).await.map_err(err_str)
}

#[tauri::command]
async fn ssh_disconnect(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state.ssh.close_session(&session_id).await.map_err(err_str)
}

#[tauri::command]
async fn ssh_respond_host_key(
    state: State<'_, AppState>,
    request_id: String,
    accept: bool,
) -> Result<(), String> {
    state
        .ssh
        .respond_host_key(&request_id, accept)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn ssh_telemetry(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<ServerTelemetry, String> {
    state
        .ssh
        .collect_telemetry(&session_id)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn ssh_deploy_key(
    app: AppHandle,
    state: State<'_, AppState>,
    host: HostEntry,
    public_key: String,
) -> Result<String, String> {
    state
        .ssh
        .deploy_public_key(app, state.vault.clone(), host, public_key)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn tunnel_start(
    app: AppHandle,
    state: State<'_, AppState>,
    rule: PortForwardRule,
    host: HostEntry,
) -> Result<ActiveTunnelInfo, String> {
    state
        .ssh
        .start_tunnel(app, state.vault.clone(), rule, host)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn tunnel_stop(state: State<'_, AppState>, tunnel_id: String) -> Result<(), String> {
    state.ssh.stop_tunnel(&tunnel_id).await.map_err(err_str)
}

#[tauri::command]
async fn tunnel_list_active(state: State<'_, AppState>) -> Result<Vec<ActiveTunnelInfo>, String> {
    Ok(state.ssh.list_active_tunnels().await)
}

// ============================================================================
// SFTP & Local File Browser Commands
// ============================================================================

#[tauri::command]
async fn sftp_open(
    app: AppHandle,
    state: State<'_, AppState>,
    host: HostEntry,
    existing_ssh_session_id: Option<String>,
) -> Result<(String, String), String> {
    state
        .sftp
        .open_session(app, state.vault.clone(), &state.ssh, host, existing_ssh_session_id)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_close(state: State<'_, AppState>, sftp_id: String) -> Result<(), String> {
    state.sftp.close_session(&sftp_id).await.map_err(err_str)
}

#[tauri::command]
async fn sftp_list_remote(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
) -> Result<(String, Vec<SftpFileEntry>), String> {
    state
        .sftp
        .list_remote_dir(&sftp_id, &path)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_list_local(path: Option<String>) -> Result<(String, Vec<SftpFileEntry>), String> {
    sftp_engine::list_local_dir(path).map_err(err_str)
}

#[tauri::command]
async fn sftp_mkdir(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
) -> Result<(), String> {
    state.sftp.mkdir(&sftp_id, &path).await.map_err(err_str)
}

#[tauri::command]
async fn sftp_rename(
    state: State<'_, AppState>,
    sftp_id: String,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    state
        .sftp
        .rename(&sftp_id, &old_path, &new_path)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_remove(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    state
        .sftp
        .remove(&sftp_id, &path, is_dir)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_chmod(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
    mode: u32,
) -> Result<(), String> {
    state
        .sftp
        .chmod(&sftp_id, &path, mode)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_read_text(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
) -> Result<String, String> {
    state
        .sftp
        .read_remote_text(&sftp_id, &path, 2 * 1024 * 1024)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_write_text(
    state: State<'_, AppState>,
    sftp_id: String,
    path: String,
    content: String,
) -> Result<(), String> {
    state
        .sftp
        .write_remote_text(&sftp_id, &path, &content)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_upload(
    app: AppHandle,
    state: State<'_, AppState>,
    sftp_id: String,
    local_path: String,
    remote_path: String,
) -> Result<(), String> {
    state
        .sftp
        .upload_file(app, &sftp_id, &local_path, &remote_path)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn sftp_download(
    app: AppHandle,
    state: State<'_, AppState>,
    sftp_id: String,
    remote_path: String,
    local_path: String,
) -> Result<(), String> {
    state
        .sftp
        .download_file(app, &sftp_id, &remote_path, &local_path)
        .await
        .map_err(err_str)
}

// ============================================================================
// Pure-Rust IronRDP & Native Fallback Commands
// ============================================================================

#[tauri::command]
async fn rdp_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    host: HostEntry,
    width: Option<u16>,
    height: Option<u16>,
    on_frame: Channel<InvokeResponseBody>,
) -> Result<String, String> {
    let rdp = state.rdp.clone();
    let vault = state.vault.clone();
    rdp.connect(app, vault, host, width, height, on_frame)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn rdp_input(
    state: State<'_, AppState>,
    session_id: String,
    payload: RdpInputPayload,
) -> Result<(), String> {
    state
        .rdp
        .send_input(&session_id, payload)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn rdp_input_batch(
    state: State<'_, AppState>,
    session_id: String,
    payloads: Vec<RdpInputPayload>,
) -> Result<(), String> {
    state
        .rdp
        .send_input_batch(&session_id, payloads)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn rdp_resize(
    state: State<'_, AppState>,
    session_id: String,
    width: u16,
    height: u16,
) -> Result<(), String> {
    state
        .rdp
        .resize(&session_id, width, height)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn rdp_screenshot(
    state: State<'_, AppState>,
    session_id: String,
    save_path: String,
) -> Result<String, String> {
    let png_bytes = state
        .rdp
        .capture_screenshot(&session_id)
        .await
        .map_err(err_str)?;
    std::fs::write(&save_path, png_bytes).map_err(err_str)?;
    Ok(save_path)
}

#[tauri::command]
async fn rdp_disconnect(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state.rdp.disconnect(&session_id).await.map_err(err_str)
}

#[tauri::command]
async fn rdp_launch_native(host: HostEntry) -> Result<String, String> {
    rdp_engine::launch_native_rdp(&host).map_err(err_str)
}

// ============================================================================
// Local Terminal PTY Commands
// ============================================================================

#[tauri::command]
async fn local_pty_spawn(
    app: AppHandle,
    state: State<'_, AppState>,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    shell: Option<String>,
) -> Result<String, String> {
    state
        .local_pty
        .spawn(app, cols, rows, cwd, shell)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn local_pty_write(
    state: State<'_, AppState>,
    session_id: String,
    data_b64: String,
) -> Result<(), String> {
    let bytes = B64.decode(data_b64).map_err(err_str)?;
    state
        .local_pty
        .write(&session_id, &bytes)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn local_pty_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state
        .local_pty
        .resize(&session_id, cols, rows)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn local_pty_close(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state.local_pty.close(&session_id).await.map_err(err_str)
}

// ============================================================================
// Serverless GitHub Releases Auto-Updater Commands
// ============================================================================

#[tauri::command]
async fn app_version() -> String {
    updater::APP_VERSION.to_string()
}

#[tauri::command]
async fn updater_check(state: State<'_, AppState>) -> Result<UpdateInfo, String> {
    let settings = state
        .vault
        .get_data()
        .await
        .map(|d| d.settings.updater)
        .unwrap_or_default();
    Ok(updater::check_for_updates(&settings).await)
}

#[tauri::command]
async fn updater_install(
    app: AppHandle,
    state: State<'_, AppState>,
    info: UpdateInfo,
) -> Result<String, String> {
    let settings = state
        .vault
        .get_data()
        .await
        .map(|d| d.settings.updater)
        .unwrap_or_default();
    updater::download_and_install_update(app, info, settings)
        .await
        .map_err(err_str)
}

#[tauri::command]
async fn save_session_log(path: String, content: String) -> Result<String, String> {
    std::fs::write(&path, content).map_err(err_str)?;
    Ok(path)
}

// ============================================================================
// Application Entry Point
// ============================================================================

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "nexshell=info,warn".into()),
        )
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let vault = Arc::new(VaultManager::new(data_dir).expect("failed to init vault manager"));

            // Initialize vault synchronously at startup
            let vault_init = vault.clone();
            tauri::async_runtime::block_on(async move {
                if let Err(e) = vault_init.initialize().await {
                    tracing::error!("Vault init warning: {e}");
                }
            });

            let state = AppState {
                vault: vault.clone(),
                ssh: Arc::new(SshManager::new()),
                sftp: Arc::new(SftpManager::new()),
                rdp: Arc::new(RdpManager::new()),
                local_pty: Arc::new(LocalPtyManager::new()),
            };
            app.manage(state);

            // Background serverless GitHub Releases auto-update monitor (runs when online!)
            let app_handle = app.handle().clone();
            let vault_bg = vault.clone();
            tauri::async_runtime::spawn(async move {
                // Short delay so UI finishes mounting before emitting notification
                tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                loop {
                    let updater_cfg = vault_bg
                        .get_data()
                        .await
                        .map(|d| d.settings.updater)
                        .unwrap_or_default();

                    if updater_cfg.auto_check {
                        let info = updater::check_for_updates(&updater_cfg).await;
                        if info.update_available {
                            let skipped = updater_cfg
                                .skipped_version
                                .as_deref()
                                .map(|s| s == info.latest_version)
                                .unwrap_or(false);
                            if !skipped {
                                let _ = app_handle.emit("updater://available", &info);
                            }
                        }
                    }

                    let hours = updater_cfg.check_interval_hours.clamp(1, 168);
                    tokio::time::sleep(std::time::Duration::from_secs(hours * 3600)).await;
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Vault
            vault_status,
            vault_unlock,
            vault_lock,
            vault_set_master_password,
            vault_get_data,
            vault_export,
            vault_import,
            // Entities
            save_host,
            delete_host,
            save_identity,
            delete_identity,
            generate_ssh_key,
            import_ssh_key,
            discover_local_ssh_keys,
            delete_ssh_key,
            save_snippet,
            delete_snippet,
            save_port_forward,
            delete_port_forward,
            delete_known_host,
            save_settings,
            parse_ssh_config,
            import_ssh_config_hosts,
            // SSH & Tunnels
            ssh_connect,
            ssh_send,
            ssh_resize,
            ssh_disconnect,
            ssh_respond_host_key,
            ssh_telemetry,
            ssh_deploy_key,
            tunnel_start,
            tunnel_stop,
            tunnel_list_active,
            // SFTP
            sftp_open,
            sftp_close,
            sftp_list_remote,
            sftp_list_local,
            sftp_mkdir,
            sftp_rename,
            sftp_remove,
            sftp_chmod,
            sftp_read_text,
            sftp_write_text,
            sftp_upload,
            sftp_download,
            // RDP
            rdp_connect,
            rdp_input,
            rdp_input_batch,
            rdp_resize,
            rdp_screenshot,
            rdp_disconnect,
            rdp_launch_native,
            // Local Terminal
            local_pty_spawn,
            local_pty_write,
            local_pty_resize,
            local_pty_close,
            // Auto-Updater & Utils
            app_version,
            updater_check,
            updater_install,
            save_session_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NexShell");
}
