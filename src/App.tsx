import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Code2,
  FolderOpen,
  KeyRound,
  Layers,
  Lock,
  Monitor,
  Network,
  Plus,
  Search,
  Server,
  Settings,
  Terminal,
  X,
} from "lucide-react";
import { api, createEmptyHost, encodeUtf8ToBase64 } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { HostKeyModal } from "./components/HostKeyModal";
import { HostModal } from "./components/HostModal";
import { HostsView } from "./components/HostsView";
import { KeysView } from "./components/KeysView";
import { RdpTab } from "./components/RdpTab";
import { SettingsView } from "./components/SettingsView";
import { SftpTab } from "./components/SftpTab";
import { SnippetsView } from "./components/SnippetsView";
import { TerminalTab } from "./components/TerminalTab";
import { TunnelsView } from "./components/TunnelsView";
import { UpdateBanner } from "./components/UpdateBanner";
import { VaultLockScreen } from "./components/VaultLockScreen";
import type {
  AppSettings,
  HostEntry,
  HostKeyPrompt,
  IdentityEntry,
  NavSection,
  PortForwardRule,
  Protocol,
  SnippetEntry,
  ToastMessage,
  UpdateInfo,
  UpdateProgressEvent,
  VaultData,
  VaultStatus,
  WorkspaceTab,
} from "./types";

