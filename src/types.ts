export type Protocol = "ssh" | "rdp";
export type AuthMethod = "password" | "private_key" | "agent" | "keyboard_interactive";
export type TunnelKind = "local" | "remote" | "dynamic";

export interface RdpOptions {
  width: number;
  height: number;
  dynamicResize: boolean;
  enableNla: boolean;
  ignoreCertificate: boolean;
  domain?: string | null;
  clipboard: boolean;
  colorDepth: number;
}

export interface SshOptions {
  jumpHostId?: string | null;
  forwardAgent: boolean;
  keepaliveSecs: number;
  startupCommand?: string | null;
  termType: string;
  compression: boolean;
  environment: Record<string, string>;
}

export interface HostEntry {
  id: string;
  name: string;
  protocol: Protocol;
  hostname: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  password?: string | null;
  keyId?: string | null;
  keyPath?: string | null;
  keyPassphrase?: string | null;
  identityId?: string | null;
  group: string;
  tags: string[];
  color?: string | null;
  notes: string;
  favorite: boolean;
  sshOptions: SshOptions;
  rdpOptions: RdpOptions;
  createdAt: string;
  updatedAt: string;
  lastConnectedAt?: string | null;
}

export interface IdentityEntry {
  id: string;
  name: string;
  username: string;
  authMethod: AuthMethod;
  password?: string | null;
  keyId?: string | null;
  domain?: string | null;
  createdAt: string;
}

export interface SshKeyEntry {
  id: string;
  name: string;
  algorithm: string;
  fingerprint: string;
  publicKey: string;
  privateKeyPem: string;
  passphrase?: string | null;
  sourcePath?: string | null;
  createdAt: string;
}

export interface SnippetEntry {
  id: string;
  name: string;
  command: string;
  description: string;
  category: string;
  tags: string[];
  autoEnter: boolean;
  createdAt: string;
}

export interface PortForwardRule {
  id: string;
  name: string;
  hostId: string;
  kind: TunnelKind;
  bindAddress: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  autoStart: boolean;
  createdAt: string;
}

export interface KnownHostEntry {
  id: string;
  hostPort: string;
  algorithm: string;
  fingerprint: string;
  publicKeyBase64: string;
  addedAt: string;
  lastSeenAt: string;
}

export interface UpdaterSettings {
  autoCheck: boolean;
  githubOwner: string;
  githubRepo: string;
  githubToken?: string | null;
  includePrereleases: boolean;
  skippedVersion?: string | null;
  checkIntervalHours: number;
}

export interface TerminalSettings {
  theme: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  scrollback: number;
  cursorStyle: "bar" | "block" | "underline" | string;
  cursorBlink: boolean;
  copyOnSelect: boolean;
  rightClickPaste: boolean;
  bellSound: boolean;
}

export interface AppSettings {
  uiTheme: string;
  showServerTelemetry: boolean;
  verifyHostKeys: boolean;
  autoLockMinutes: number;
  terminal: TerminalSettings;
  updater: UpdaterSettings;
}

export interface VaultData {
  version: number;
  hosts: HostEntry[];
  identities: IdentityEntry[];
  sshKeys: SshKeyEntry[];
  snippets: SnippetEntry[];
  portForwards: PortForwardRule[];
  knownHosts: KnownHostEntry[];
  settings: AppSettings;
}

export interface VaultStatus {
  initialized: boolean;
  locked: boolean;
  hasMasterPassword: boolean;
  vaultPath: string;
}

export interface SftpFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  permissions: number;
  permissionsText: string;
  modified?: number | null;
  owner?: string | null;
}

export interface TransferProgressEvent {
  transferId: string;
  direction: "upload" | "download";
  fileName: string;
  bytesTransferred: number;
  totalBytes: number;
  done: boolean;
  error?: string | null;
}

export interface ServerTelemetry {
  sessionId: string;
  hostname: string;
  osName: string;
  uptime: string;
  loadAvg: string;
  cpuPercent: number;
  memUsedMb: number;
  memTotalMb: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskPercent: number;
  sampledAt: string;
}

export interface ActiveTunnelInfo {
  id: string;
  ruleId: string;
  name: string;
  hostId: string;
  kind: TunnelKind;
  bindAddress: string;
  bindPort: number;
  targetHost: string;
  targetPort: number;
  activeConnections: number;
  bytesTx: number;
  bytesRx: number;
  startedAt: string;
}

export interface HostKeyPrompt {
  requestId: string;
  hostPort: string;
  algorithm: string;
  fingerprint: string;
  publicKeyBase64: string;
  status: "unknown" | "mismatch";
  previousFingerprint?: string | null;
}

export interface UpdateInfo {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt?: string | null;
  htmlUrl: string;
  assetName?: string | null;
  assetUrl?: string | null;
  assetApiUrl?: string | null;
  assetSize?: number | null;
  checksumUrl?: string | null;
  isPrerelease: boolean;
  platform: string;
  requiresAuthHint: boolean;
  error?: string | null;
}

export interface UpdateProgressEvent {
  stage: "downloading" | "verifying" | "installing" | "ready" | "error";
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

export interface ImportedSshHost {
  alias: string;
  hostname: string;
  port: number;
  username: string;
  identityFile?: string | null;
  proxyJump?: string | null;
  forwardAgent: boolean;
}

export type NavSection =
  | "hosts"
  | "workspace"
  | "tunnels"
  | "snippets"
  | "keys"
  | "settings";

export type WorkspaceTabKind = "ssh" | "local" | "rdp" | "sftp";

export interface WorkspaceTab {
  id: string;
  kind: WorkspaceTabKind;
  title: string;
  subtitle?: string;
  host?: HostEntry;
  sessionId?: string;
  status: "connecting" | "connected" | "disconnected" | "error";
  errorMessage?: string;
  color?: string | null;
  broadcast?: boolean;
}

export interface ToastMessage {
  id: string;
  type: "info" | "success" | "error" | "warning";
  title: string;
  detail?: string;
}
