use anyhow::{anyhow, Result};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex;
use uuid::Uuid;

struct LocalPtySession {
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    child: Arc<Mutex<Box<dyn portable_pty::Child + Send + Sync>>>,
}

pub struct LocalPtyManager {
    sessions: Arc<Mutex<HashMap<String, LocalPtySession>>>,
}

impl LocalPtyManager {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn spawn(
        &self,
        app: AppHandle,
        cols: u16,
        rows: u16,
        cwd: Option<String>,
        shell: Option<String>,
    ) -> Result<String> {
        let session_id = Uuid::new_v4().to_string();
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(10),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| anyhow!("Failed to open local PTY: {e}"))?;

        let default_shell = shell.unwrap_or_else(|| {
            #[cfg(windows)]
            {
                std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
            }
            #[cfg(not(windows))]
            {
                std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string())
            }
        });

        let mut cmd = CommandBuilder::new(&default_shell);
        #[cfg(not(windows))]
        {
            cmd.arg("-l");
            cmd.env("TERM", "xterm-256color");
            cmd.env("COLORTERM", "truecolor");
        }
        if let Some(dir) = cwd.filter(|d| !d.is_empty()) {
            cmd.cwd(dir);
        } else if let Some(home) = dirs::home_dir() {
            cmd.cwd(home);
        }

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| anyhow!("Failed to spawn local shell `{default_shell}`: {e}"))?;

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| anyhow!("Failed to clone PTY reader: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| anyhow!("Failed to take PTY writer: {e}"))?;

        let sid = session_id.clone();
        let sessions_ref = self.sessions.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let data = base64::Engine::encode(
                            &base64::engine::general_purpose::STANDARD,
                            &buf[..n],
                        );
                        let _ = app.emit(
                            "terminal://data",
                            serde_json::json!({
                                "sessionId": sid,
                                "dataB64": data,
                            }),
                        );
                    }
                    Err(_) => break,
                }
            }
            let _ = app.emit(
                "terminal://closed",
                serde_json::json!({
                    "sessionId": sid,
                    "reason": "Local shell exited",
                }),
            );
            if let Ok(mut guard) = sessions_ref.try_lock() {
                guard.remove(&sid);
            };
        });

        self.sessions.lock().await.insert(
            session_id.clone(),
            LocalPtySession {
                writer: Arc::new(Mutex::new(writer)),
                master: Arc::new(Mutex::new(pair.master)),
                child: Arc::new(Mutex::new(child)),
            },
        );

        Ok(session_id)
    }

    pub async fn write(&self, session_id: &str, data: &[u8]) -> Result<()> {
        let writer = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.writer.clone())
                .ok_or_else(|| anyhow!("Local PTY session not found"))?
        };
        let mut w = writer.lock().await;
        w.write_all(data)?;
        w.flush()?;
        Ok(())
    }

    pub async fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<()> {
        let master = {
            let guard = self.sessions.lock().await;
            guard
                .get(session_id)
                .map(|s| s.master.clone())
                .ok_or_else(|| anyhow!("Local PTY session not found"))?
        };
        let m = master.lock().await;
        m.resize(PtySize {
            rows: rows.max(4),
            cols: cols.max(10),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| anyhow!("PTY resize failed: {e}"))?;
        Ok(())
    }

    pub async fn close(&self, session_id: &str) -> Result<()> {
        if let Some(sess) = self.sessions.lock().await.remove(session_id) {
            let mut child = sess.child.lock().await;
            let _ = child.kill();
        }
        Ok(())
    }
}
