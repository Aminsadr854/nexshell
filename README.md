# NexShell

Modern, fast, cross-platform **SSH, SFTP & RDP desktop client** for **macOS** and **Windows**, powered by a **100% Rust protocol core** (`russh`, `russh-sftp`, `IronRDP`, `portable-pty`) and a sleek **Tauri v2 + React + xterm.js** interface.

## Features

- **Pure-Rust SSH Engine (`russh`)**:
  - Password, Keyboard-Interactive, Private Key (Ed25519 / ECDSA / RSA), and OS SSH Agent authentication
  - Multi-hop **ProxyJump / Bastion** host chaining
  - Interactive host-key verification (**TOFU** + mismatch warnings) stored in your encrypted vault
  - Multi-tab sessions, WebGL-accelerated `xterm.js` terminal, search (`Cmd/Ctrl+F`), copy-on-select, right-click paste, themes (Tokyo Night, Catppuccin Mocha, Dracula, Nord, One Dark Pro, Cyber Obsidian), font zoom, session log export
  - **Command Broadcast** across multiple SSH tabs simultaneously
  - Live remote **server telemetry bar** (CPU, RAM, Disk `/`, Load, Uptime)
- **Built-in Dual-Pane SFTP (`russh-sftp`)**:
  - Local ↔ Remote side-by-side browsing
  - Upload/download with live progress bar
  - Inline remote text file editor, mkdir, rename, delete, `chmod`
- **SSH Port Forwarding & SOCKS5 Tunnels**:
  - Local (`-L`), Remote (`-R`), and Dynamic SOCKS5 (`-D`) tunnels with live TX/RX byte and connection counters
- **Pure-Rust Embedded RDP (`IronRDP` + `rustls`)**:
  - Connects directly inside NexShell tabs (zero FreeRDP/CMake/OpenSSL dependencies)
  - TLS + CredSSP/NLA authentication
  - Dynamic display resize (`MS-RDPEDISP`), Ctrl+Alt+Del / Win / Alt+Tab shortcuts, clipboard text typing, PNG screenshots, Fit/1:1 scaling, Fullscreen
  - Optional one-click fallback to native OS client (`mstsc.exe` / macOS Windows App)
- **Local System Shell (`portable-pty`)**:
  - Instant native macOS zsh/bash or Windows PowerShell tabs (`Cmd/Ctrl+T`)
- **Encrypted Vault & Key Manager**:
  - `AES-256-GCM` + `Argon2id` encryption with seamless OS Keychain unlock or optional master password
  - Generate & import SSH keys, one-click `ssh-copy-id` deploy, reusable Identities, `~/.ssh/config` importer
  - Encrypted `.nexvault` backup export/import
- **Command Palette (`Cmd/Ctrl+K`) & Snippets**:
  - Instant fuzzy search across hosts/snippets and direct Quick Connect (`ssh user@host:port`, `rdp user@host`)
- **Serverless GitHub Releases Auto-Updater**:
  - **Zero backend server required** — checks GitHub Releases API directly when online
  - Supports **both** private repos (optional read-only Fine-Grained PAT in **Settings → Updates**) and a separate public releases repo
  - Shows an in-app update banner with release notes, SHA-256 checksum verification, download progress bar, and automatic installer launch / macOS `.app.tar.gz` in-place replacement

## Development

```bash
npm install
npm run tauri:dev
```

## Building & Publishing Releases

```bash
npm run build
npm run tauri:build
```

Push a version tag (e.g., `git tag v1.0.1 && git push --tags`) to trigger `.github/workflows/release.yml`, which automatically compiles **macOS Apple Silicon (`arm64`)**, **macOS Intel (`x64`)**, and **Windows (`x64`)** bundles, packages `.app.tar.gz` for atomic macOS updates, generates SHA-256 checksums, and publishes them to GitHub Releases.

## Auto-Updater Configuration (Private Repo)

Because `nexshell` is a private repository:
1. Go to **GitHub → Settings → Developer Settings → Fine-grained tokens** and create a **read-only** token with `Contents: Read` scoped strictly to `nexshell`.
2. Paste it inside the app under **Settings → Serverless Auto-Updates → Optional GitHub Token** (it is stored encrypted in your local vault).
3. Alternatively, point **GitHub Owner / Repo** to a separate public releases-only repo to update without any token.
