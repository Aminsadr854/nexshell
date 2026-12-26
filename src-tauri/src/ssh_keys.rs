use crate::models::SshKeyEntry;
use anyhow::{anyhow, Result};
use chrono::Utc;
use russh::keys::{
    decode_secret_key,
    ssh_key::{Algorithm, EcdsaCurve, HashAlg, LineEnding, PrivateKey},
};
use std::fs;
use std::path::Path;
use uuid::Uuid;

pub fn generate_ssh_key(
    name: String,
    algorithm: &str,
    passphrase: Option<String>,
) -> Result<SshKeyEntry> {
    let algo = match algorithm.to_ascii_lowercase().as_str() {
        "ed25519" => Algorithm::Ed25519,
        "ecdsa" | "ecdsa-p256" => Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP256,
        },
        "ecdsa-p384" => Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP384,
        },
        "rsa" | "rsa-sha2-512" => Algorithm::Rsa {
            hash: Some(HashAlg::Sha512),
        },
        other => return Err(anyhow!("Unsupported SSH key algorithm: {other}")),
    };

    let mut rng = rand10::rng();
    let mut private = PrivateKey::random(&mut rng, algo)
        .map_err(|e| anyhow!("Key generation failed: {e}"))?;
    private.set_comment(name.as_str());

    let fingerprint = private.fingerprint(HashAlg::Sha256).to_string();
    let public_key = private
        .public_key()
        .to_openssh()
        .map_err(|e| anyhow!("Failed to serialize public key: {e}"))?;

    let pem = if let Some(ref pw) = passphrase.as_deref().filter(|s| !s.is_empty()) {
        let encrypted = private
            .encrypt(&mut rng, pw.as_bytes())
            .map_err(|e| anyhow!("Failed to encrypt private key: {e}"))?;
        encrypted
            .to_openssh(LineEnding::LF)
            .map_err(|e| anyhow!("Failed to encode encrypted key: {e}"))?
            .to_string()
    } else {
        private
            .to_openssh(LineEnding::LF)
            .map_err(|e| anyhow!("Failed to encode private key: {e}"))?
            .to_string()
    };

    Ok(SshKeyEntry {
        id: Uuid::new_v4().to_string(),
        name,
        algorithm: algorithm.to_string(),
        fingerprint,
        public_key,
        private_key_pem: pem,
        passphrase: passphrase.filter(|s| !s.is_empty()),
        source_path: None,
        created_at: Utc::now(),
    })
}

pub fn import_ssh_key_from_pem(
    name: String,
    pem: String,
    passphrase: Option<String>,
    source_path: Option<String>,
) -> Result<SshKeyEntry> {
    let pw = passphrase.as_deref().filter(|s| !s.is_empty());
    let private = decode_secret_key(&pem, pw)
        .map_err(|e| anyhow!("Failed to parse SSH private key (wrong passphrase?): {e}"))?;

    let algo = private.algorithm().to_string();
    let fingerprint = private.fingerprint(HashAlg::Sha256).to_string();
    let public_key = private
        .public_key()
        .to_openssh()
        .map_err(|e| anyhow!("Failed to format public key: {e}"))?;

    Ok(SshKeyEntry {
        id: Uuid::new_v4().to_string(),
        name,
        algorithm: algo,
        fingerprint,
        public_key,
        private_key_pem: pem,
        passphrase: passphrase.filter(|s| !s.is_empty()),
        source_path,
        created_at: Utc::now(),
    })
}

pub fn import_ssh_key_from_path(
    name: Option<String>,
    path: &Path,
    passphrase: Option<String>,
) -> Result<SshKeyEntry> {
    let pem = fs::read_to_string(path)
        .map_err(|e| anyhow!("Cannot read key file {}: {e}", path.display()))?;
    let derived_name = name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            path.file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "Imported Key".to_string())
        });
    import_ssh_key_from_pem(
        derived_name,
        pem,
        passphrase,
        Some(path.to_string_lossy().to_string()),
    )
}

/// Discover standard private key files in `~/.ssh/` for one-click import.
pub fn discover_local_ssh_keys() -> Vec<String> {
    let mut found = Vec::new();
    let Some(ssh_dir) = dirs::home_dir().map(|h| h.join(".ssh")) else {
        return found;
    };
    let Ok(entries) = fs::read_dir(&ssh_dir) else {
        return found;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(".pub")
            || name == "config"
            || name == "known_hosts"
            || name == "known_hosts.old"
            || name == "authorized_keys"
            || name.starts_with('.')
        {
            continue;
        }
        if let Ok(head) = fs::read_to_string(&path) {
            if head.contains("PRIVATE KEY") {
                found.push(path.to_string_lossy().to_string());
            }
        }
    }
    found.sort();
    found
}
