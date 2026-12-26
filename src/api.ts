import { Channel, invoke } from "@tauri-apps/api/core";
import type { ITheme } from "@xterm/xterm";
import type {
  ActiveTunnelInfo,
  AppSettings,
  HostEntry,
  IdentityEntry,
  ImportedSshHost,
  PortForwardRule,
  ServerTelemetry,
  SftpFileEntry,
  SnippetEntry,
  SshKeyEntry,
  UpdateInfo,
  VaultData,
  VaultStatus,
} from "./types";

export const api = {
  // Vault
  vaultStatus: () => invoke<VaultStatus>("vault_status"),
  vaultUnlock: (masterPassword: string) =>
    invoke<VaultData>("vault_unlock", { masterPassword }),
  vaultLock: () => invoke<void>("vault_lock"),
  vaultSetMasterPassword: (newPassword: string | null) =>
    invoke<VaultStatus>("vault_set_master_password", { newPassword }),
  vaultGetData: () => invoke<VaultData>("vault_get_data"),
  vaultExport: (exportPassword: string, targetPath: string) =>
    invoke<string>("vault_export", { exportPassword, targetPath }),
  vaultImport: (sourcePath: string, importPassword: string) =>
    invoke<VaultData>("vault_import", { sourcePath, importPassword }),

  // Entities
  saveHost: (host: HostEntry) => invoke<VaultData>("save_host", { host }),
  deleteHost: (hostId: string) => invoke<VaultData>("delete_host", { hostId }),
  saveIdentity: (identity: IdentityEntry) =>
    invoke<VaultData>("save_identity", { identity }),
  deleteIdentity: (identityId: string) =>
    invoke<VaultData>("delete_identity", { identityId }),
  generateSshKey: (name: string, algorithm: string, passphrase?: string | null) =>
    invoke<[SshKeyEntry, VaultData]>("generate_ssh_key", {
      name,
      algorithm,
      passphrase: passphrase || null,
    }),
  importSshKey: (opts: {
    name?: string | null;
    path?: string | null;
    pem?: string | null;
    passphrase?: string | null;
  }) => invoke<[SshKeyEntry, VaultData]>("import_ssh_key", opts),
  discoverLocalSshKeys: () => invoke<string[]>("discover_local_ssh_keys"),
  deleteSshKey: (keyId: string) => invoke<VaultData>("delete_ssh_key", { keyId }),
  saveSnippet: (snippet: SnippetEntry) =>
    invoke<VaultData>("save_snippet", { snippet }),
  deleteSnippet: (snippetId: string) =>
    invoke<VaultData>("delete_snippet", { snippetId }),
  savePortForward: (rule: PortForwardRule) =>
    invoke<VaultData>("save_port_forward", { rule }),
  deletePortForward: (ruleId: string) =>
    invoke<VaultData>("delete_port_forward", { ruleId }),
  deleteKnownHost: (knownHostId: string) =>
    invoke<VaultData>("delete_known_host", { knownHostId }),
  saveSettings: (settings: AppSettings) =>
    invoke<VaultData>("save_settings", { settings }),
  parseSshConfig: () => invoke<ImportedSshHost[]>("parse_ssh_config"),
  importSshConfigHosts: (hosts: ImportedSshHost[]) =>
    invoke<VaultData>("import_ssh_config_hosts", { hosts }),

  // SSH
  sshConnect: (host: HostEntry, cols: number, rows: number) =>
    invoke<string>("ssh_connect", { host, cols, rows }),
  sshSend: (sessionId: string, dataB64: string) =>
    invoke<void>("ssh_send", { sessionId, dataB64 }),
  sshResize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>("ssh_resize", { sessionId, cols, rows }),
  sshDisconnect: (sessionId: string) =>
    invoke<void>("ssh_disconnect", { sessionId }),
  sshRespondHostKey: (requestId: string, accept: boolean) =>
    invoke<void>("ssh_respond_host_key", { requestId, accept }),
  sshTelemetry: (sessionId: string) =>
    invoke<ServerTelemetry>("ssh_telemetry", { sessionId }),
  sshDeployKey: (host: HostEntry, publicKey: string) =>
    invoke<string>("ssh_deploy_key", { host, publicKey }),

  // Tunnels
  tunnelStart: (rule: PortForwardRule, host: HostEntry) =>
    invoke<ActiveTunnelInfo>("tunnel_start", { rule, host }),
  tunnelStop: (tunnelId: string) => invoke<void>("tunnel_stop", { tunnelId }),
  tunnelListActive: () => invoke<ActiveTunnelInfo[]>("tunnel_list_active"),

  // SFTP
  sftpOpen: (host: HostEntry, existingSshSessionId?: string | null) =>
    invoke<[string, string]>("sftp_open", {
      host,
      existingSshSessionId: existingSshSessionId || null,
    }),
  sftpClose: (sftpId: string) => invoke<void>("sftp_close", { sftpId }),
  sftpListRemote: (sftpId: string, path: string) =>
    invoke<[string, SftpFileEntry[]]>("sftp_list_remote", { sftpId, path }),
  sftpListLocal: (path?: string | null) =>
    invoke<[string, SftpFileEntry[]]>("sftp_list_local", { path: path || null }),
  sftpMkdir: (sftpId: string, path: string) =>
    invoke<void>("sftp_mkdir", { sftpId, path }),
  sftpRename: (sftpId: string, oldPath: string, newPath: string) =>
    invoke<void>("sftp_rename", { sftpId, oldPath, newPath }),
  sftpRemove: (sftpId: string, path: string, isDir: boolean) =>
    invoke<void>("sftp_remove", { sftpId, path, isDir }),
  sftpChmod: (sftpId: string, path: string, mode: number) =>
    invoke<void>("sftp_chmod", { sftpId, path, mode }),
  sftpReadText: (sftpId: string, path: string) =>
    invoke<string>("sftp_read_text", { sftpId, path }),
  sftpWriteText: (sftpId: string, path: string, content: string) =>
    invoke<void>("sftp_write_text", { sftpId, path, content }),
  sftpUpload: (sftpId: string, localPath: string, remotePath: string) =>
    invoke<void>("sftp_upload", { sftpId, localPath, remotePath }),
  sftpDownload: (sftpId: string, remotePath: string, localPath: string) =>
    invoke<void>("sftp_download", { sftpId, remotePath, localPath }),

  // Pure-Rust IronRDP
  rdpConnect: (
    host: HostEntry,
    width: number | null,
    height: number | null,
    onFrame: Channel<ArrayBuffer>
  ) => invoke<string>("rdp_connect", { host, width, height, onFrame }),
  rdpInput: (sessionId: string, payload: Record<string, unknown>) =>
    invoke<void>("rdp_input", { sessionId, payload }),
  rdpInputBatch: (sessionId: string, payloads: Array<Record<string, unknown>>) =>
    invoke<void>("rdp_input_batch", { sessionId, payloads }),
  rdpResize: (sessionId: string, width: number, height: number) =>
    invoke<void>("rdp_resize", { sessionId, width, height }),
  rdpScreenshot: (sessionId: string, savePath: string) =>
    invoke<string>("rdp_screenshot", { sessionId, savePath }),
  rdpDisconnect: (sessionId: string) =>
    invoke<void>("rdp_disconnect", { sessionId }),
  rdpLaunchNative: (host: HostEntry) =>
    invoke<string>("rdp_launch_native", { host }),

  // Local PTY
  localPtySpawn: (
    cols: number,
    rows: number,
    cwd?: string | null,
    shell?: string | null
  ) =>
    invoke<string>("local_pty_spawn", {
      cols,
      rows,
      cwd: cwd || null,
      shell: shell || null,
    }),
  localPtyWrite: (sessionId: string, dataB64: string) =>
    invoke<void>("local_pty_write", { sessionId, dataB64 }),
  localPtyResize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>("local_pty_resize", { sessionId, cols, rows }),
  localPtyClose: (sessionId: string) =>
    invoke<void>("local_pty_close", { sessionId }),

  // Updater & Utils
  appVersion: () => invoke<string>("app_version"),
  updaterCheck: () => invoke<UpdateInfo>("updater_check"),
  updaterInstall: (info: UpdateInfo) => invoke<string>("updater_install", { info }),
  saveSessionLog: (path: string, content: string) =>
    invoke<string>("save_session_log", { path, content }),
};

