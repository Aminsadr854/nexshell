use crate::models::{VaultData, VaultStatus};
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use anyhow::{anyhow, Context, Result};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tokio::sync::RwLock;
use zeroize::Zeroize;

const KEYRING_SERVICE: &str = "io.github.aminsadr854.nexshell";
const KEYRING_USER: &str = "vault-master-key";
const VAULT_FILE_NAME: &str = "vault.nexenc";
const VAULT_MAGIC: &str = "NEXSHELL-VAULT-V1";

#[derive(Debug, Serialize, Deserialize)]
struct EncryptedEnvelope {
    magic: String,
    has_master_password: bool,
    salt_b64: String,
    nonce_b64: String,
    ciphertext_b64: String,
}

pub struct VaultManager {
    vault_path: PathBuf,
    inner: RwLock<VaultRuntime>,
}

struct VaultRuntime {
    data: Option<VaultData>,
    derived_key: Option<[u8; 32]>,
    has_master_password: bool,
    initialized: bool,
}

impl Drop for VaultRuntime {
    fn drop(&mut self) {
        if let Some(ref mut key) = self.derived_key {
            key.zeroize();
        }
    }
}

impl VaultManager {
    pub fn new(app_data_dir: PathBuf) -> Result<Self> {
        fs::create_dir_all(&app_data_dir)
            .with_context(|| format!("failed to create app data dir: {}", app_data_dir.display()))?;
        let vault_path = app_data_dir.join(VAULT_FILE_NAME);

        let manager = Self {
            vault_path,
            inner: RwLock::new(VaultRuntime {
                data: None,
                derived_key: None,
                has_master_password: false,
                initialized: false,
            }),
        };
        Ok(manager)
    }

    pub async fn initialize(&self) -> Result<VaultStatus> {
        let mut guard = self.inner.write().await;

        if !self.vault_path.exists() {
            // Fresh install: auto-generate a strong random key protected by OS Keychain
            let mut key = [0u8; 32];
            rand::rngs::OsRng.fill_bytes(&mut key);
            let _ = store_keychain_secret(&B64.encode(key));

            let default_data = VaultData::default();
            save_encrypted_file(&self.vault_path, &default_data, &key, false, None)?;

            guard.data = Some(default_data);
            guard.derived_key = Some(key);
            guard.has_master_password = false;
            guard.initialized = true;
            return Ok(self.build_status(&guard));
        }

        let raw = fs::read_to_string(&self.vault_path)?;
        let env: EncryptedEnvelope =
            serde_json::from_str(&raw).context("corrupt vault envelope")?;
        if env.magic != VAULT_MAGIC {
            return Err(anyhow!("unsupported vault format"));
        }

        guard.initialized = true;
        guard.has_master_password = env.has_master_password;

        if !env.has_master_password {
            // Try unlocking seamlessly with OS Keychain key
            if let Ok(secret_b64) = read_keychain_secret() {
                if let Ok(key_bytes) = B64.decode(secret_b64.trim()) {
                    if key_bytes.len() == 32 {
                        let mut key = [0u8; 32];
                        key.copy_from_slice(&key_bytes);
                        if let Ok(data) = decrypt_envelope(&env, &key) {
                            guard.data = Some(data);
                            guard.derived_key = Some(key);
                            return Ok(self.build_status(&guard));
                        }
                    }
                }
            }
            // Fallback keyfile for environments without a working keychain daemon
            if let Ok(key) = read_fallback_key(&self.vault_path) {
                if let Ok(data) = decrypt_envelope(&env, &key) {
                    guard.data = Some(data);
                    guard.derived_key = Some(key);
                    return Ok(self.build_status(&guard));
                }
            }
        }

        // If master password is enabled, wait for explicit unlock()
        Ok(self.build_status(&guard))
    }

    pub async fn status(&self) -> VaultStatus {
        let guard = self.inner.read().await;
        self.build_status(&guard)
    }

    fn build_status(&self, guard: &VaultRuntime) -> VaultStatus {
        VaultStatus {
            initialized: guard.initialized,
            locked: guard.data.is_none(),
            has_master_password: guard.has_master_password,
            vault_path: self.vault_path.to_string_lossy().to_string(),
        }
    }

    pub async fn unlock(&self, master_password: &str) -> Result<VaultData> {
        let raw = fs::read_to_string(&self.vault_path)?;
        let env: EncryptedEnvelope = serde_json::from_str(&raw)?;
        let salt = B64.decode(&env.salt_b64)?;
        let key = derive_key_argon2(master_password, &salt)?;
        let data = decrypt_envelope(&env, &key)
            .map_err(|_| anyhow!("Invalid master password or corrupted vault"))?;

        let mut guard = self.inner.write().await;
        guard.data = Some(data.clone());
        guard.derived_key = Some(key);
        guard.has_master_password = env.has_master_password;
        guard.initialized = true;
        Ok(data)
    }

