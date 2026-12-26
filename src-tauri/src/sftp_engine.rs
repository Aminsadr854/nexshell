use crate::models::{HostEntry, SftpFileEntry, TransferProgressEvent};
use crate::ssh_engine::{NexSshHandler, SshManager};
use crate::vault::VaultManager;
use anyhow::{anyhow, Context, Result};
use russh::client::Handle;
use russh::Disconnect;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::FileAttributes;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;
use uuid::Uuid;

struct ActiveSftpClient {
    sftp: Arc<SftpSession>,
    owned_handle: Option<Handle<NexSshHandler>>,
}

pub struct SftpManager {
    clients: Arc<Mutex<HashMap<String, ActiveSftpClient>>>,
}

impl SftpManager {
    pub fn new() -> Self {
        Self {
            clients: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Open an SFTP session either reusing an active SSH session or establishing a fresh SSH connection.
    pub async fn open_session(
        &self,
        app: AppHandle,
        vault: Arc<VaultManager>,
        ssh_manager: &SshManager,
        host: HostEntry,
        existing_ssh_session_id: Option<String>,
    ) -> Result<(String, String)> {
        let sftp_id = Uuid::new_v4().to_string();

        let (channel, owned_handle) = if let Some(ref sid) = existing_ssh_session_id {
            if let Some(handle_arc) = ssh_manager.get_session_handle(sid).await {
                let ch = {
                    let h = handle_arc.lock().await;
                    h.channel_open_session()
                        .await
                        .map_err(|e| anyhow!("Failed to open SFTP channel on active SSH session: {e}"))?
                };
                (ch, None)
            } else {
                let h = ssh_manager
                    .connect_handle(app, vault, &host, Arc::new(Mutex::new(HashMap::new())))
                    .await?;
                let ch = h.channel_open_session().await?;
                (ch, Some(h))
            }
        } else {
            let h = ssh_manager
                .connect_handle(app, vault, &host, Arc::new(Mutex::new(HashMap::new())))
                .await?;
            let ch = h.channel_open_session().await?;
            (ch, Some(h))
        };

        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(|e| anyhow!("Failed to start SFTP subsystem: {e}"))?;

        let sftp = SftpSession::new(channel.into_stream())
            .await
            .map_err(|e| anyhow!("SFTP handshake failed: {e}"))?;
        sftp.set_timeout(30);

        let initial_dir = sftp
            .canonicalize(".")
            .await
            .unwrap_or_else(|_| "/".to_string());

        self.clients.lock().await.insert(
            sftp_id.clone(),
            ActiveSftpClient {
                sftp: Arc::new(sftp),
                owned_handle,
            },
        );

        Ok((sftp_id, initial_dir))
    }

    async fn get_sftp(&self, sftp_id: &str) -> Result<Arc<SftpSession>> {
        self.clients
            .lock()
            .await
            .get(sftp_id)
            .map(|c| c.sftp.clone())
            .ok_or_else(|| anyhow!("SFTP session not found"))
    }

    pub async fn close_session(&self, sftp_id: &str) -> Result<()> {
        if let Some(client) = self.clients.lock().await.remove(sftp_id) {
            let _ = client.sftp.close().await;
            if let Some(h) = client.owned_handle {
                let _ = h.disconnect(Disconnect::ByApplication, "", "en").await;
            }
        }
        Ok(())
    }

    pub async fn list_remote_dir(&self, sftp_id: &str, path: &str) -> Result<(String, Vec<SftpFileEntry>)> {
        let sftp = self.get_sftp(sftp_id).await?;
        let canonical = sftp
            .canonicalize(path)
            .await
            .unwrap_or_else(|_| path.to_string());
        let read_dir = sftp
            .read_dir(&canonical)
            .await
            .map_err(|e| anyhow!("Cannot read remote directory `{canonical}`: {e}"))?;

        let mut entries = Vec::new();
        for entry in read_dir {
            let name = entry.file_name();
            if name == "." || name == ".." {
                continue;
            }
            let meta = entry.metadata();
            let full_path = if canonical == "/" {
                format!("/{name}")
            } else {
                format!("{}/{name}", canonical.trim_end_matches('/'))
            };
            let perms = meta.permissions.unwrap_or(0);
            let is_dir = meta.is_dir();
            let is_symlink = meta.is_symlink();
            entries.push(SftpFileEntry {
                name,
                path: full_path,
                is_dir,
                is_symlink,
                size: meta.size.unwrap_or(0),
                permissions: perms & 0o7777,
                permissions_text: format_posix_permissions(perms, is_dir, is_symlink),
                modified: meta.mtime.map(|m| m as i64),
                owner: meta.uid.map(|u| u.to_string()),
            });
        }

        entries.sort_by(|a, b| {
            b.is_dir
                .cmp(&a.is_dir)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        Ok((canonical, entries))
    }

    pub async fn mkdir(&self, sftp_id: &str, path: &str) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        sftp.create_dir(path)
            .await
            .map_err(|e| anyhow!("mkdir failed: {e}"))?;
        Ok(())
    }

    pub async fn rename(&self, sftp_id: &str, old_path: &str, new_path: &str) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        sftp.rename(old_path, new_path)
            .await
            .map_err(|e| anyhow!("rename failed: {e}"))?;
        Ok(())
    }

    pub async fn remove(&self, sftp_id: &str, path: &str, is_dir: bool) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        if is_dir {
            sftp.remove_dir(path)
                .await
                .map_err(|e| anyhow!("rmdir failed (directory must be empty): {e}"))?;
        } else {
            sftp.remove_file(path)
                .await
                .map_err(|e| anyhow!("remove file failed: {e}"))?;
        }
        Ok(())
    }

    pub async fn chmod(&self, sftp_id: &str, path: &str, mode: u32) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        let mut attrs = FileAttributes::empty();
        attrs.permissions = Some(mode);
        sftp.set_metadata(path, attrs)
            .await
            .map_err(|e| anyhow!("chmod failed: {e}"))?;
        Ok(())
    }

