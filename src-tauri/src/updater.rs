use crate::models::{UpdateInfo, UpdateProgressEvent, UpdaterSettings};
use anyhow::{anyhow, Context, Result};
use futures::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    html_url: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    url: String, // API URL (supports private repo asset downloads with Bearer token!)
    browser_download_url: String,
    size: u64,
}

fn current_platform_label() -> &'static str {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "macos-arm64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "macos-x64"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x64"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "windows-arm64"
    }
    #[cfg(not(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
    )))]
    {
        "linux-x64"
    }
}

fn build_client(token: Option<&str>) -> Result<reqwest::Client> {
    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_str(&format!("NexShell/{APP_VERSION}"))?,
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );
    if let Some(tok) = token.map(str::trim).filter(|t| !t.is_empty()) {
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {tok}"))?,
        );
    }
    Ok(reqwest::Client::builder()
        .default_headers(headers)
        .timeout(std::time::Duration::from_secs(20))
        .build()?)
}

fn parse_semver(tag: &str) -> Option<Version> {
    let clean = tag.trim().trim_start_matches('v').trim_start_matches('V');
    Version::parse(clean).ok()
}

fn select_platform_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let plat = current_platform_label();
    let lower_assets: Vec<(&GitHubAsset, String)> = assets
        .iter()
        .map(|a| (a, a.name.to_ascii_lowercase()))
        .collect();

    match plat {
        "macos-arm64" => lower_assets
            .iter()
            .find(|(_, n)| {
                (n.contains("aarch64") || n.contains("arm64") || n.contains("universal"))
                    && n.ends_with(".dmg")
            })
            .or_else(|| {
                lower_assets.iter().find(|(_, n)| {
                    (n.contains("aarch64") || n.contains("arm64")) && n.ends_with(".app.tar.gz")
                })
            })
            .or_else(|| lower_assets.iter().find(|(_, n)| n.ends_with(".dmg")))
            .map(|(a, _)| *a),
        "macos-x64" => lower_assets
            .iter()
            .find(|(_, n)| {
                (n.contains("x64") || n.contains("x86_64") || n.contains("universal"))
                    && n.ends_with(".dmg")
            })
            .or_else(|| {
                lower_assets.iter().find(|(_, n)| {
                    (n.contains("x64") || n.contains("x86_64")) && n.ends_with(".app.tar.gz")
                })
            })
            .or_else(|| lower_assets.iter().find(|(_, n)| n.ends_with(".dmg")))
            .map(|(a, _)| *a),
        "windows-x64" | "windows-arm64" => lower_assets
            .iter()
            .find(|(_, n)| n.ends_with("-setup.exe") || n.ends_with(".exe"))
            .or_else(|| lower_assets.iter().find(|(_, n)| n.ends_with(".msi")))
            .map(|(a, _)| *a),
        _ => lower_assets
            .iter()
            .find(|(_, n)| n.ends_with(".appimage") || n.ends_with(".deb"))
            .map(|(a, _)| *a),
    }
}

