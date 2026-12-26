import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Activity,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  MemoryStick,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  api,
  decodeBase64ToBytes,
  encodeUtf8ToBase64,
  TERMINAL_THEMES,
} from "../api";
import type {
  AppSettings,
  HostEntry,
  ServerTelemetry,
  WorkspaceTab,
} from "../types";

interface Props {
  tab: WorkspaceTab;
  active: boolean;
  settings: AppSettings;
  onSessionBound: (
    tabId: string,
    sessionId: string | undefined,
    status: WorkspaceTab["status"],
    errorMessage?: string
  ) => void;
  onOpenSftp?: (host: HostEntry, sshSessionId?: string) => void;
  onToggleBroadcast: (tabId: string) => void;
  onBroadcastInput: (sourceTabId: string, data: string) => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
}

export const TerminalTab: React.FC<Props> = ({
  tab,
  active,
  settings,
  onSessionBound,
  onOpenSftp,
  onToggleBroadcast,
  onBroadcastInput,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const sessionIdRef = useRef<string | undefined>(tab.sessionId);
  const logBufferRef = useRef<string[]>([]);
  const connectSeqRef = useRef(0);

  const [fontSize, setFontSize] = useState(settings.terminal.fontSize || 13);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [telemetry, setTelemetry] = useState<ServerTelemetry | null>(null);
  const [showTelemetry, setShowTelemetry] = useState(
    tab.kind === "ssh" && settings.showServerTelemetry
  );
  const [reconnectTick, setReconnectTick] = useState(0);

  // Sync terminal settings when user modifies them
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    const themeObj =
      TERMINAL_THEMES[settings.terminal.theme]?.theme ||
      TERMINAL_THEMES["tokyo-night"].theme;
    term.options.theme = themeObj;
    term.options.fontFamily = settings.terminal.fontFamily;
    term.options.fontSize = fontSize;
    term.options.lineHeight = settings.terminal.lineHeight;
    term.options.cursorBlink = settings.terminal.cursorBlink;
    term.options.cursorStyle =
      (settings.terminal.cursorStyle as "bar" | "block" | "underline") || "bar";
    fitRef.current?.fit();
  }, [settings.terminal, fontSize]);

  // Refit whenever tab becomes active or container resizes
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      fitRef.current?.fit();
      termRef.current?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [active]);

  // Mount xterm.js and initiate SSH / Local PTY connection
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const seq = ++connectSeqRef.current;
    let disposed = false;

    const themeObj =
      TERMINAL_THEMES[settings.terminal.theme]?.theme ||
      TERMINAL_THEMES["tokyo-night"].theme;

    const term = new Terminal({
      theme: themeObj,
      fontFamily: settings.terminal.fontFamily,
      fontSize,
      lineHeight: settings.terminal.lineHeight,
      scrollback: settings.terminal.scrollback,
      cursorBlink: settings.terminal.cursorBlink,
      cursorStyle:
        (settings.terminal.cursorStyle as "bar" | "block" | "underline") || "bar",
      allowProposedApi: true,
      macOptionIsMeta: true,
    });

    const fit = new FitAddon();
    const search = new SearchAddon();
    const links = new WebLinksAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(links);
    term.open(el);

    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
      // Fallback smoothly to canvas/DOM renderer
    }

    fit.fit();
    termRef.current = term;
    fitRef.current = fit;
    searchRef.current = search;

    // Copy-on-select support
    const selDisp = term.onSelectionChange(() => {
      if (settings.terminal.copyOnSelect) {
        const text = term.getSelection();
        if (text) {
          writeText(text).catch(() => {});
        }
      }
    });

    // Keyboard shortcut Cmd/Ctrl+F for search
    term.attachCustomKeyEventHandler((ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "f") {
        setShowSearch(true);
        return false;
      }
      return true;
    });

    // Right-click paste
    const onContextMenu = async (e: MouseEvent) => {
      if (!settings.terminal.rightClickPaste) return;
      e.preventDefault();
      try {
        const clip = await readText();
        if (clip && sessionIdRef.current) {
          const b64 = encodeUtf8ToBase64(clip);
          if (tab.kind === "ssh") {
            await api.sshSend(sessionIdRef.current, b64);
          } else {
            await api.localPtyWrite(sessionIdRef.current, b64);
          }
        }
      } catch {
        // ignore empty clipboard
      }
    };
    el.addEventListener("contextmenu", onContextMenu);

    // Send user keystrokes to backend (and broadcast if enabled)
    const dataDisp = term.onData((data) => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      const b64 = encodeUtf8ToBase64(data);
      if (tab.kind === "ssh") {
        api.sshSend(sid, b64).catch(() => {});
        if (tab.broadcast) {
          onBroadcastInput(tab.id, data);
        }
      } else {
        api.localPtyWrite(sid, b64).catch(() => {});
      }
    });

    // Resize observer
    const resizeObs = new ResizeObserver(() => {
      if (disposed) return;
      try {
        fit.fit();
        const sid = sessionIdRef.current;
        if (sid && term.cols > 0 && term.rows > 0) {
          if (tab.kind === "ssh") {
            api.sshResize(sid, term.cols, term.rows).catch(() => {});
          } else {
            api.localPtyResize(sid, term.cols, term.rows).catch(() => {});
          }
        }
      } catch {
        // ignore resize race
      }
    });
    resizeObs.observe(el);

    // Subscribe to backend terminal stream events
    let unlistenData: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;

    const setup = async () => {
      unlistenData = await listen<{ sessionId: string; dataB64: string }>(
        "terminal://data",
        (event) => {
          if (event.payload.sessionId !== sessionIdRef.current) return;
          const bytes = decodeBase64ToBytes(event.payload.dataB64);
          term.write(bytes);
          logBufferRef.current.push(new TextDecoder().decode(bytes));
          if (logBufferRef.current.length > 4000) {
            logBufferRef.current.splice(0, 1000);
          }
        }
      );

      unlistenClosed = await listen<{ sessionId: string; reason: string }>(
        "terminal://closed",
        (event) => {
          if (event.payload.sessionId !== sessionIdRef.current) return;
          term.writeln(
            `\r\n\x1b[38;5;203m[NexShell] ${event.payload.reason || "Connection closed"}\x1b[0m`
          );
          sessionIdRef.current = undefined;
          onSessionBound(tab.id, undefined, "disconnected");
        }
      );

      if (disposed || seq !== connectSeqRef.current) return;

      const cols = Math.max(term.cols || 100, 20);
      const rows = Math.max(term.rows || 30, 6);

      try {
        if (tab.kind === "ssh" && tab.host) {
          term.writeln(
            `\x1b[38;5;75m⚡ Connecting to ${tab.host.username}@${tab.host.hostname}:${tab.host.port}...\x1b[0m`
          );
          const sid = await api.sshConnect(tab.host, cols, rows);
          if (disposed || seq !== connectSeqRef.current) {
            api.sshDisconnect(sid).catch(() => {});
            return;
          }
          sessionIdRef.current = sid;
          onSessionBound(tab.id, sid, "connected");
          term.focus();
        } else {
          const sid = await api.localPtySpawn(cols, rows);
          if (disposed || seq !== connectSeqRef.current) {
            api.localPtyClose(sid).catch(() => {});
            return;
          }
          sessionIdRef.current = sid;
          onSessionBound(tab.id, sid, "connected");
          term.focus();
        }
      } catch (err) {
        const msg = String(err);
        term.writeln(`\r\n\x1b[38;5;203m✖ Connection failed: ${msg}\x1b[0m`);
        onSessionBound(tab.id, undefined, "error", msg);
      }
    };

    setup();

    return () => {
      disposed = true;
      unlistenData?.();
      unlistenClosed?.();
      resizeObs.disconnect();
      el.removeEventListener("contextmenu", onContextMenu);
      selDisp.dispose();
      dataDisp.dispose();
      const sid = sessionIdRef.current;
      if (sid) {
        if (tab.kind === "ssh") {
          api.sshDisconnect(sid).catch(() => {});
        } else {
          api.localPtyClose(sid).catch(() => {});
        }
        sessionIdRef.current = undefined;
      }
      term.dispose();
    };
    // Re-run only when reconnectTick increments
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnectTick]);

  // Poll lightweight remote server telemetry every 6 seconds when active & connected
  useEffect(() => {
    if (tab.kind !== "ssh" || !showTelemetry || tab.status !== "connected" || !tab.sessionId) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      if (!tab.sessionId || cancelled) return;
      try {
        const sample = await api.sshTelemetry(tab.sessionId);
        if (!cancelled) setTelemetry(sample);
      } catch {
        // silently skip if server doesn't support POSIX telemetry tools
      }
    };
    poll();
    const id = setInterval(poll, 6000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [tab.kind, tab.status, tab.sessionId, showTelemetry]);

  const handleSaveLog = async () => {
    try {
      const path = await save({
        defaultPath: `${tab.title.replace(/[^a-zA-Z0-9_-]/g, "_")}.log`,
        filters: [{ name: "Terminal Log", extensions: ["log", "txt"] }],
      });
      if (!path) return;
      await api.saveSessionLog(path, logBufferRef.current.join(""));
      onNotify("success", "Session log saved", path);
    } catch (e) {
      onNotify("error", "Failed to save log", String(e));
    }
  };

  const memPct =
    telemetry && telemetry.memTotalMb > 0
      ? Math.round((telemetry.memUsedMb / telemetry.memTotalMb) * 100)
      : 0;

  return (
    <div className="flex flex-col h-full w-full bg-[#0d111a]">
      {/* Terminal Session Sub-Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#111622] border-b border-slate-800/80 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
              tab.status === "connected"
                ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
                : tab.status === "connecting"
                ? "bg-amber-400 animate-pulse"
                : "bg-rose-500"
            }`}
          />
          <span className="font-medium text-slate-200 truncate">{tab.title}</span>
          {tab.subtitle && (
            <span className="text-slate-500 truncate hidden sm:inline">{tab.subtitle}</span>
          )}
          {tab.broadcast && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
              <Radio className="w-3 h-3" /> BROADCAST
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {tab.kind === "ssh" && tab.host && onOpenSftp && (
            <button
              onClick={() => onOpenSftp(tab.host!, tab.sessionId)}
              title="Open SFTP File Manager for this host"
              className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-800 text-sky-400 transition"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">SFTP</span>
            </button>
          )}
          {tab.kind === "ssh" && (
            <>
              <button
                onClick={() => onToggleBroadcast(tab.id)}
                title="Broadcast keystrokes to all broadcast-enabled SSH tabs"
                className={`p-1 rounded transition ${
                  tab.broadcast
                    ? "bg-amber-500/20 text-amber-300"
                    : "hover:bg-slate-800 text-slate-400"
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setShowTelemetry((v) => !v)}
                title="Toggle live server telemetry (CPU/RAM/Disk)"
                className={`p-1 rounded transition ${
                  showTelemetry
                    ? "bg-indigo-500/20 text-indigo-300"
                    : "hover:bg-slate-800 text-slate-400"
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            onClick={() => setShowSearch((v) => !v)}
            title="Search in terminal (Cmd/Ctrl+F)"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setFontSize((s) => Math.max(9, s - 1))}
            title="Decrease font size"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setFontSize((s) => Math.min(26, s + 1))}
            title="Increase font size"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleSaveLog}
            title="Export session log (.log)"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => termRef.current?.clear()}
            title="Clear terminal buffer"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setReconnectTick((t) => t + 1)}
            title="Reconnect session"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Remote Server Telemetry Bar */}
      {showTelemetry && telemetry && (
        <div className="flex flex-wrap items-center gap-4 px-3 py-1 bg-[#0e1420] border-b border-slate-800/70 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium">
            <span className="text-indigo-400">{telemetry.hostname}</span>
            <span className="text-slate-600">•</span>
            <span className="truncate max-w-[200px]">{telemetry.osName}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            <span>CPU</span>
            <span className="text-slate-200 font-mono">{telemetry.cpuPercent.toFixed(1)}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <MemoryStick className="w-3.5 h-3.5 text-purple-400" />
            <span>RAM</span>
            <span className="text-slate-200 font-mono">
              {telemetry.memUsedMb}/{telemetry.memTotalMb} MB ({memPct}%)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
            <span>Disk /</span>
            <span className="text-slate-200 font-mono">
              {telemetry.diskUsedGb.toFixed(1)}/{telemetry.diskTotalGb.toFixed(1)} GB (
              {telemetry.diskPercent.toFixed(0)}%)
            </span>
          </div>
          {telemetry.loadAvg && (
            <div className="hidden lg:flex items-center gap-1">
              <span>Load:</span>
              <span className="text-slate-300 font-mono">{telemetry.loadAvg}</span>
            </div>
          )}
          {telemetry.uptime && (
            <div className="hidden xl:flex items-center gap-1 ml-auto">
              <span>Up:</span>
              <span className="text-slate-300 truncate max-w-[180px]">{telemetry.uptime}</span>
            </div>
          )}
        </div>
      )}

      {/* Terminal Search Overlay */}
      {showSearch && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-[#161c2c] border-b border-indigo-500/30 text-xs">
          <Search className="w-3.5 h-3.5 text-indigo-400" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              searchRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (e.shiftKey) searchRef.current?.findPrevious(searchQuery);
                else searchRef.current?.findNext(searchQuery);
              } else if (e.key === "Escape") {
                setShowSearch(false);
                termRef.current?.focus();
              }
            }}
            placeholder="Search terminal output (Enter: next, Shift+Enter: prev)"
            className="flex-1 bg-transparent text-slate-200 placeholder-slate-500 focus:outline-none"
          />
          <button
            onClick={() => searchRef.current?.findPrevious(searchQuery)}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            Prev
          </button>
          <button
            onClick={() => searchRef.current?.findNext(searchQuery)}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            Next
          </button>
          <button
            onClick={() => {
              setShowSearch(false);
              termRef.current?.focus();
            }}
            className="p-0.5 rounded hover:bg-slate-800 text-slate-400"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* xterm.js Canvas Mount */}
      <div className="flex-1 min-h-0 w-full relative overflow-hidden">
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
};
