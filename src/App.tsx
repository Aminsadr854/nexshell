import React, { startTransition, useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Code2,
  FolderOpen,
  KeyRound,
  Layers,
  LayoutGrid,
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
import { AmbientBackdrop } from "./components/AmbientBackdrop";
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
import {
  GlassButton,
  GlassCard,
  GlassSurfaceProvider,
  setGlassTempo,
} from "./components/liquid-glass";
import {
  GlassTabBar,
  type GlassTabBarItem,
} from "./components/liquid-glass/glass-tab-bar";
import { GlassToaster, toast } from "./components/liquid-glass/glass-toast";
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

  const [dockNav, setDockNav] = useState<NavSection>("hosts");
  const [nav, setNav] = useState<NavSection>("hosts");
  const [mountedViews, setMountedViews] = useState<Set<NavSection>>(
    () => new Set<NavSection>(["hosts"])
  );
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

  // Use snappy native-like glass motion tempo globally
  useEffect(() => {
    setGlassTempo("quick");
  }, []);

  // Pre-mount lightweight dashboard views during idle time so every tab switch is <1ms
  useEffect(() => {
    if (!vault) return;
    const timer = window.setTimeout(() => {
      startTransition(() => {
        setMountedViews(
          new Set<NavSection>(["hosts", "tunnels", "snippets", "keys", "settings"])
        );
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [vault]);

  const navigateTo = useCallback((next: NavSection) => {
    setDockNav(next);
    startTransition(() => {
      setMountedViews((prev) => {
        if (prev.has(next)) return prev;
        const copy = new Set(prev);
        copy.add(next);
        return copy;
      });
      setNav(next);
    });
  }, []);

  // Official Liquid Glass toast notifications
  const notify = useCallback(
    (type: ToastMessage["type"], title: string, detail?: string) => {
      const opts = detail ? { description: detail } : undefined;
      if (type === "success") toast.success(title, opts);
      else if (type === "error") toast.error(title, opts);
      else if (type === "warning") toast.warning(title, opts);
      else toast.info(title, opts);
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

  // Global Cmd/Ctrl shortcuts: K (palette), T (local shell), 1..6 (sections)
  useEffect(() => {
    const sectionOrder: NavSection[] = [
      "hosts",
      "workspace",
      "tunnels",
      "snippets",
      "keys",
      "settings",
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if (key === "t") {
        e.preventDefault();
        openLocalTerminal();
      } else if (key >= "1" && key <= "6") {
        const idx = parseInt(key, 10) - 1;
        if (sectionOrder[idx]) {
          e.preventDefault();
          navigateTo(sectionOrder[idx]);
        }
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
    navigateTo("workspace");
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
    navigateTo("workspace");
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
    navigateTo("workspace");
  };

  const closeTab = (tabId: string) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tabId);
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        const replacement = next[Math.min(idx, next.length - 1)]?.id || null;
        setActiveTabId(replacement);
        if (!replacement) navigateTo("hosts");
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
        navigateTo("workspace");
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
      <GlassSurfaceProvider surface="frosted">
        <div className="relative h-screen w-screen flex items-center justify-center overflow-hidden">
          <AmbientBackdrop />
          <GlassCard className="relative z-10 px-6 py-4 rounded-3xl text-xs text-slate-200 flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400 animate-pulse" />
            Initializing NexShell encrypted vault...
          </GlassCard>
        </div>
        <GlassToaster side="top" align="end" title="NexShell" />
      </GlassSurfaceProvider>
    );
  }

  if (vaultStatus.locked || !vault) {
    return (
      <GlassSurfaceProvider surface="frosted">
        <VaultLockScreen
          onUnlock={async (pw) => {
            const data = await api.vaultUnlock(pw);
            setVault(data);
            setVaultStatus({ ...vaultStatus, locked: false });
          }}
        />
        <GlassToaster side="top" align="end" title="NexShell" />
      </GlassSurfaceProvider>
    );
  }

  // Dock icon wrapper keeps Lucide strokes refined (20px) inside GlassTabBar's 28px icon slot
  const dockIcon = (el: React.ReactNode) => (
    <span className="flex items-center justify-center p-1">{el}</span>
  );

  const tabBarItems: GlassTabBarItem<NavSection>[] = [
    {
      value: "hosts",
      label: "Hosts",
      icon: dockIcon(<Server className="w-5 h-5" strokeWidth={1.8} />),
    },
    {
      value: "workspace",
      label: tabs.length > 0 ? `Live (${tabs.length})` : "Sessions",
      icon: dockIcon(<Layers className="w-5 h-5" strokeWidth={1.8} />),
    },
    {
      value: "tunnels",
      label: "Tunnels",
      icon: dockIcon(<Network className="w-5 h-5" strokeWidth={1.8} />),
    },
    {
      value: "snippets",
      label: "Snippets",
      icon: dockIcon(<Code2 className="w-5 h-5" strokeWidth={1.8} />),
    },
    {
      value: "keys",
      label: "Keys",
      icon: dockIcon(<KeyRound className="w-5 h-5" strokeWidth={1.8} />),
    },
    {
      value: "settings",
      label: "Settings",
      icon: dockIcon(<Settings className="w-5 h-5" strokeWidth={1.8} />),
    },
  ];

  const hasActiveTerminal = tabs.some(
    (t) => (t.kind === "ssh" || t.kind === "local") && t.status === "connected"
  );

  const showFloatingDock = !(nav === "workspace" && tabs.length > 0);

  return (
    <GlassSurfaceProvider surface="frosted">
      <div className="relative h-screen w-screen flex flex-col text-slate-100 overflow-hidden">
        {/* Living Deep-Cosmos Aurora Backdrop behind translucent panels */}
        <AmbientBackdrop />

        {/* macOS / Desktop Integrated Translucent Title Bar + Open Session Tabs */}
        <header className="relative z-20 h-12 nx-header flex items-center select-none drag-region shrink-0">
          {/* Safe inset for macOS traffic lights */}
          <div className="w-20 shrink-0 hidden sm:block" />

          {/* Brand Pill — clicks back to Hosts Dashboard */}
          <button
            type="button"
            onClick={() => navigateTo("hosts")}
            className="flex items-center gap-2 pr-3 pl-1.5 py-1 rounded-full hover:bg-white/[0.06] transition shrink-0 no-drag cursor-pointer"
            title="NexShell Dashboard (⌘1)"
          >
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-sky-400 via-indigo-500 to-purple-500 flex items-center justify-center text-[11px] font-black text-white shadow-md shadow-indigo-500/30">
              N
            </div>
            <span className="text-xs font-bold tracking-tight text-white">
              NexShell
            </span>
            <span className="hidden lg:inline text-[10px] font-mono text-slate-400">
              v{appVersion}
            </span>
          </button>

          {/* Back to Dashboard pill when immersed in an active SSH/RDP/SFTP session */}
          {!showFloatingDock && (
            <div className="pl-1 pr-2 no-drag shrink-0">
              <GlassButton
                size="sm"
                icon={<LayoutGrid />}
                iconPosition="start"
                onClick={() => navigateTo("hosts")}
                title="Back to Hosts & Dock (⌘1)"
              >
                Hub
              </GlassButton>
            </div>
          )}

          {/* Open Session Tabs Strip + Non-Scrolling '+' Local Shell Button */}
          <div className="flex-1 min-w-0 flex items-center gap-2 h-full px-2 no-drag">
            {tabs.length > 0 && (
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {tabs.map((tab) => {
                  const isActive = nav === "workspace" && activeTabId === tab.id;
                  return (
                    <div
                      key={tab.id}
                      onClick={() => {
                        setActiveTabId(tab.id);
                        navigateTo("workspace");
                      }}
                      className={`group flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] max-w-[205px] shrink-0 cursor-pointer transition border ${
                        isActive
                          ? "bg-white/[0.13] border-white/25 text-white shadow-sm"
                          : "bg-white/[0.03] border-white/[0.06] text-slate-300/80 hover:bg-white/[0.08] hover:text-white"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          tab.status === "connected"
                            ? tab.kind === "rdp"
                              ? "bg-purple-400"
                              : "bg-emerald-400"
                            : tab.status === "connecting"
                            ? "bg-amber-400 animate-pulse"
                            : "bg-rose-400"
                        }`}
                      />
                      {tab.kind === "rdp" ? (
                        <Monitor className="w-3 h-3 text-purple-300 shrink-0" />
                      ) : tab.kind === "sftp" ? (
                        <FolderOpen className="w-3 h-3 text-sky-300 shrink-0" />
                      ) : (
                        <Terminal className="w-3 h-3 text-emerald-300 shrink-0" />
                      )}
                      <span className="truncate flex-1 font-medium">{tab.title}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id);
                        }}
                        className="opacity-55 group-hover:opacity-100 hover:text-rose-300 p-0.5 rounded-full transition"
                        aria-label={`Close ${tab.title}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <GlassButton
              size="sm"
              icon={<Plus />}
              aria-label="New Local Terminal"
              title="New Local Terminal (⌘T)"
              onClick={openLocalTerminal}
              className="w-8 !px-0 shrink-0"
            />
          </div>

          {/* Right Quick Controls (≥ 8px gap between standalone GlassButtons) */}
          <div className="flex items-center gap-2.5 px-3 no-drag shrink-0">
            <GlassButton
              size="sm"
              icon={<Search />}
              iconPosition="start"
              onClick={() => setShowPalette(true)}
            >
              <span className="hidden md:inline">Quick Connect</span>
              <span className="ml-1 text-[10px] font-mono opacity-65">⌘K</span>
            </GlassButton>

            {vaultStatus.hasMasterPassword && (
              <GlassButton
                size="sm"
                icon={<Lock />}
                aria-label="Lock Vault"
                title="Lock Vault"
                className="w-8 !px-0"
                onClick={async () => {
                  await api.vaultLock();
                  setVault(null);
                  setVaultStatus({ ...vaultStatus, locked: true });
                }}
              />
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

        {/* Main Viewport — Keep dashboard & workspace tabs mounted so tab switching is instant (<1ms) */}
        <main className="relative z-10 flex-1 min-w-0 min-h-0 overflow-hidden">
          {mountedViews.has("hosts") && (
            <div className={nav === "hosts" ? "h-full" : "hidden"}>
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
            </div>
          )}

          {mountedViews.has("tunnels") && (
            <div className={nav === "tunnels" ? "h-full" : "hidden"}>
              <TunnelsView
                active={nav === "tunnels"}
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
            </div>
          )}

          {mountedViews.has("snippets") && (
            <div className={nav === "snippets" ? "h-full" : "hidden"}>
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
            </div>
          )}

          {mountedViews.has("keys") && (
            <div className={nav === "keys" ? "h-full" : "hidden"}>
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
            </div>
          )}

          {mountedViews.has("settings") && (
            <div className={nav === "settings" ? "h-full" : "hidden"}>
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
            </div>
          )}

          {/* Persistent Workspace Session Layer */}
          <div
            className={`absolute inset-0 ${
              nav === "workspace" ? "block" : "hidden pointer-events-none"
            }`}
          >
            {tabs.length === 0 ? (
              <div className="h-full flex items-center justify-center p-6 pb-28">
                <GlassCard className="w-full max-w-md rounded-[30px] p-7 text-center space-y-4">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                    <Layers className="w-7 h-7" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      No Active Sessions
                    </h2>
                    <p className="text-xs text-slate-300/80 mt-1 leading-relaxed">
                      Connect to any saved SSH or Windows RDP server, or launch an instant Local Shell tab.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-1">
                    <GlassButton
                      material="tinted"
                      size="md"
                      className="bg-indigo-500 text-white"
                      icon={<Server />}
                      iconPosition="start"
                      onClick={() => navigateTo("hosts")}
                    >
                      Browse Hosts
                    </GlassButton>
                    <GlassButton
                      size="md"
                      icon={<Terminal />}
                      iconPosition="start"
                      onClick={openLocalTerminal}
                    >
                      Local Shell
                    </GlassButton>
                  </div>
                </GlassCard>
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

        {/* Floating Apple Frosted Glass Navigation Dock */}
        {showFloatingDock && (
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
            <GlassTabBar<NavSection>
              aria-label="Primary navigation"
              items={tabBarItems}
              value={dockNav}
              onValueChange={navigateTo}
              className="pointer-events-auto"
              style={
                {
                  "--tab-bar-accent": "#93c5fd",
                } as React.CSSProperties
              }
            />
          </div>
        )}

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

        {/* Official Liquid Glass Toaster */}
        <GlassToaster side="top" align="end" offset={16} title="NexShell" />
      </div>
    </GlassSurfaceProvider>
  );
}