export function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function createEmptyHost(protocol: "ssh" | "rdp" = "ssh"): HostEntry {
  const now = new Date().toISOString();
  return {
    id: "",
    name: "",
    protocol,
    hostname: "",
    port: protocol === "rdp" ? 3389 : 22,
    username: protocol === "rdp" ? "Administrator" : "root",
    authMethod: "password",
    password: "",
    keyId: null,
    keyPath: null,
    keyPassphrase: null,
    identityId: null,
    group: "General",
    tags: [],
    color: protocol === "rdp" ? "#a855f7" : "#38bdf8",
    notes: "",
    favorite: false,
    sshOptions: {
      jumpHostId: null,
      forwardAgent: false,
      keepaliveSecs: 30,
      startupCommand: "",
      termType: "xterm-256color",
      compression: false,
      environment: {},
    },
    rdpOptions: {
      width: 1280,
      height: 800,
      dynamicResize: true,
      enableNla: true,
      ignoreCertificate: true,
      domain: "",
      clipboard: true,
      colorDepth: 32,
    },
    createdAt: now,
    updatedAt: now,
    lastConnectedAt: null,
  };
}

export const TERMINAL_THEMES: Record<string, { label: string; theme: ITheme }> = {
  "tokyo-night": {
    label: "Tokyo Night",
    theme: {
      background: "#0d111a",
      foreground: "#c0caf5",
      cursor: "#7aa2f7",
      cursorAccent: "#0d111a",
      selectionBackground: "#33467c",
      black: "#15161e",
      red: "#f7768e",
      green: "#9ece6a",
      yellow: "#e0af68",
      blue: "#7aa2f7",
      magenta: "#bb9af7",
      cyan: "#7dcfff",
      white: "#a9b1d6",
      brightBlack: "#414868",
      brightRed: "#f7768e",
      brightGreen: "#9ece6a",
      brightYellow: "#e0af68",
      brightBlue: "#7aa2f7",
      brightMagenta: "#bb9af7",
      brightCyan: "#7dcfff",
      brightWhite: "#c0caf5",
    },
  },
  "catppuccin-mocha": {
    label: "Catppuccin Mocha",
    theme: {
      background: "#11111b",
      foreground: "#cdd6f4",
      cursor: "#f5e0dc",
      cursorAccent: "#11111b",
      selectionBackground: "#45475a",
      black: "#45475a",
      red: "#f38ba8",
      green: "#a6e3a1",
      yellow: "#f9e2af",
      blue: "#89b4fa",
      magenta: "#f5c2e7",
      cyan: "#94e2d5",
      white: "#bac2de",
      brightBlack: "#585b70",
      brightRed: "#f38ba8",
      brightGreen: "#a6e3a1",
      brightYellow: "#f9e2af",
      brightBlue: "#89b4fa",
      brightMagenta: "#f5c2e7",
      brightCyan: "#94e2d5",
      brightWhite: "#a6adc8",
    },
  },
  dracula: {
    label: "Dracula",
    theme: {
      background: "#13141f",
      foreground: "#f8f8f2",
      cursor: "#ff79c6",
      cursorAccent: "#13141f",
      selectionBackground: "#44475a",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    },
  },
  nord: {
    label: "Nord",
    theme: {
      background: "#1e2430",
      foreground: "#d8dee9",
      cursor: "#88c0d0",
      cursorAccent: "#1e2430",
      selectionBackground: "#434c5e",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#bf616a",
      brightGreen: "#a3be8c",
      brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1",
      brightMagenta: "#b48ead",
      brightCyan: "#8fbcbb",
      brightWhite: "#eceff4",
    },
  },
  "one-dark": {
    label: "One Dark Pro",
    theme: {
      background: "#14171f",
      foreground: "#abb2bf",
      cursor: "#528bff",
      cursorAccent: "#14171f",
      selectionBackground: "#3e4451",
      black: "#282c34",
      red: "#e06c75",
      green: "#98c379",
      yellow: "#e5c07b",
      blue: "#61afef",
      magenta: "#c678dd",
      cyan: "#56b6c2",
      white: "#abb2bf",
      brightBlack: "#5c6370",
      brightRed: "#e06c75",
      brightGreen: "#98c379",
      brightYellow: "#e5c07b",
      brightBlue: "#61afef",
      brightMagenta: "#c678dd",
      brightCyan: "#56b6c2",
      brightWhite: "#ffffff",
    },
  },
  "emerald-matrix": {
    label: "Cyber Obsidian",
    theme: {
      background: "#070b0f",
      foreground: "#d1fae5",
      cursor: "#10b981",
      cursorAccent: "#070b0f",
      selectionBackground: "#064e3b",
      black: "#0f172a",
      red: "#fb7185",
      green: "#34d399",
      yellow: "#fbbf24",
      blue: "#38bdf8",
      magenta: "#c084fc",
      cyan: "#2dd4bf",
      white: "#e2e8f0",
      brightBlack: "#475569",
      brightRed: "#fda4af",
      brightGreen: "#6ee7b7",
      brightYellow: "#fde68a",
      brightBlue: "#7dd3fc",
      brightMagenta: "#d8b4fe",
      brightCyan: "#5eead4",
      brightWhite: "#f8fafc",
    },
  },
};