    pub async fn lock(&self) -> Result<()> {
        let mut guard = self.inner.write().await;
        if let Some(ref mut key) = guard.derived_key {
            key.zeroize();
        }
        guard.derived_key = None;
        guard.data = None;
        Ok(())
    }

    pub async fn set_master_password(&self, new_password: Option<String>) -> Result<VaultStatus> {
        let mut guard = self.inner.write().await;
        let data = guard
            .data
            .clone()
            .ok_or_else(|| anyhow!("Vault is locked"))?;

        match new_password.filter(|p| !p.is_empty()) {
            Some(pw) => {
                let mut salt = [0u8; 16];
                rand::rngs::OsRng.fill_bytes(&mut salt);
                let key = derive_key_argon2(&pw, &salt)?;
                save_encrypted_file(&self.vault_path, &data, &key, true, Some(&salt))?;
                let _ = delete_keychain_secret();
                let _ = remove_fallback_key(&self.vault_path);

                guard.derived_key = Some(key);
                guard.has_master_password = true;
            }
            None => {
                // Switch back to seamless OS Keychain protection
                let mut key = [0u8; 32];
                rand::rngs::OsRng.fill_bytes(&mut key);
                if store_keychain_secret(&B64.encode(key)).is_err() {
                    write_fallback_key(&self.vault_path, &key)?;
                }
                save_encrypted_file(&self.vault_path, &data, &key, false, None)?;
                guard.derived_key = Some(key);
                guard.has_master_password = false;
            }
        }

        Ok(self.build_status(&guard))
    }

    pub async fn get_data(&self) -> Result<VaultData> {
        let guard = self.inner.read().await;
        guard
            .data
            .clone()
            .ok_or_else(|| anyhow!("Vault is locked"))
    }

    pub async fn update_data<F, R>(&self, mutator: F) -> Result<R>
    where
        F: FnOnce(&mut VaultData) -> Result<R>,
    {
        let mut guard = self.inner.write().await;
        let has_mp = guard.has_master_password;
        let key = guard
            .derived_key
            .ok_or_else(|| anyhow!("Vault is locked"))?;

        // Read existing salt if master password is used so password stays valid
        let existing_salt = if has_mp && self.vault_path.exists() {
            let raw = fs::read_to_string(&self.vault_path)?;
            let env: EncryptedEnvelope = serde_json::from_str(&raw)?;
            Some(B64.decode(&env.salt_b64)?)
        } else {
            None
        };

        let data = guard
            .data
            .as_mut()
            .ok_or_else(|| anyhow!("Vault is locked"))?;
        let result = mutator(data)?;

        save_encrypted_file(
            &self.vault_path,
            data,
            &key,
            has_mp,
            existing_salt.as_deref(),
        )?;

        if !has_mp {
            if store_keychain_secret(&B64.encode(key)).is_err() {
                let _ = write_fallback_key(&self.vault_path, &key);
            }
        }

        Ok(result)
    }

    pub async fn export_encrypted(&self, export_password: &str) -> Result<String> {
        let data = self.get_data().await?;
        let mut salt = [0u8; 16];
        rand::rngs::OsRng.fill_bytes(&mut salt);
        let key = derive_key_argon2(export_password, &salt)?;
        let env = encrypt_to_envelope(&data, &key, true, Some(&salt))?;
        Ok(serde_json::to_string_pretty(&env)?)
    }

    pub async fn import_encrypted(&self, raw_json: &str, import_password: &str) -> Result<VaultData> {
        let env: EncryptedEnvelope = serde_json::from_str(raw_json)
            .context("Invalid .nexvault backup format")?;
        if env.magic != VAULT_MAGIC {
            return Err(anyhow!("Unsupported .nexvault version"));
        }
        let salt = B64.decode(&env.salt_b64)?;
        let key = derive_key_argon2(import_password, &salt)?;
        let imported = decrypt_envelope(&env, &key)
            .map_err(|_| anyhow!("Wrong backup password or corrupted file"))?;

        self.update_data(|vault| {
            // Merge non-duplicate hosts, keys, snippets, rules
            for h in imported.hosts {
                if !vault.hosts.iter().any(|x| x.id == h.id) {
                    vault.hosts.push(h);
                }
            }
            for id in imported.identities {
                if !vault.identities.iter().any(|x| x.id == id.id) {
                    vault.identities.push(id);
                }
            }
            for k in imported.ssh_keys {
                if !vault.ssh_keys.iter().any(|x| x.id == k.id) {
                    vault.ssh_keys.push(k);
                }
            }
            for s in imported.snippets {
                if !vault.snippets.iter().any(|x| x.id == s.id) {
                    vault.snippets.push(s);
                }
            }
            for pf in imported.port_forwards {
                if !vault.port_forwards.iter().any(|x| x.id == pf.id) {
                    vault.port_forwards.push(pf);
                }
            }
            Ok(vault.clone())
        })
        .await
    }
}