    pub async fn read_remote_text(&self, sftp_id: &str, path: &str, max_bytes: usize) -> Result<String> {
        let sftp = self.get_sftp(sftp_id).await?;
        let meta = sftp.metadata(path).await.map_err(|e| anyhow!("stat failed: {e}"))?;
        if meta.size.unwrap_or(0) as usize > max_bytes {
            return Err(anyhow!(
                "File is too large for inline editor ({} bytes > {} byte limit)",
                meta.size.unwrap_or(0),
                max_bytes
            ));
        }
        let bytes = sftp
            .read(path)
            .await
            .map_err(|e| anyhow!("Failed to read remote file: {e}"))?;
        Ok(String::from_utf8_lossy(&bytes).to_string())
    }

    pub async fn write_remote_text(&self, sftp_id: &str, path: &str, content: &str) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        let mut file = sftp
            .create(path)
            .await
            .map_err(|e| anyhow!("Failed to open remote file for writing: {e}"))?;
        file.write_all(content.as_bytes()).await?;
        file.flush().await?;
        file.shutdown().await?;
        Ok(())
    }

    pub async fn upload_file(
        &self,
        app: AppHandle,
        sftp_id: &str,
        local_path: &str,
        remote_path: &str,
    ) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        let transfer_id = Uuid::new_v4().to_string();
        let file_name = Path::new(local_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".to_string());

        let mut local_file = tokio::fs::File::open(local_path)
            .await
            .with_context(|| format!("Cannot open local file `{local_path}`"))?;
        let total_bytes = local_file.metadata().await?.len();

        let mut remote_file = sftp
            .create(remote_path)
            .await
            .map_err(|e| anyhow!("Cannot create remote file `{remote_path}`: {e}"))?;

        let mut buf = vec![0u8; 64 * 1024];
        let mut sent: u64 = 0;
        let mut last_emit = std::time::Instant::now();

        loop {
            let n = local_file.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            remote_file.write_all(&buf[..n]).await?;
            sent += n as u64;
            if last_emit.elapsed().as_millis() >= 100 {
                let _ = app.emit(
                    "sftp://progress",
                    TransferProgressEvent {
                        transfer_id: transfer_id.clone(),
                        direction: "upload".into(),
                        file_name: file_name.clone(),
                        bytes_transferred: sent,
                        total_bytes,
                        done: false,
                        error: None,
                    },
                );
                last_emit = std::time::Instant::now();
            }
        }

        remote_file.flush().await?;
        let _ = remote_file.shutdown().await;

        let _ = app.emit(
            "sftp://progress",
            TransferProgressEvent {
                transfer_id,
                direction: "upload".into(),
                file_name,
                bytes_transferred: sent,
                total_bytes,
                done: true,
                error: None,
            },
        );
        Ok(())
    }

    pub async fn download_file(
        &self,
        app: AppHandle,
        sftp_id: &str,
        remote_path: &str,
        local_path: &str,
    ) -> Result<()> {
        let sftp = self.get_sftp(sftp_id).await?;
        let transfer_id = Uuid::new_v4().to_string();
        let file_name = Path::new(remote_path)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".to_string());

        let meta = sftp
            .metadata(remote_path)
            .await
            .map_err(|e| anyhow!("Cannot stat remote file `{remote_path}`: {e}"))?;
        let total_bytes = meta.size.unwrap_or(0);

        let mut remote_file = sftp
            .open(remote_path)
            .await
            .map_err(|e| anyhow!("Cannot open remote file `{remote_path}`: {e}"))?;
        let mut local_file = tokio::fs::File::create(local_path)
            .await
            .with_context(|| format!("Cannot create local file `{local_path}`"))?;

        let mut buf = vec![0u8; 64 * 1024];
        let mut received: u64 = 0;
        let mut last_emit = std::time::Instant::now();

        loop {
            let n = remote_file.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            local_file.write_all(&buf[..n]).await?;
            received += n as u64;
            if last_emit.elapsed().as_millis() >= 100 {
                let _ = app.emit(
                    "sftp://progress",
                    TransferProgressEvent {
                        transfer_id: transfer_id.clone(),
                        direction: "download".into(),
                        file_name: file_name.clone(),
                        bytes_transferred: received,
                        total_bytes,
                        done: false,
                        error: None,
                    },
                );
                last_emit = std::time::Instant::now();
            }
        }

        local_file.flush().await?;
        let _ = app.emit(
            "sftp://progress",
            TransferProgressEvent {
                transfer_id,
                direction: "download".into(),
                file_name,
                bytes_transferred: received,
                total_bytes,
                done: true,
                error: None,
            },
        );
        Ok(())
    }
}