export const DOM_CODE_TO_RDP_SCANCODE: Record<string, number> = {
  Escape: 0x0001,
  Digit1: 0x0002,
  Digit2: 0x0003,
  Digit3: 0x0004,
  Digit4: 0x0005,
  Digit5: 0x0006,
  Digit6: 0x0007,
  Digit7: 0x0008,
  Digit8: 0x0009,
  Digit9: 0x000a,
  Digit0: 0x000b,
  Minus: 0x000c,
  Equal: 0x000d,
  Backspace: 0x000e,
  Tab: 0x000f,
  KeyQ: 0x0010,
  KeyW: 0x0011,
  KeyE: 0x0012,
  KeyR: 0x0013,
  KeyT: 0x0014,
  KeyY: 0x0015,
  KeyU: 0x0016,
  KeyI: 0x0017,
  KeyO: 0x0018,
  KeyP: 0x0019,
  BracketLeft: 0x001a,
  BracketRight: 0x001b,
  Enter: 0x001c,
  ControlLeft: 0x001d,
  KeyA: 0x001e,
  KeyS: 0x001f,
  KeyD: 0x0020,
  KeyF: 0x0021,
  KeyG: 0x0022,
  KeyH: 0x0023,
  KeyJ: 0x0024,
  KeyK: 0x0025,
  KeyL: 0x0026,
  Semicolon: 0x0027,
  Quote: 0x0028,
  Backquote: 0x0029,
  ShiftLeft: 0x002a,
  Backslash: 0x002b,
  KeyZ: 0x002c,
  KeyX: 0x002d,
  KeyC: 0x002e,
  KeyV: 0x002f,
  KeyB: 0x0030,
  KeyN: 0x0031,
  KeyM: 0x0032,
  Comma: 0x0033,
  Period: 0x0034,
  Slash: 0x0035,
  ShiftRight: 0x0036,
  NumpadMultiply: 0x0037,
  AltLeft: 0x0038,
  Space: 0x0039,
  CapsLock: 0x003a,
  F1: 0x003b,
  F2: 0x003c,
  F3: 0x003d,
  F4: 0x003e,
  F5: 0x003f,
  F6: 0x0040,
  F7: 0x0041,
  F8: 0x0042,
  F9: 0x0043,
  F10: 0x0044,
  NumLock: 0x0045,
  ScrollLock: 0x0046,
  Numpad7: 0x0047,
  Numpad8: 0x0048,
  Numpad9: 0x0049,
  NumpadSubtract: 0x004a,
  Numpad4: 0x004b,
  Numpad5: 0x004c,
  Numpad6: 0x004d,
  NumpadAdd: 0x004e,
  Numpad1: 0x004f,
  Numpad2: 0x0050,
  Numpad3: 0x0051,
  Numpad0: 0x0052,
  NumpadDecimal: 0x0053,
  IntlBackslash: 0x0056,
  F11: 0x0057,
  F12: 0x0058,
  NumpadEnter: 0xe01c,
  ControlRight: 0xe01d,
  NumpadDivide: 0xe035,
  PrintScreen: 0xe037,
  AltRight: 0xe038,
  Home: 0xe047,
  ArrowUp: 0xe048,
  PageUp: 0xe049,
  ArrowLeft: 0xe04b,
  ArrowRight: 0xe04d,
  End: 0xe04f,
  ArrowDown: 0xe050,
  PageDown: 0xe051,
  Insert: 0xe052,
  Delete: 0xe053,
  MetaLeft: 0xe05b,
  MetaRight: 0xe05c,
  ContextMenu: 0xe05d,
};
