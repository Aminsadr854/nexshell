use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Ssh,
    Rdp,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AuthMethod {
    Password,
    PrivateKey,
    Agent,
    KeyboardInteractive,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RdpOptions {
    #[serde(default = "default_rdp_width")]
    pub width: u16,
    #[serde(default = "default_rdp_height")]
    pub height: u16,
    #[serde(default = "default_true")]
    pub dynamic_resize: bool,
    #[serde(default = "default_true")]
    pub enable_nla: bool,
    #[serde(default = "default_true")]
    pub ignore_certificate: bool,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default = "default_true")]
    pub clipboard: bool,
    #[serde(default = "default_color_depth")]
    pub color_depth: u8,
}

fn default_rdp_width() -> u16 {
    1280
}
fn default_rdp_height() -> u16 {
    800
}
fn default_true() -> bool {
    true
}
fn default_color_depth() -> u8 {
    32
}

impl Default for RdpOptions {
    fn default() -> Self {
        Self {
            width: default_rdp_width(),
            height: default_rdp_height(),
            dynamic_resize: true,
            enable_nla: true,
            ignore_certificate: true,
            domain: None,
            clipboard: true,
            color_depth: 32,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshOptions {
    #[serde(default)]
    pub jump_host_id: Option<String>,
    #[serde(default)]
    pub forward_agent: bool,
    #[serde(default = "default_keepalive")]
    pub keepalive_secs: u64,
    #[serde(default)]
    pub startup_command: Option<String>,
    #[serde(default = "default_term_type")]
    pub term_type: String,
    #[serde(default)]
    pub compression: bool,
    #[serde(default)]
    pub environment: HashMap<String, String>,
}

fn default_keepalive() -> u64 {
    30
}
fn default_term_type() -> String {
    "xterm-256color".to_string()
}

impl Default for SshOptions {
    fn default() -> Self {
        Self {
            jump_host_id: None,
            forward_agent: false,
            keepalive_secs: default_keepalive(),
            startup_command: None,
            term_type: default_term_type(),
            compression: false,
            environment: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostEntry {
    pub id: String,
    pub name: String,
    pub protocol: Protocol,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub auth_method: AuthMethod,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub key_id: Option<String>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub key_passphrase: Option<String>,
    #[serde(default)]
    pub identity_id: Option<String>,
    #[serde(default)]
    pub group: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub ssh_options: SshOptions,
    #[serde(default)]
    pub rdp_options: RdpOptions,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub last_connected_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityEntry {
    pub id: String,
    pub name: String,
    pub username: String,
    pub auth_method: AuthMethod,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub key_id: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyEntry {
    pub id: String,
    pub name: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub public_key: String,
    pub private_key_pem: String,
    #[serde(default)]
    pub passphrase: Option<String>,
    #[serde(default)]
    pub source_path: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub auto_enter: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TunnelKind {
    Local,
    Remote,
    Dynamic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortForwardRule {
    pub id: String,
    pub name: String,
    pub host_id: String,
    pub kind: TunnelKind,
    pub bind_address: String,
    pub bind_port: u16,
    #[serde(default)]
    pub target_host: String,
    #[serde(default)]
    pub target_port: u16,
    #[serde(default)]
    pub auto_start: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHostEntry {
    pub id: String,
    pub host_port: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub public_key_base64: String,
    pub added_at: DateTime<Utc>,
    pub last_seen_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterSettings {
    #[serde(default = "default_true")]
    pub auto_check: bool,
    #[serde(default = "default_github_owner")]
    pub github_owner: String,
    #[serde(default = "default_github_repo")]
    pub github_repo: String,
    #[serde(default)]
    pub github_token: Option<String>,
    #[serde(default)]
    pub include_prereleases: bool,
    #[serde(default)]
    pub skipped_version: Option<String>,
    #[serde(default = "default_check_interval_hours")]
    pub check_interval_hours: u64,
}

fn default_github_owner() -> String {
    "Aminsadr854".to_string()
}
fn default_github_repo() -> String {
    "nexshell".to_string()
}
fn default_check_interval_hours() -> u64 {
    6
}

impl Default for UpdaterSettings {
    fn default() -> Self {
        Self {
            auto_check: true,
            github_owner: default_github_owner(),
            github_repo: default_github_repo(),
            github_token: None,
            include_prereleases: false,
            skipped_version: None,
            check_interval_hours: default_check_interval_hours(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    #[serde(default = "default_font_size")]
    pub font_size: u16,
    #[serde(default = "default_line_height")]
    pub line_height: f32,
    #[serde(default = "default_scrollback")]
    pub scrollback: u32,
    #[serde(default = "default_cursor_style")]
    pub cursor_style: String,
    #[serde(default = "default_true")]
    pub cursor_blink: bool,
    #[serde(default = "default_true")]
    pub copy_on_select: bool,
    #[serde(default = "default_true")]
    pub right_click_paste: bool,
    #[serde(default)]
    pub bell_sound: bool,
}

fn default_theme() -> String {
    "tokyo-night".to_string()
}
fn default_font_family() -> String {
    "'JetBrains Mono', 'SF Mono', 'Cascadia Code', Menlo, Monaco, Consolas, monospace".to_string()
}
fn default_font_size() -> u16 {
    13
}
fn default_line_height() -> f32 {
    1.25
}
fn default_scrollback() -> u32 {
    10_000
}
fn default_cursor_style() -> String {
    "bar".to_string()
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            font_family: default_font_family(),
            font_size: default_font_size(),
            line_height: default_line_height(),
            scrollback: default_scrollback(),
            cursor_style: default_cursor_style(),
            cursor_blink: true,
            copy_on_select: true,
            right_click_paste: true,
            bell_sound: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_ui_theme")]
    pub ui_theme: String,
    #[serde(default = "default_true")]
    pub show_server_telemetry: bool,
    #[serde(default = "default_true")]
    pub verify_host_keys: bool,
    #[serde(default)]
    pub auto_lock_minutes: u32,
    #[serde(default)]
    pub terminal: TerminalSettings,
    #[serde(default)]
    pub updater: UpdaterSettings,
}

fn default_ui_theme() -> String {
    "dark".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ui_theme: default_ui_theme(),
            show_server_telemetry: true,
            verify_host_keys: true,
            auto_lock_minutes: 0,
            terminal: TerminalSettings::default(),
            updater: UpdaterSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultData {
    pub version: u32,
    #[serde(default)]
    pub hosts: Vec<HostEntry>,
    #[serde(default)]
    pub identities: Vec<IdentityEntry>,
    #[serde(default)]
    pub ssh_keys: Vec<SshKeyEntry>,
    #[serde(default)]
    pub snippets: Vec<SnippetEntry>,
    #[serde(default)]
    pub port_forwards: Vec<PortForwardRule>,
    #[serde(default)]
    pub known_hosts: Vec<KnownHostEntry>,
    #[serde(default)]
    pub settings: AppSettings,
}

impl Default for VaultData {
    fn default() -> Self {
        let now = Utc::now();
        Self {
            version: 1,
            hosts: Vec::new(),
            identities: Vec::new(),
            ssh_keys: Vec::new(),
            snippets: vec![
                SnippetEntry {
                    id: Uuid::new_v4().to_string(),
                    name: "System Resource Overview".to_string(),
                    command: "uname -a && uptime && free -h && df -hT".to_string(),
                    description: "Quick Linux OS, uptime, memory, and disk usage summary".to_string(),
                    category: "Diagnostics".to_string(),
                    tags: vec!["linux".into(), "system".into()],
                    auto_enter: true,
                    created_at: now,
                },
                SnippetEntry {
                    id: Uuid::new_v4().to_string(),
                    name: "Docker Running Containers".to_string(),
                    command: "docker ps --format \"table {{.Names}}\\t{{.Status}}\\t{{.Ports}}\"".to_string(),
                    description: "Compact view of running Docker containers and exposed ports".to_string(),
                    category: "Containers".to_string(),
                    tags: vec!["docker".into()],
                    auto_enter: true,
                    created_at: now,
                },
                SnippetEntry {
                    id: Uuid::new_v4().to_string(),
                    name: "Listening TCP/UDP Ports".to_string(),
                    command: "ss -tulnp || netstat -tulnp".to_string(),
                    description: "Show open listening sockets and owning processes".to_string(),
                    category: "Networking".to_string(),
                    tags: vec!["network".into(), "ports".into()],
                    auto_enter: true,
                    created_at: now,
                },
                SnippetEntry {
                    id: Uuid::new_v4().to_string(),
                    name: "Journalctl Errors (Last Hour)".to_string(),
                    command: "journalctl -p err..alert --since \"1 hour ago\" --no-pager".to_string(),
                    description: "Inspect recent systemd errors and alerts".to_string(),
                    category: "Logs".to_string(),
                    tags: vec!["systemd".into(), "logs".into()],
                    auto_enter: true,
                    created_at: now,
                },
            ],
            port_forwards: Vec::new(),
            known_hosts: Vec::new(),
            settings: AppSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub initialized: bool,
    pub locked: bool,
    pub has_master_password: bool,
    pub vault_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub permissions: u32,
    pub permissions_text: String,
    pub modified: Option<i64>,
    pub owner: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressEvent {
    pub transfer_id: String,
    pub direction: String, // "upload" | "download"
    pub file_name: String,
    pub bytes_transferred: u64,
    pub total_bytes: u64,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerTelemetry {
    pub session_id: String,
    pub hostname: String,
    pub os_name: String,
    pub uptime: String,
    pub load_avg: String,
    pub cpu_percent: f32,
    pub mem_used_mb: u64,
    pub mem_total_mb: u64,
    pub disk_used_gb: f32,
    pub disk_total_gb: f32,
    pub disk_percent: f32,
    pub sampled_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveTunnelInfo {
    pub id: String,
    pub rule_id: String,
    pub name: String,
    pub host_id: String,
    pub kind: TunnelKind,
    pub bind_address: String,
    pub bind_port: u16,
    pub target_host: String,
    pub target_port: u16,
    pub active_connections: u64,
    pub bytes_tx: u64,
    pub bytes_rx: u64,
    pub started_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyPrompt {
    pub request_id: String,
    pub host_port: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub public_key_base64: String,
    pub status: String, // "unknown" | "mismatch"
    pub previous_fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub update_available: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub published_at: Option<String>,
    pub html_url: String,
    pub asset_name: Option<String>,
    pub asset_url: Option<String>,
    pub asset_api_url: Option<String>,
    pub asset_size: Option<u64>,
    pub checksum_url: Option<String>,
    pub is_prerelease: bool,
    pub platform: String,
    pub requires_auth_hint: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String, // "downloading" | "verifying" | "installing" | "ready" | "error"
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedSshHost {
    pub alias: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub identity_file: Option<String>,
    pub proxy_jump: Option<String>,
    pub forward_agent: bool,
}