/// Serverless check against GitHub Releases API (supports both public & private repos via optional PAT).
pub async fn check_for_updates(settings: &UpdaterSettings) -> UpdateInfo {
    let platform = current_platform_label().to_string();
    let base_err = |msg: String, requires_auth_hint: bool| UpdateInfo {
        update_available: false,
        current_version: APP_VERSION.to_string(),
        latest_version: APP_VERSION.to_string(),
        release_name: String::new(),
        release_notes: String::new(),
        published_at: None,
        html_url: format!(
            "https://github.com/{}/{}/releases",
            settings.github_owner, settings.github_repo
        ),
        asset_name: None,
        asset_url: None,
        asset_api_url: None,
        asset_size: None,
        checksum_url: None,
        is_prerelease: false,
        platform: platform.clone(),
        requires_auth_hint,
        error: Some(msg),
    };

    let client = match build_client(settings.github_token.as_deref()) {
        Ok(c) => c,
        Err(e) => return base_err(format!("HTTP client error: {e}"), false),
    };

    let owner = settings.github_owner.trim();
    let repo = settings.github_repo.trim();
    if owner.is_empty() || repo.is_empty() {
        return base_err("GitHub repository owner/name is not configured".into(), false);
    }

    let url = if settings.include_prereleases {
        format!("https://api.github.com/repos/{owner}/{repo}/releases?per_page=10")
    } else {
        format!("https://api.github.com/repos/{owner}/{repo}/releases/latest")
    };

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(e) => {
            // Offline or DNS unreachable: fail gracefully without scaring user
            return base_err(format!("Unable to reach GitHub (offline or network error): {e}"), false);
        }
    };

    let status = resp.status();
    if status.as_u16() == 404 || status.as_u16() == 401 || status.as_u16() == 403 {
        let has_token = settings
            .github_token
            .as_deref()
            .map(|t| !t.trim().is_empty())
            .unwrap_or(false);
        let msg = if !has_token {
            "No public releases found (if your repository is private, add a read-only GitHub Token in Settings → Updates, or point to a public releases repo).".to_string()
        } else if status.as_u16() == 404 {
            "No published releases found on GitHub yet. Push a git tag (e.g. v1.0.1) to publish your first release.".to_string()
        } else {
            format!("GitHub API rejected request (HTTP {status}). Verify your GitHub token has 'Contents: Read' permission.")
        };
        return base_err(msg, !has_token);
    }

    if !status.is_success() {
        return base_err(format!("GitHub API error: HTTP {status}"), false);
    }

    let release: GitHubRelease = if settings.include_prereleases {
        match resp.json::<Vec<GitHubRelease>>().await {
            Ok(list) => match list.into_iter().find(|r| !r.draft) {
                Some(r) => r,
                None => return base_err("No published releases available yet.".into(), false),
            },
            Err(e) => return base_err(format!("Invalid GitHub releases response: {e}"), false),
        }
    } else {
        match resp.json::<GitHubRelease>().await {
            Ok(r) => r,
            Err(e) => return base_err(format!("Invalid GitHub release JSON: {e}"), false),
        }
    };

    let current_ver = parse_semver(APP_VERSION).unwrap_or_else(|| Version::new(1, 0, 0));
    let latest_ver = parse_semver(&release.tag_name).unwrap_or_else(|| current_ver.clone());
    let update_available = latest_ver > current_ver;

    let selected_asset = select_platform_asset(&release.assets);
    let checksum_asset = selected_asset
        .and_then(|sel| {
            let sel_lower = sel.name.to_ascii_lowercase();
            release.assets.iter().find(|a| {
                let n = a.name.to_ascii_lowercase();
                (n.contains("sha256") || n.contains("checksums"))
                    && (n.starts_with(&sel_lower) || n.contains(&platform.to_ascii_lowercase()))
            })
        })
        .or_else(|| {
            release.assets.iter().find(|a| {
                let n = a.name.to_ascii_lowercase();
                n.contains("sha256") || n.contains("checksums")
            })
        });

    UpdateInfo {
        update_available,
        current_version: current_ver.to_string(),
        latest_version: latest_ver.to_string(),
        release_name: release.name.unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at,
        html_url: release.html_url,
        asset_name: selected_asset.map(|a| a.name.clone()),
        asset_url: selected_asset.map(|a| a.browser_download_url.clone()),
        asset_api_url: selected_asset.map(|a| a.url.clone()),
        asset_size: selected_asset.map(|a| a.size),
        checksum_url: checksum_asset.map(|a| a.url.clone()),
        is_prerelease: release.prerelease,
        platform,
        requires_auth_hint: false,
        error: None,
    }
}

