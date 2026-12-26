<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="NexShell Logo" width="96" height="96" />

# NexShell

**A blazing-fast, native SSH, SFTP & RDP desktop client for macOS and Windows.**  
Built on a **100% Pure-Rust protocol core** with a **Frosted Liquid Glass** interface.

<p>
  <a href="https://github.com/Aminsadr854/nexshell/releases/latest">
    <img src="https://img.shields.io/github/v/release/Aminsadr854/nexshell?style=for-the-badge&color=6366f1&label=Latest%20Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/Aminsadr854/nexshell/releases/latest">
    <img src="https://img.shields.io/github/downloads/Aminsadr854/nexshell/total?style=for-the-badge&color=0ea5e9&label=Downloads" alt="Total Downloads" />
  </a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-8b5cf6?style=for-the-badge" alt="Platform: macOS & Windows" />
  <img src="https://img.shields.io/badge/Core-100%25%20Rust-f97316?style=for-the-badge&logo=rust&logoColor=white" alt="100% Rust" />
  <img src="https://img.shields.io/badge/Vault-AES--256--GCM%20%2B%20Argon2id-10b981?style=for-the-badge" alt="AES-256-GCM + Argon2id" />
</p>

<p>
  <a href="https://github.com/Aminsadr854/nexshell/releases/latest">
    <img src="https://img.shields.io/badge/Download%20for%20macOS%20(Apple%20Silicon)-.dmg-111827?style=for-the-badge&logo=apple&logoColor=white" alt="Download for macOS Apple Silicon" />
  </a>
  &nbsp;
  <a href="https://github.com/Aminsadr854/nexshell/releases/latest">
    <img src="https://img.shields.io/badge/Download%20for%20Windows%20(64--bit)-.exe-0078D4?style=for-the-badge&logo=windows11&logoColor=white" alt="Download for Windows" />
  </a>
</p>

<br />

<img src="docs/screenshots/hosts-dashboard.png" alt="NexShell Hosts & Connections Dashboard" width="100%" />

</div>

---

## Why NexShell?

Most modern terminal and remote desktop clients force a tradeoff: either sluggish 300 MB Electron apps with paid subscriptions, or dated legacy tools split across separate SSH, SFTP, and RDP programs. **NexShell unifies all three into one lightweight (~11 MB), native Rust desktop application.**

| Highlight | What you get |
| :--- | :--- |
| **Pure-Rust Protocol Core** | Powered by `russh`, `russh-sftp`, `IronRDP`, and `portable-pty` — instant startup, low RAM footprint, and zero FreeRDP/OpenSSL runtime dependencies. |
| **60/120 FPS Embedded RDP** | Pure-Rust **IronRDP** with **MS-RDPEGFX** graphics pipeline, ClearCodec/RemoteFX decoding, hardware cursor, dynamic resize (`MS-RDPEDISP`), and a built-in **Frame Generator (`Off / Smooth / Ultra`)** for ultra-fluid scrolling. |
| **Frosted Liquid Glass UI** | WebGL2-rendered frosted glass dock, traveling-lens segmented tabs, Spotlight-style `⌘K` Quick Connect, and silky-smooth zero-lag transitions. |
| **Zero-Knowledge Local Vault** | Hosts, passwords, private keys, identities, and known-host fingerprints stay strictly on your machine, encrypted with **AES-256-GCM + Argon2id**. |
| **Built-in Auto-Updater** | Automatically notifies you when a new version is available and installs updates directly in-app with SHA-256 integrity verification. |

---

## Real Screenshots

### Live SSH Terminal & Real-Time Server Telemetry
Connect directly or through multi-hop **ProxyJump / Bastion** hosts with a GPU-accelerated `xterm.js` terminal, live **CPU / RAM / Disk / Load / Uptime** telemetry bar, multi-tab **Command Broadcast**, inline search, and one-click SFTP launch.

<img src="docs/screenshots/ssh-terminal.png" alt="NexShell SSH Terminal with Live Server Telemetry" width="100%" />

### Dual-Pane SFTP File Manager
Browse local and remote filesystems side-by-side, pull or push files with live progress tracking, edit remote config files inline with syntax-clean monospace view, and run `mkdir`, `rename`, `chmod`, and delete in one click.

<img src="docs/screenshots/sftp-manager.png" alt="NexShell Dual-Pane SFTP File Manager" width="100%" />

### Port Forwarding Tunnels & Instant Quick Connect (`⌘K`)

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tunnels.png" alt="SSH Port Forwarding & SOCKS5 Tunnels" width="100%" />
      <p align="center"><b>Local (<code>-L</code>), Remote (<code>-R</code>) & SOCKS5 (<code>-D</code>) Tunnels</b><br />Live active connection count and TX/RX bandwidth counters.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/command-palette.png" alt="Quick Connect Command Palette" width="100%" />
      <p align="center"><b>Spotlight-Style Command Palette (<code>⌘K</code>)</b><br />Fuzzy-jump to any host, run snippets, or type <code>ssh user@host</code> / <code>rdp user@host</code>.</p>
    </td>
  </tr>
</table>

### SSH Key Manager, Reusable Identities & Trust Store
Generate **Ed25519**, **ECDSA (P-256/P-384)**, or **RSA-4096** key pairs right inside your encrypted vault, import existing keys, deploy public keys to remote servers in one click (`ssh-copy-id`), and audit verified TOFU host fingerprints.