/// List local filesystem directory for dual-pane SFTP browsing.
pub fn list_local_dir(path: Option<String>) -> Result<(String, Vec<SftpFileEntry>)> {
    let dir = match path.filter(|p| !p.trim().is_empty()) {
        Some(p) => std::path::PathBuf::from(p),
        None => dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("/")),
    };
    let canonical = std::fs::canonicalize(&dir).unwrap_or(dir);
    let mut entries = Vec::new();

    for entry in std::fs::read_dir(&canonical)?.flatten() {
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().to_string();
        let full = entry.path().to_string_lossy().to_string();
        let is_dir = meta.is_dir();
        let is_symlink = entry.file_type().map(|t| t.is_symlink()).unwrap_or(false);
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64);

        #[cfg(unix)]
        let perms = {
            use std::os::unix::fs::PermissionsExt;
            meta.permissions().mode()
        };
        #[cfg(not(unix))]
        let perms = if is_dir { 0o755 } else { 0o644 };

        entries.push(SftpFileEntry {
            name,
            path: full,
            is_dir,
            is_symlink,
            size: meta.len(),
            permissions: perms & 0o7777,
            permissions_text: format_posix_permissions(perms, is_dir, is_symlink),
            modified,
            owner: None,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok((canonical.to_string_lossy().to_string(), entries))
}

fn format_posix_permissions(mode: u32, is_dir: bool, is_symlink: bool) -> String {
    let mut s = String::with_capacity(10);
    s.push(if is_symlink {
        'l'
    } else if is_dir {
        'd'
    } else {
        '-'
    });
    for shift in [6, 3, 0] {
        let bits = (mode >> shift) & 0o7;
        s.push(if bits & 4 != 0 { 'r' } else { '-' });
        s.push(if bits & 2 != 0 { 'w' } else { '-' });
        s.push(if bits & 1 != 0 { 'x' } else { '-' });
    }
    s
}
