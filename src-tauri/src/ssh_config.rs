use crate::models::ImportedSshHost;
use anyhow::Result;
use std::fs;
use std::path::PathBuf;

/// Parse standard OpenSSH `~/.ssh/config` file into importable host records.
pub fn parse_ssh_config_file(path: Option<PathBuf>) -> Result<Vec<ImportedSshHost>> {
    let config_path = match path {
        Some(p) => p,
        None => dirs::home_dir()
            .ok_or_else(|| anyhow::anyhow!("Could not locate home directory"))?
            .join(".ssh")
            .join("config"),
    };

    if !config_path.exists() {
        return Ok(Vec::new());
    }

    let content = fs::read_to_string(&config_path)?;
    Ok(parse_ssh_config_str(&content))
}

pub fn parse_ssh_config_str(content: &str) -> Vec<ImportedSshHost> {
    let mut result = Vec::new();
    let mut current: Option<ImportedSshHost> = None;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }

        // Split key and value (handles both whitespace and '=' delimiters)
        let (key, val) = if let Some(idx) = line.find(|c: char| c.is_whitespace() || c == '=') {
            let k = line[..idx].trim().to_ascii_lowercase();
            let v = line[idx..].trim_start_matches(|c: char| c.is_whitespace() || c == '=').trim();
            // Strip surrounding quotes if any
            let v = v.trim_matches('"').trim_matches('\'').to_string();
            (k, v)
        } else {
            continue;
        };

        if key == "host" {
            if let Some(prev) = current.take() {
                if !prev.hostname.is_empty() {
                    result.push(prev);
                }
            }
            // Take first non-wildcard alias
            let alias = val
                .split_whitespace()
                .find(|s| !s.contains('*') && !s.contains('?') && !s.starts_with('!'))
                .map(|s| s.to_string());

            if let Some(alias) = alias {
                current = Some(ImportedSshHost {
                    hostname: alias.clone(),
                    alias,
                    port: 22,
                    username: std::env::var("USER")
                        .or_else(|_| std::env::var("USERNAME"))
                        .unwrap_or_else(|_| "root".to_string()),
                    identity_file: None,
                    proxy_jump: None,
                    forward_agent: false,
                });
            }
            continue;
        }

        if let Some(ref mut host) = current {
            match key.as_str() {
                "hostname" => host.hostname = val,
                "user" => host.username = val,
                "port" => {
                    if let Ok(p) = val.parse::<u16>() {
                        host.port = p;
                    }
                }
                "identityfile" => {
                    host.identity_file = Some(expand_tilde(&val));
                }
                "proxyjump" => {
                    host.proxy_jump = Some(val);
                }
                "forwardagent" => {
                    host.forward_agent = val.eq_ignore_ascii_case("yes");
                }
                _ => {}
            }
        }
    }

    if let Some(last) = current {
        if !last.hostname.is_empty() {
            result.push(last);
        }
    }

    result
}

fn expand_tilde(path: &str) -> String {
    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest).to_string_lossy().to_string();
        }
    }
    path.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_typical_ssh_config() {
        let sample = r#"
# Comment
Host *
    ServerAliveInterval 60

Host prod-api
    HostName 10.0.1.50
    User deploy
    Port 2222
    IdentityFile ~/.ssh/id_ed25519
    ForwardAgent yes
    ProxyJump bastion

Host bastion
    HostName 203.0.113.10
    User ubuntu
"#;
        let hosts = parse_ssh_config_str(sample);
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[0].alias, "prod-api");
        assert_eq!(hosts[0].hostname, "10.0.1.50");
        assert_eq!(hosts[0].username, "deploy");
        assert_eq!(hosts[0].port, 2222);
        assert!(hosts[0].forward_agent);
        assert_eq!(hosts[0].proxy_jump.as_deref(), Some("bastion"));
        assert_eq!(hosts[1].alias, "bastion");
        assert_eq!(hosts[1].port, 22);
    }
}