<img src="docs/screenshots/keys-vault.png" alt="SSH Keys, Identities and Trust Store" width="100%" />

---

## Complete Feature Set

### SSH & Terminal (`russh` + `xterm.js` + `portable-pty`)
- **Authentication:** Password, Private Key (`Ed25519`, `ECDSA`, `RSA`), OS SSH Agent, and Keyboard-Interactive
- **ProxyJump / Bastion Chaining:** Reach private VPC servers seamlessly through jump hosts
- **TOFU Host Key Verification:** Interactive SHA-256 fingerprint verification with MitM mismatch alerts
- **Live Server Telemetry:** Non-intrusive live bar showing Hostname, OS, CPU %, RAM usage, Disk `/`, Load Average, and Uptime
- **Multi-Tab Command Broadcast:** Mirror keystrokes simultaneously across selected SSH sessions
- **6 Built-in Terminal Themes:** Tokyo Night, Catppuccin Mocha, Dracula, Nord, One Dark Pro, Cyber Obsidian
- **Power Utilities:** In-terminal search, font zoom, copy-on-select, right-click paste, `.log` session export, and instant Local Shell tabs (`⌘T`)

### Pure-Rust Remote Desktop (`IronRDP` + `MS-RDPEGFX`)
- **Embedded Native Tabs:** Connect to Windows workstations and servers directly inside NexShell
- **MS-RDPEGFX Pipeline:** ClearCodec, RemoteFX Progressive, ZGFX compression, and hardware `SurfaceToSurface` scroll motion vectors
- **60/120 FPS Frame Generator:** Toggle **`FG: Off / Smooth / Ultra`** with adjustable scroll sensitivity (`0.75×` – `2.25×`) and 60Hz input coalescing to eliminate trackpad/scroll lag
- **Enterprise Ready:** CredSSP / NLA, TLS, dynamic resolution resize (`MS-RDPEDISP`), `Ctrl+Alt+Del` / `Win` / `Alt+Tab` shortcuts, clipboard typing, PNG screenshots, Fit/1:1 scaling, Fullscreen, plus optional one-click native OS RDP handoff

### SFTP, Tunnels & Productivity
- **Dual-Pane SFTP (`russh-sftp`):** Side-by-side Local ↔ Remote explorer, streaming upload/download progress, inline remote text editor, `mkdir`, `rename`, `chmod`, hidden files toggle
- **Port Forwarding:** Persistent `-L` Local, `-R` Remote, and `-D` Dynamic SOCKS5 proxy rules with live TX/RX byte counters
- **Command Snippets:** Save reusable DevOps commands and run them in one click on any active terminal
- **`~/.ssh/config` Importer:** Bring all your existing SSH hosts into NexShell in seconds
- **Encrypted Vault & Backups:** Local `AES-256-GCM` + `Argon2id` storage with optional Master Password lock and portable `.nexvault` encrypted export/import

---

## Download & Install

Grab the latest ready-to-run installer from the **[Releases page](https://github.com/Aminsadr854/nexshell/releases/latest)**:

| Platform | Installer | Architecture |
| :--- | :--- | :--- |
| **macOS** | `NexShell_*_aarch64.dmg` | Apple Silicon (M1 / M2 / M3 / M4) |
| **macOS** | `NexShell_*_x64.dmg` | Intel (x86_64) |
| **Windows** | `NexShell_*_x64-setup.exe` | Windows 10 / 11 (64-bit) |
| **Verification** | `SHA256SUMS.txt` | SHA-256 checksums for all installers |

> **macOS First-Launch Note:** NexShell is an independent open-source release without a paid Apple Developer notarization certificate. If macOS displays an *"unidentified developer"* prompt after dragging NexShell to Applications, open **System Settings → Privacy & Security** and click **Open Anyway**.

---

## Keyboard Shortcuts

| Shortcut (macOS / Windows) | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Open Quick Connect Command Palette |
| `⌘T` / `Ctrl+T` | Open a new Local Shell tab |
| `⌘1` – `⌘6` / `Ctrl+1` – `Ctrl+6` | Switch instantly between Hosts, Sessions, Tunnels, Snippets, Keys & Settings |
| `Double-click` on host card | Connect immediately |

---

## Build from Source

### Prerequisites
- **Node.js** 20+
- **Rust** 1.82+ (`rustup`)
- Platform Tauri v2 prerequisites (Xcode Command Line Tools on macOS; Visual Studio Build Tools + WebView2 on Windows)

### Run in Development
```bash
git clone https://github.com/Aminsadr854/nexshell.git
cd nexshell
npm install
npm run tauri:dev
```

### Build Production Bundles
```bash
npm run build
npm run tauri:build
```

### Run Backend Tests
```bash
cd src-tauri
cargo test
```

---

## Tech Stack

- **Backend & Protocols:** Rust, Tauri v2, `russh`, `russh-sftp`, `IronRDP` (`ironrdp-egfx`, `ironrdp-displaycontrol`), `portable-pty`, `argon2`, `aes-gcm`
- **Frontend & UI:** React 19, TypeScript, Tailwind CSS v4, WebGL2 Liquid Glass UI, `@xterm/xterm` v6

<div align="center">
  <sub>Built with Rust &amp; Tauri v2 — Star ⭐ this repository if you find NexShell useful!</sub>
</div>