export default function App() {
  const [vaultStatus, setVaultStatus] = useState<VaultStatus | null>(null);
  const [vault, setVault] = useState<VaultData | null>(null);
  const [appVersion, setAppVersion] = useState("1.0.0");

  const [nav, setNav] = useState<NavSection>("hosts");
  const [tabs, setTabs] = useState<WorkspaceTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [sftpLinkMap, setSftpLinkMap] = useState<Record<string, string>>({});

  // Modals & Overlays
  const [editingHost, setEditingHost] = useState<HostEntry | null>(null);
  const [showPalette, setShowPalette] = useState(false);
  const [hostKeyPrompt, setHostKeyPrompt] = useState<HostKeyPrompt | null>(null);

  // Serverless GitHub Releases Auto-Updater state
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [settingsUpdateResult, setSettingsUpdateResult] = useState<UpdateInfo | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: ToastMessage["type"], title: string, detail?: string) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-3), { id, type, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  // Bootstrap vault + version + Tauri global events
  useEffect(() => {
    const init = async () => {
      try {
        const [status, ver] = await Promise.all([api.vaultStatus(), api.appVersion()]);
        setVaultStatus(status);
        setAppVersion(ver);
        if (!status.locked) {
          const data = await api.vaultGetData();
          setVault(data);
        }
      } catch (e) {
        notify("error", "Initialization error", String(e));
      }
    };
    init();

    const unlisteners: Array<Promise<() => void>> = [
      listen<HostKeyPrompt>("ssh://host-key-prompt", (e) => {
        setHostKeyPrompt(e.payload);
      }),
      listen<UpdateInfo>("updater://available", (e) => {
        setUpdateInfo(e.payload);
        setShowUpdateBanner(true);
      }),
      listen<UpdateProgressEvent>("updater://progress", (e) => {
        setUpdateProgress(e.payload);
        if (e.payload.stage === "error") {
          setInstallingUpdate(false);
        }
      }),
    ];

    return () => {
      for (const p of unlisteners) {
        p.then((fn) => fn()).catch(() => {});
      }
    };
  }, [notify]);

  // Global Cmd/Ctrl+K command palette shortcut & Cmd/Ctrl+T local shell
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "t") {
        e.preventDefault();
        openLocalTerminal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshVault = async () => {
    const data = await api.vaultGetData();
    setVault(data);
  };

  // ==========================================================================
  // Session Tab Launchers
  // ==========================================================================

  const openHostConnection = (host: HostEntry) => {
    const tabId = crypto.randomUUID();
    const newTab: WorkspaceTab = {
      id: tabId,
      kind: host.protocol === "rdp" ? "rdp" : "ssh",
      title: host.name || host.hostname,
      subtitle: `${host.username}@${host.hostname}:${host.port}`,
      host,
      status: "connecting",
      color: host.color,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(tabId);
    setNav("workspace");
  };

  const openSftpTab = (host: HostEntry, existingSshSessionId?: string) => {
    const tabId = crypto.randomUUID();
    const newTab: WorkspaceTab = {
      id: tabId,
      kind: "sftp",
      title: `SFTP: ${host.name || host.hostname}`,
      subtitle: `${host.username}@${host.hostname}`,
      host,
      status: "connecting",
      color: "#38bdf8",
    };
    if (existingSshSessionId) {
      setSftpLinkMap((prev) => ({ ...prev, [tabId]: existingSshSessionId }));
    }
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(tabId);
    setNav("workspace");
  };

  const openLocalTerminal = () => {
    const tabId = crypto.randomUUID();
    const newTab: WorkspaceTab = {
      id: tabId,
      kind: "local",
      title: "Local Shell",
      subtitle: "System PTY",
      status: "connecting",
      color: "#34d399",
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(tabId);
    setNav("workspace");
  };

  const closeTab = (tabId: string) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tabId);
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        const replacement = next[Math.min(idx, next.length - 1)]?.id || null;
        setActiveTabId(replacement);
        if (!replacement) setNav("hosts");
      }
      return next;
    });
  };

  const handleSessionBound = useCallback(
    (
      tabId: string,
      sessionId: string | undefined,
      status: WorkspaceTab["status"],
      errorMessage?: string
    ) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId ? { ...t, sessionId, status, errorMessage } : t
        )
      );
    },
    []
  );

  const handleToggleBroadcast = useCallback((tabId: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, broadcast: !t.broadcast } : t))
    );
  }, []);

  const handleBroadcastInput = useCallback(
    (sourceTabId: string, data: string) => {
      const b64 = encodeUtf8ToBase64(data);
      for (const t of tabs) {
        if (
          t.id !== sourceTabId &&
          t.broadcast &&
          t.kind === "ssh" &&
          t.sessionId &&
          t.status === "connected"
        ) {
          api.sshSend(t.sessionId, b64).catch(() => {});
        }
      }
    },
    [tabs]
  );

  const handleRunSnippet = (snippet: SnippetEntry) => {
    const target =
      tabs.find((t) => t.id === activeTabId && (t.kind === "ssh" || t.kind === "local")) ||
      tabs.find((t) => (t.kind === "ssh" || t.kind === "local") && t.status === "connected");
    if (!target?.sessionId) {
      notify("warning", "Open an SSH or Local terminal first");
      return;
    }
    const payload = snippet.command + (snippet.autoEnter ? "\n" : "");
    const b64 = encodeUtf8ToBase64(payload);
    const call =
      target.kind === "ssh"
        ? api.sshSend(target.sessionId, b64)
        : api.localPtyWrite(target.sessionId, b64);
    call
      .then(() => {
        setActiveTabId(target.id);
        setNav("workspace");
        notify("success", "Snippet executed", snippet.name);
      })
      .catch((e) => notify("error", "Snippet failed", String(e)));
  };

  const handleQuickConnect = (spec: string) => {
    let protocol: Protocol = "ssh";
    let rest = spec.trim();
    if (rest.toLowerCase().startsWith("rdp ")) {
      protocol = "rdp";
      rest = rest.slice(4).trim();
    } else if (rest.toLowerCase().startsWith("ssh ")) {
      protocol = "ssh";
      rest = rest.slice(4).trim();
    }

    let username = protocol === "rdp" ? "Administrator" : "root";
    let hostPart = rest;
    if (rest.includes("@")) {
      const [u, h] = rest.split("@");
      username = u;
      hostPart = h;
    }

    let hostname = hostPart;
    let port = protocol === "rdp" ? 3389 : 22;
    if (hostPart.includes(":")) {
      const [h, p] = hostPart.split(":");
      hostname = h;
      port = parseInt(p, 10) || port;
    }

    const tempHost = createEmptyHost(protocol);
    tempHost.name = `${username}@${hostname}`;
    tempHost.hostname = hostname;
    tempHost.port = port;
    tempHost.username = username;
    tempHost.authMethod = protocol === "ssh" ? "agent" : "password";
    openHostConnection(tempHost);
  };

  // ==========================================================================
  // CRUD & Updater Handlers
  // ==========================================================================

  const handleSaveHost = async (host: HostEntry) => {
    try {
      const updated = await api.saveHost(host);
      setVault(updated);
      setEditingHost(null);
      notify("success", "Host saved", host.name);
    } catch (e) {
      notify("error", "Failed to save host", String(e));
    }
  };

  const handleDeleteHost = async (hostId: string) => {
    try {
      setVault(await api.deleteHost(hostId));
      notify("info", "Host deleted");
    } catch (e) {
      notify("error", "Delete failed", String(e));
    }
  };

  const handleDuplicateHost = async (host: HostEntry) => {
    const copy: HostEntry = {
      ...structuredClone(host),
      id: "",
      name: `${host.name} (Copy)`,
    };
    await handleSaveHost(copy);
  };

  const handleImportSshConfig = async () => {
    try {
      const parsed = await api.parseSshConfig();
      if (parsed.length === 0) {
        notify("info", "No hosts found in ~/.ssh/config");
        return;
      }
      const updated = await api.importSshConfigHosts(parsed);
      setVault(updated);
      notify("success", `Imported ${parsed.length} host(s) from ~/.ssh/config`);
    } catch (e) {
      notify("error", "SSH config import failed", String(e));
    }
  };

  const handleSaveSettings = async (settings: AppSettings) => {
    try {
      setVault(await api.saveSettings(settings));
      notify("success", "Settings saved");
    } catch (e) {
      notify("error", "Failed to save settings", String(e));
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await api.updaterCheck();
      setSettingsUpdateResult(res);
      if (res.updateAvailable) {
        setUpdateInfo(res);
        setShowUpdateBanner(true);
      }
    } catch (e) {
      notify("error", "Update check failed", String(e));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setInstallingUpdate(true);
    try {
      const msg = await api.updaterInstall(updateInfo);
      notify("success", "Update Ready", msg);
    } catch (e) {
      setInstallingUpdate(false);
      notify("error", "Update install failed", String(e));
    }
  };

  const handleSkipUpdate = async () => {
    if (!vault || !updateInfo) return;
    const nextSettings: AppSettings = {
      ...vault.settings,
      updater: {
        ...vault.settings.updater,
        skippedVersion: updateInfo.latestVersion,
      },
    };
    setVault(await api.saveSettings(nextSettings));
    setShowUpdateBanner(false);
  };

  // ==========================================================================
  // Lock Screen Gate
  // ==========================================================================

  if (!vaultStatus) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0b0e14] text-slate-400 text-xs">
        Initializing NexShell encrypted vault...
      </div>
    );
  }

  if (vaultStatus.locked || !vault) {
    return (
      <VaultLockScreen
        onUnlock={async (pw) => {
          const data = await api.vaultUnlock(pw);
          setVault(data);
          setVaultStatus({ ...vaultStatus, locked: false });
        }}
      />
    );
  }

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "hosts", label: "Hosts", icon: Server },
    {
      id: "workspace",
      label: "Sessions",
      icon: Layers,
      badge: tabs.length || undefined,
    },
    { id: "tunnels", label: "Tunnels", icon: Network },
    { id: "snippets", label: "Snippets", icon: Code2 },
    { id: "keys", label: "Keys", icon: KeyRound },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  const hasActiveTerminal = tabs.some(
    (t) => (t.kind === "ssh" || t.kind === "local") && t.status === "connected"
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0e14] text-slate-100 overflow-hidden">
      {/* macOS / Desktop Integrated Title Bar + Workspace Tabs */}
      <header className="h-10 bg-[#090c12] border-b border-slate-800/80 flex items-center select-none drag-region shrink-0">
        {/* Safe inset for macOS traffic lights */}
        <div className="w-20 shrink-0 hidden sm:block" />
        <div className="flex items-center gap-2 pr-3 shrink-0 no-drag">
          <div className="w-5 h-5 rounded-md bg-gradient-to-br from-sky-400 via-indigo-500 to-purple-500 flex items-center justify-center text-[10px] font-black text-white shadow">
            N
          </div>
          <span className="text-xs font-bold tracking-tight text-white">NexShell</span>
        </div>

        {/* Open Session Tabs Strip */}
        <div className="flex-1 flex items-center gap-1 overflow-x-auto h-full px-2 no-drag">
          {tabs.map((tab) => {
            const isActive = nav === "workspace" && activeTabId === tab.id;
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                  setNav("workspace");
                }}
                className={`group flex items-center gap-2 px-3 py-1 rounded-lg text-[11px] max-w-[190px] cursor-pointer transition border ${
                  isActive
                    ? "bg-[#151c2c] border-indigo-500/40 text-white"
                    : "bg-transparent border-transparent text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
                }`}
              >
                {tab.kind === "rdp" ? (
                  <Monitor className="w-3 h-3 text-purple-400 shrink-0" />
                ) : tab.kind === "sftp" ? (
                  <FolderOpen className="w-3 h-3 text-sky-400 shrink-0" />
                ) : (
                  <Terminal className="w-3 h-3 text-emerald-400 shrink-0" />
                )}
                <span className="truncate flex-1">{tab.title}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="opacity-50 group-hover:opacity-100 hover:text-rose-400 p-0.5 rounded"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
          <button
            onClick={openLocalTerminal}
            title="New Local Terminal (Cmd/Ctrl+T)"
            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-400 hover:bg-slate-800/60 transition shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Quick Controls */}
        <div className="flex items-center gap-2 px-3 no-drag shrink-0">
          <button
            onClick={() => setShowPalette(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#121722] hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-400 transition"
          >
            <Search className="w-3 h-3" />
            <span className="hidden md:inline">Quick Connect</span>
            <kbd className="text-[9px] font-mono px-1 rounded bg-slate-800 text-slate-500">
              ⌘K
            </kbd>
          </button>
          {vaultStatus.hasMasterPassword && (
            <button
              onClick={async () => {
                await api.vaultLock();
                setVault(null);
                setVaultStatus({ ...vaultStatus, locked: true });
              }}
              title="Lock Vault"
              className="p-1.5 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-slate-800 transition"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Serverless GitHub Releases Update Notification Banner */}
      {showUpdateBanner && updateInfo?.updateAvailable && (
        <UpdateBanner
          updateInfo={updateInfo}
          progress={updateProgress}
          installing={installingUpdate}
          onInstall={handleInstallUpdate}
          onSkip={handleSkipUpdate}
          onDismiss={() => setShowUpdateBanner(false)}
        />
      )}

      {/* Main Body: Compact Left Rail + Active Content */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <aside className="w-16 sm:w-[74px] bg-[#090c12] border-r border-slate-800/80 flex flex-col items-center py-3 gap-1.5 shrink-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setNav(item.id)}
                className={`relative w-12 h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 transition ${
                  active
                    ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/35"
                    : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-medium">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-indigo-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          <div className="flex-1" />
          <div className="text-[9px] font-mono text-slate-600">v{appVersion}</div>
        </aside>

        {/* Main Viewport — Keep Workspace Tabs mounted so SSH/RDP sessions stay alive! */}
        <main className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          {nav === "hosts" && (
            <HostsView
              hosts={vault.hosts}
              onNewHost={(protocol) => setEditingHost(createEmptyHost(protocol))}
              onEditHost={(h) => setEditingHost(structuredClone(h))}
              onDuplicateHost={handleDuplicateHost}
              onDeleteHost={handleDeleteHost}
              onToggleFavorite={async (h) => {
                setVault(await api.saveHost({ ...h, favorite: !h.favorite }));
              }}
              onConnect={openHostConnection}
              onOpenSftp={(h) => openSftpTab(h)}
              onImportSshConfig={handleImportSshConfig}
              onOpenLocalTerminal={openLocalTerminal}
            />
          )}

          {nav === "tunnels" && (
            <TunnelsView
              rules={vault.portForwards}
              hosts={vault.hosts}
              onSaveRule={async (rule: PortForwardRule) => {
                setVault(await api.savePortForward(rule));
                notify("success", "Tunnel saved", rule.name);
              }}
              onDeleteRule={async (id) => {
                setVault(await api.deletePortForward(id));
                notify("info", "Tunnel deleted");
              }}
              onNotify={notify}
            />
          )}

          {nav === "snippets" && (
            <SnippetsView
              snippets={vault.snippets}
              hasActiveTerminal={hasActiveTerminal}
              onSave={async (s) => {
                setVault(await api.saveSnippet(s));
                notify("success", "Snippet saved", s.name);
              }}
              onDelete={async (id) => {
                setVault(await api.deleteSnippet(id));
                notify("info", "Snippet deleted");
              }}
              onRun={handleRunSnippet}
              onNotify={notify}
            />
          )}

          {nav === "keys" && (
            <KeysView
              sshKeys={vault.sshKeys}
              identities={vault.identities}
              knownHosts={vault.knownHosts}
              hosts={vault.hosts}
              onVaultUpdated={refreshVault}
              onSaveIdentity={async (ident: IdentityEntry) => {
                setVault(await api.saveIdentity(ident));
                notify("success", "Identity saved", ident.name);
              }}
              onDeleteIdentity={async (id) => {
                setVault(await api.deleteIdentity(id));
                notify("info", "Identity deleted");
              }}
              onDeleteKey={async (id) => {
                setVault(await api.deleteSshKey(id));
                notify("info", "SSH key deleted");
              }}
              onDeleteKnownHost={async (id) => {
                setVault(await api.deleteKnownHost(id));
                notify("info", "Known host removed");
              }}
              onNotify={notify}
            />
          )}

          {nav === "settings" && (
            <SettingsView
              settings={vault.settings}
              vaultStatus={vaultStatus}
              appVersion={appVersion}
              checkingUpdate={checkingUpdate}
              updateResult={settingsUpdateResult}
              onSaveSettings={handleSaveSettings}
              onCheckUpdate={handleCheckUpdate}
              onVaultStatusChanged={setVaultStatus}
              onVaultImported={refreshVault}
              onLockNow={async () => {
                await api.vaultLock();
                setVault(null);
                setVaultStatus({ ...vaultStatus, locked: true });
              }}
              onNotify={notify}
            />
          )}

          {/* Persistent Workspace Session Layer */}
          <div
            className={`absolute inset-0 ${
              nav === "workspace" ? "block" : "hidden pointer-events-none"
            }`}
          >
            {tabs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-3">
                <Layers className="w-10 h-10 text-slate-600" />
                <p>No active sessions. Connect to a host or start a local shell.</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setNav("hosts")}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-semibold"
                  >
                    Browse Hosts
                  </button>
                  <button
                    onClick={openLocalTerminal}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 font-medium"
                  >
                    Local Shell
                  </button>
                </div>
              </div>
            ) : (
              tabs.map((tab) => {
                const isActive = nav === "workspace" && activeTabId === tab.id;
                return (
                  <div
                    key={tab.id}
                    className={`h-full w-full ${isActive ? "block" : "hidden"}`}
                  >
                    {tab.kind === "rdp" ? (
                      <RdpTab
                        tab={tab}
                        active={isActive}
                        onSessionBound={handleSessionBound}
                        onNotify={notify}
                      />
                    ) : tab.kind === "sftp" ? (
                      <SftpTab
                        tab={tab}
                        existingSshSessionId={sftpLinkMap[tab.id]}
                        onSessionBound={handleSessionBound}
                        onNotify={notify}
                      />
                    ) : (
                      <TerminalTab
                        tab={tab}
                        active={isActive}
                        settings={vault.settings}
                        onSessionBound={handleSessionBound}
                        onOpenSftp={openSftpTab}
                        onToggleBroadcast={handleToggleBroadcast}
                        onBroadcastInput={handleBroadcastInput}
                        onNotify={notify}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      {editingHost && (
        <HostModal
          initial={editingHost}
          allHosts={vault.hosts}
          sshKeys={vault.sshKeys}
          identities={vault.identities}
          onSave={handleSaveHost}
          onClose={() => setEditingHost(null)}
        />
      )}

      {showPalette && (
        <CommandPalette
          hosts={vault.hosts}
          snippets={vault.snippets}
          onConnectHost={openHostConnection}
          onOpenSftp={(h) => openSftpTab(h)}
          onOpenLocalTerminal={openLocalTerminal}
          onRunSnippet={handleRunSnippet}
          onQuickConnect={handleQuickConnect}
          onClose={() => setShowPalette(false)}
        />
      )}

      {hostKeyPrompt && (
        <HostKeyModal
          prompt={hostKeyPrompt}
          onDecision={async (accept) => {
            await api.sshRespondHostKey(hostKeyPrompt.requestId, accept);
            setHostKeyPrompt(null);
          }}
        />
      )}

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2.5 rounded-xl border shadow-2xl text-xs backdrop-blur-md ${
              t.type === "error"
                ? "bg-rose-950/95 border-rose-500/50 text-rose-100"
                : t.type === "success"
                ? "bg-emerald-950/95 border-emerald-500/50 text-emerald-100"
                : t.type === "warning"
                ? "bg-amber-950/95 border-amber-500/50 text-amber-100"
                : "bg-[#151c2c]/95 border-slate-700 text-slate-100"
            }`}
          >
            <div className="font-semibold">{t.title}</div>
            {t.detail && (
              <div className="text-[11px] opacity-80 mt-0.5 break-all">{t.detail}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