fn derive_key_argon2(password: &str, salt: &[u8]) -> Result<[u8; 32]> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| anyhow!("Argon2 key derivation failed: {e}"))?;
    Ok(key)
}

fn encrypt_to_envelope(
    data: &VaultData,
    key: &[u8; 32],
    has_master_password: bool,
    existing_salt: Option<&[u8]>,
) -> Result<EncryptedEnvelope> {
    let plaintext = serde_json::to_vec(data)?;
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|_| anyhow!("Invalid AES-256 key length"))?;

    let mut nonce_bytes = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_ref())
        .map_err(|_| anyhow!("Vault encryption failed"))?;

    let salt = match existing_salt {
        Some(s) => s.to_vec(),
        None => {
            let mut s = vec![0u8; 16];
            rand::rngs::OsRng.fill_bytes(&mut s);
            s
        }
    };

    Ok(EncryptedEnvelope {
        magic: VAULT_MAGIC.to_string(),
        has_master_password,
        salt_b64: B64.encode(&salt),
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ciphertext),
    })
}

fn decrypt_envelope(env: &EncryptedEnvelope, key: &[u8; 32]) -> Result<VaultData> {
    let nonce_bytes = B64.decode(&env.nonce_b64)?;
    if nonce_bytes.len() != 12 {
        return Err(anyhow!("Invalid nonce size"));
    }
    let ciphertext = B64.decode(&env.ciphertext_b64)?;
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|_| anyhow!("Invalid AES-256 key"))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let plaintext = cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| anyhow!("Decryption authentication failed"))?;
    let data: VaultData = serde_json::from_slice(&plaintext)?;
    Ok(data)
}

fn save_encrypted_file(
    path: &Path,
    data: &VaultData,
    key: &[u8; 32],
    has_master_password: bool,
    existing_salt: Option<&[u8]>,
) -> Result<()> {
    let env = encrypt_to_envelope(data, key, has_master_password, existing_salt)?;
    let json = serde_json::to_string_pretty(&env)?;
    let tmp_path = path.with_extension("nexenc.tmp");
    fs::write(&tmp_path, json)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp_path, path)?;
    Ok(())
}

fn store_keychain_secret(secret: &str) -> Result<()> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?;
    entry.set_password(secret)?;
    Ok(())
}

fn read_keychain_secret() -> Result<String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?;
    Ok(entry.get_password()?)
}

fn delete_keychain_secret() -> Result<()> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?;
    entry.delete_credential()?;
    Ok(())
}

fn fallback_key_path(vault_path: &Path) -> PathBuf {
    vault_path.with_file_name(".vault.key")
}

fn write_fallback_key(vault_path: &Path, key: &[u8; 32]) -> Result<()> {
    let kp = fallback_key_path(vault_path);
    fs::write(&kp, B64.encode(key))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&kp, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn read_fallback_key(vault_path: &Path) -> Result<[u8; 32]> {
    let kp = fallback_key_path(vault_path);
    let raw = fs::read_to_string(&kp)?;
    let bytes = B64.decode(raw.trim())?;
    if bytes.len() != 32 {
        return Err(anyhow!("invalid fallback key length"));
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes);
    Ok(key)
}

fn remove_fallback_key(vault_path: &Path) -> Result<()> {
    let kp = fallback_key_path(vault_path);
    if kp.exists() {
        fs::remove_file(kp)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_encrypt_decrypt() {
        let data = VaultData::default();
        let salt = [7u8; 16];
        let key = derive_key_argon2("super-secret-passphrase", &salt).unwrap();
        let env = encrypt_to_envelope(&data, &key, true, Some(&salt)).unwrap();
        let dec = decrypt_envelope(&env, &key).unwrap();
        assert_eq!(dec.version, data.version);
        assert_eq!(dec.snippets.len(), data.snippets.len());

        let bad_key = derive_key_argon2("wrong-password", &salt).unwrap();
        assert!(decrypt_envelope(&env, &bad_key).is_err());
    }
}