/// Download the selected release asset with progress notifications, verify SHA-256 if available,
/// and automatically apply/launch the installer for macOS or Windows.
pub async fn download_and_install_update(
    app: AppHandle,
    info: UpdateInfo,
    settings: UpdaterSettings,
) -> Result<String> {
    let asset_name = info
        .asset_name
        .clone()
        .ok_or_else(|| anyhow!("No matching installer asset found for {}", info.platform))?;

    let has_token = settings
        .github_token
        .as_deref()
        .map(|t| !t.trim().is_empty())
        .unwrap_or(false);

    // For private repos, GitHub requires downloading via asset API URL with Accept: application/octet-stream
    let download_url = if has_token {
        info.asset_api_url
            .clone()
            .or(info.asset_url.clone())
            .ok_or_else(|| anyhow!("Missing asset download URL"))?
    } else {
        info.asset_url
            .clone()
            .or(info.asset_api_url.clone())
            .ok_or_else(|| anyhow!("Missing asset download URL"))?
    };

    let emit_progress = |stage: &str, downloaded: u64, total: u64, msg: &str| {
        let pct = if total > 0 {
            ((downloaded as f64 / total as f64) * 100.0).min(100.0) as f32
        } else {
            0.0
        };
        let _ = app.emit(
            "updater://progress",
            UpdateProgressEvent {
                stage: stage.to_string(),
                downloaded_bytes: downloaded,
                total_bytes: total,
                percent: pct,
                message: msg.to_string(),
            },
        );
    };

    emit_progress("downloading", 0, info.asset_size.unwrap_or(0), &format!("Downloading {asset_name}..."));

    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_str(&format!("NexShell/{APP_VERSION}"))?,
    );
    headers.insert(ACCEPT, HeaderValue::from_static("application/octet-stream"));
    if let Some(tok) = settings.github_token.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {tok}"))?,
        );
    }

    let client = reqwest::Client::builder()
        .default_headers(headers)
        .timeout(std::time::Duration::from_secs(600))
        .build()?;

    let resp = client
        .get(&download_url)
        .send()
        .await
        .context("Failed to start update download")?;

    if !resp.status().is_success() {
        let code = resp.status();
        emit_progress("error", 0, 0, &format!("Download failed (HTTP {code})"));
        return Err(anyhow!("Download failed with HTTP {code}"));
    }

    let total_bytes = resp.content_length().or(info.asset_size).unwrap_or(0);
    let download_dir = std::env::temp_dir().join("nexshell-updates");
    std::fs::create_dir_all(&download_dir)?;
    let target_file = download_dir.join(&asset_name);

    let mut file = tokio::fs::File::create(&target_file).await?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context("Download stream interrupted")?;
        file.write_all(&chunk).await?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;
        if last_emit.elapsed().as_millis() >= 120 {
            emit_progress(
                "downloading",
                downloaded,
                total_bytes,
                &format!("Downloading {asset_name}..."),
            );
            last_emit = std::time::Instant::now();
        }
    }
    file.flush().await?;
    drop(file);

    let actual_sha256 = hex::encode(hasher.finalize());

    // Optional SHA-256 verification when release includes SHA256SUMS.txt
    if let Some(ref checksum_url) = info.checksum_url {
        emit_progress("verifying", downloaded, total_bytes, "Verifying SHA-256 checksum...");
        if let Ok(chk_resp) = client.get(checksum_url).send().await {
            if chk_resp.status().is_success() {
                if let Ok(text) = chk_resp.text().await {
                    for line in text.lines() {
                        if line.contains(&asset_name) {
                            if let Some(expected) = line.split_whitespace().next() {
                                if !expected.eq_ignore_ascii_case(&actual_sha256) {
                                    let _ = std::fs::remove_file(&target_file);
                                    emit_progress("error", downloaded, total_bytes, "SHA-256 checksum mismatch!");
                                    return Err(anyhow!(
                                        "Security check failed: SHA-256 mismatch (expected {expected}, got {actual_sha256})"
                                    ));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    emit_progress("installing", total_bytes, total_bytes, "Installing update...");
    let result_msg = apply_downloaded_installer(&target_file, &app)?;
    emit_progress("ready", total_bytes, total_bytes, &result_msg);

    Ok(result_msg)
}

fn apply_downloaded_installer(file_path: &PathBuf, app: &AppHandle) -> Result<String> {
    let lower = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    #[cfg(target_os = "macos")]
    {
        if lower.ends_with(".app.tar.gz") {
            // Atomic in-place macOS .app replacement when installed in /Applications
            let extract_dir = file_path.parent().unwrap().join("extracted");
            let _ = std::fs::remove_dir_all(&extract_dir);
            std::fs::create_dir_all(&extract_dir)?;

            let tar_gz = std::fs::File::open(file_path)?;
            let dec = flate2::read::GzDecoder::new(tar_gz);
            let mut archive = tar::Archive::new(dec);
            archive.unpack(&extract_dir)?;

            // Locate extracted .app bundle
            let extracted_app = std::fs::read_dir(&extract_dir)?
                .filter_map(|e| e.ok())
                .map(|e| e.path())
                .find(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                .ok_or_else(|| anyhow!("No .app bundle found inside update archive"))?;

            // Determine currently running .app path
            let current_exe = std::env::current_exe()?;
            let current_app = current_exe
                .ancestors()
                .find(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                .map(|p| p.to_path_buf());

            if let Some(target_app) = current_app {
                let script = format!(
                    "sleep 1; rm -rf '{dst}'; mv '{src}' '{dst}'; open -a '{dst}'",
                    src = extracted_app.display(),
                    dst = target_app.display()
                );
                std::process::Command::new("/bin/sh")
                    .arg("-c")
                    .arg(script)
                    .spawn()?;
                app.exit(0);
                return Ok("Applying update and restarting NexShell...".into());
            }
        }

        if lower.ends_with(".dmg") {
            // Mount DMG silently, copy NexShell.app atomically over the running .app, detach, and relaunch!
            let current_exe = std::env::current_exe()?;
            let current_app = current_exe
                .ancestors()
                .find(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                .map(|p| p.to_path_buf());

            if let Some(target_app) = current_app {
                let mount_dir = file_path.parent().unwrap().join("dmg-mount");
                let stage_dir = file_path.parent().unwrap().join("dmg-stage");
                let _ = std::fs::remove_dir_all(&stage_dir);
                std::fs::create_dir_all(&mount_dir)?;
                std::fs::create_dir_all(&stage_dir)?;

                let attach_ok = std::process::Command::new("hdiutil")
                    .args([
                        "attach",
                        &file_path.to_string_lossy(),
                        "-nobrowse",
                        "-readonly",
                        "-mountpoint",
                        &mount_dir.to_string_lossy(),
                    ])
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);

                if attach_ok {
                    let mounted_app = std::fs::read_dir(&mount_dir)?
                        .filter_map(|e| e.ok())
                        .map(|e| e.path())
                        .find(|p| p.extension().and_then(|e| e.to_str()) == Some("app"));

                    if let Some(src_app) = mounted_app {
                        let staged_app = stage_dir.join(
                            src_app
                                .file_name()
                                .unwrap_or_else(|| std::ffi::OsStr::new("NexShell.app")),
                        );
                        let copy_ok = std::process::Command::new("cp")
                            .args([
                                "-R",
                                &src_app.to_string_lossy(),
                                &staged_app.to_string_lossy(),
                            ])
                            .status()
                            .map(|s| s.success())
                            .unwrap_or(false);

                        let _ = std::process::Command::new("hdiutil")
                            .args(["detach", &mount_dir.to_string_lossy(), "-force"])
                            .status();

                        if copy_ok {
                            let script = format!(
                                "sleep 1; rm -rf '{dst}'; mv '{src}' '{dst}'; open -a '{dst}'",
                                src = staged_app.display(),
                                dst = target_app.display()
                            );
                            std::process::Command::new("/bin/sh")
                                .arg("-c")
                                .arg(script)
                                .spawn()?;
                            app.exit(0);
                            return Ok("Applying update and restarting NexShell...".into());
                        }
                    } else {
                        let _ = std::process::Command::new("hdiutil")
                            .args(["detach", &mount_dir.to_string_lossy(), "-force"])
                            .status();
                    }
                }
            }
        }

        // Fallback macOS: open .dmg installer cleanly in Finder
        std::process::Command::new("open").arg(file_path).spawn()?;
        return Ok(format!(
            "Installer opened ({}). Drag NexShell to Applications to complete update.",
            file_path.file_name().unwrap_or_default().to_string_lossy()
        ));
    }

    #[cfg(target_os = "windows")]
    {
        if lower.ends_with(".msi") {
            std::process::Command::new("msiexec")
                .args(["/i", &file_path.to_string_lossy(), "/passive"])
                .spawn()?;
        } else {
            std::process::Command::new(file_path).spawn()?;
        }
        app.exit(0);
        return Ok("Update installer launched. NexShell will restart shortly.".into());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, lower);
        Ok(format!("Update downloaded to {}", file_path.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_semver_tags() {
        assert_eq!(parse_semver("v1.2.3").unwrap(), Version::new(1, 2, 3));
        assert_eq!(parse_semver("V2.0.0-beta.1").unwrap().major, 2);
        assert!(parse_semver("v1.0.1").unwrap() > parse_semver("1.0.0").unwrap());
    }

    #[test]
    fn selects_matching_platform_asset() {
        let assets = vec![
            GitHubAsset {
                name: "NexShell_1.1.0_aarch64.dmg".into(),
                url: "https://api.github.com/a1".into(),
                browser_download_url: "https://github.com/a1".into(),
                size: 100,
            },
            GitHubAsset {
                name: "NexShell_1.1.0_x64.dmg".into(),
                url: "https://api.github.com/a2".into(),
                browser_download_url: "https://github.com/a2".into(),
                size: 100,
            },
            GitHubAsset {
                name: "NexShell_1.1.0_x64-setup.exe".into(),
                url: "https://api.github.com/a3".into(),
                browser_download_url: "https://github.com/a3".into(),
                size: 100,
            },
        ];
        let picked = select_platform_asset(&assets).expect("should pick asset");
        #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
        assert!(picked.name.contains("aarch64.dmg"));
        #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
        assert!(picked.name.contains("x64.dmg"));
        #[cfg(target_os = "windows")]
        assert!(picked.name.ends_with(".exe"));
    }
}
