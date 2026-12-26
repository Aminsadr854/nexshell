import React, { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Camera,
  ClipboardPaste,
  ExternalLink,
  Gauge,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Scaling,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api, DOM_CODE_TO_RDP_SCANCODE } from "../api";
import type { WorkspaceTab } from "../types";
import {
  RdpFrameGenerator,
  type FrameGenMode,
  type FrameGenStats,
} from "./RdpFrameGenerator";

interface Props {
  tab: WorkspaceTab;
  active: boolean;
  onSessionBound: (
    tabId: string,
    sessionId: string | undefined,
    status: WorkspaceTab["status"],
    errorMessage?: string
  ) => void;
  onNotify: (
    type: "info" | "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
}

export const RdpTab: React.FC<Props> = ({
  tab,
  active,
  onSessionBound,
  onNotify,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionIdRef = useRef<string | undefined>(tab.sessionId);
  const frameGenRef = useRef<RdpFrameGenerator | null>(null);

  // 60Hz Input Coalescer buffers (eliminates 240Hz macOS trackpad IPC flood & scroll lag)
  const pendingMouseRef = useRef<{ x: number; y: number } | null>(null);
  const wheelAccumYRef = useRef(0);
  const wheelAccumXRef = useRef(0);
  const inputFlushTimerRef = useRef<number | null>(null);

  const [resolution, setResolution] = useState({
    width: tab.host?.rdpOptions.width || 1280,
    height: tab.host?.rdpOptions.height || 800,
  });
  const [fitMode, setFitMode] = useState<"fit" | "native">("fit");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [frameGenMode, setFrameGenMode] = useState<FrameGenMode>("smooth");
  const [scrollSpeed, setScrollSpeed] = useState<number>(1.25);
  const [cursorCss, setCursorCss] = useState<string>("default");
  const [stats, setStats] = useState<FrameGenStats>({
    serverFps: 0,
    renderFps: 0,
    egfxActive: false,
    width: tab.host?.rdpOptions.width || 1280,
    height: tab.host?.rdpOptions.height || 800,
  });
  const [reconnectTick, setReconnectTick] = useState(0);

  // Sync Frame Generator mode when user toggles it in toolbar
  useEffect(() => {
    frameGenRef.current?.setMode(frameGenMode);
  }, [frameGenMode]);

  // Flush coalesced mouse moves + accumulated wheel deltas in ONE single IPC call
  const flushCoalescedInput = () => {
    inputFlushTimerRef.current = null;
    const sid = sessionIdRef.current;
    if (!sid) {
      pendingMouseRef.current = null;
      wheelAccumYRef.current = 0;
      wheelAccumXRef.current = 0;
      return;
    }

    const batch: Array<Record<string, unknown>> = [];
    if (pendingMouseRef.current) {
      batch.push({
        kind: "mouse_move",
        x: pendingMouseRef.current.x,
        y: pendingMouseRef.current.y,
      });
      pendingMouseRef.current = null;
    }

    // Windows RDP expects WHEEL_DELTA = 120 units per standard notch (range -256..=255)
    if (Math.abs(wheelAccumYRef.current) >= 4) {
      const units = Math.max(-240, Math.min(240, Math.round(wheelAccumYRef.current)));
      wheelAccumYRef.current -= units;
      if (units !== 0) {
        batch.push({ kind: "wheel", vertical: true, delta: units });
      }
    }
    if (Math.abs(wheelAccumXRef.current) >= 4) {
      const units = Math.max(-240, Math.min(240, Math.round(wheelAccumXRef.current)));
      wheelAccumXRef.current -= units;
      if (units !== 0) {
        batch.push({ kind: "wheel", vertical: false, delta: units });
      }
    }

    if (batch.length > 0) {
      api.rdpInputBatch(sid, batch).catch(() => {});
    }

    // Keep flushing cleanly if large fling remainder exists
    if (Math.abs(wheelAccumYRef.current) >= 4 || Math.abs(wheelAccumXRef.current) >= 4) {
      inputFlushTimerRef.current = window.setTimeout(flushCoalescedInput, 16);
    }
  };

  const scheduleInputFlush = () => {
    if (inputFlushTimerRef.current === null) {
      inputFlushTimerRef.current = window.setTimeout(flushCoalescedInput, 12);
    }
  };

  // Send immediate event (clicks, keys, macros) bundled with any pending mouse position first
  const sendImmediateInput = (payload: Record<string, unknown>) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    const batch: Array<Record<string, unknown>> = [];
    if (pendingMouseRef.current) {
      batch.push({
        kind: "mouse_move",
        x: pendingMouseRef.current.x,
        y: pendingMouseRef.current.y,
      });
      pendingMouseRef.current = null;
    }
    batch.push(payload);
    api.rdpInputBatch(sid, batch).catch(() => {});
  };

  // Connect IronRDP backend & attach RdpFrameGenerator
  useEffect(() => {
    if (!tab.host || !canvasRef.current) return;
    let disposed = false;
    let unlistenConnected: (() => void) | null = null;
    let unlistenResized: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;
    let unlistenCursor: (() => void) | null = null;
    let unlistenEgfx: (() => void) | null = null;

    const frameGen = new RdpFrameGenerator(canvasRef.current, {
      mode: frameGenMode,
      onStats: (s) => {
        if (!disposed) setStats(s);
      },
      onResize: (w, h) => {
        if (!disposed) setResolution({ width: w, height: h });
      },
    });
    frameGenRef.current = frameGen;

    const connect = async () => {
      const host = tab.host!;
      onSessionBound(tab.id, undefined, "connecting");

      unlistenConnected = await listen<{
        sessionId: string;
        width: number;
        height: number;
      }>("rdp://connected", (e) => {
        if (e.payload.sessionId !== sessionIdRef.current) return;
        setResolution({ width: e.payload.width, height: e.payload.height });
      });

      unlistenResized = await listen<{
        sessionId: string;
        width: number;
        height: number;
      }>("rdp://resized", (e) => {
        if (e.payload.sessionId !== sessionIdRef.current) return;
        setResolution({ width: e.payload.width, height: e.payload.height });
      });

      unlistenEgfx = await listen<{ sessionId: string; active: boolean }>(
        "rdp://egfx",
        (e) => {
          if (e.payload.sessionId !== sessionIdRef.current) return;
          setStats((prev) => ({ ...prev, egfxActive: e.payload.active }));
        }
      );

      // Hardware zero-latency client-side mouse cursor updates
      unlistenCursor = await listen<{
        sessionId: string;
        kind: "default" | "hidden" | "bitmap";
        pngB64?: string;
        hotspotX?: number;
        hotspotY?: number;
      }>("rdp://cursor", (e) => {
        if (e.payload.sessionId !== sessionIdRef.current) return;
        if (e.payload.kind === "hidden") {
          setCursorCss("none");
        } else if (e.payload.kind === "default") {
          setCursorCss("default");
        } else if (e.payload.kind === "bitmap" && e.payload.pngB64) {
          const hx = e.payload.hotspotX ?? 0;
          const hy = e.payload.hotspotY ?? 0;
          setCursorCss(
            `url("data:image/png;base64,${e.payload.pngB64}") ${hx} ${hy}, default`
          );
        }
      });

      unlistenClosed = await listen<{ sessionId: string; reason: string }>(
        "rdp://closed",
        (e) => {
          if (e.payload.sessionId !== sessionIdRef.current) return;
          sessionIdRef.current = undefined;
          onSessionBound(tab.id, undefined, "disconnected", e.payload.reason);
        }
      );

      // Zero-overhead binary dirty-rect batch channel -> RdpFrameGenerator
      const frameChannel = new Channel<ArrayBuffer>();
      frameChannel.onmessage = (buf) => {
        if (disposed) return;
        frameGen.ingestPacket(buf);
      };

      const reqW = host.rdpOptions.width || 1280;
      const reqH = host.rdpOptions.height || 800;

      try {
        const sid = await api.rdpConnect(host, reqW, reqH, frameChannel);
        if (disposed) {
          api.rdpDisconnect(sid).catch(() => {});
          return;
        }
        sessionIdRef.current = sid;
        onSessionBound(tab.id, sid, "connected");
        canvasRef.current?.focus();
      } catch (err) {
        const msg = String(err);
        onSessionBound(tab.id, undefined, "error", msg);
      }
    };

    connect();

    return () => {
      disposed = true;
      if (inputFlushTimerRef.current !== null) {
        clearTimeout(inputFlushTimerRef.current);
        inputFlushTimerRef.current = null;
      }
      frameGen.dispose();
      frameGenRef.current = null;
      unlistenConnected?.();
      unlistenResized?.();
      unlistenClosed?.();
      unlistenCursor?.();
      unlistenEgfx?.();
      const sid = sessionIdRef.current;
      if (sid) {
        api.rdpDisconnect(sid).catch(() => {});
        sessionIdRef.current = undefined;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnectTick]);

  const mapMouseCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(rect.width, 1);
    const scaleY = canvas.height / Math.max(rect.height, 1);
    const x = Math.max(
      0,
      Math.min(canvas.width - 1, Math.round((e.clientX - rect.left) * scaleX))
    );
    const y = Math.max(
      0,
      Math.min(canvas.height - 1, Math.round((e.clientY - rect.top) * scaleY))
    );
    return { x, y };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!sessionIdRef.current) return;

    // Normalize DOM wheel delta across macOS trackpad (pixel mode=0) and Windows mouse (line mode=1)
    let rawPxY = e.deltaY;
    let rawPxX = e.deltaX;
    if (e.deltaMode === 1) {
      // Line mode (mouse wheel notch typically reports 3 lines)
      rawPxY *= 36;
      rawPxX *= 36;
    } else if (e.deltaMode === 2) {
      // Page mode
      rawPxY *= 320;
      rawPxX *= 320;
    }

    // Feed predictive scroll preview to Frame Generator (in Ultra mode)
    frameGenRef.current?.notifyUserScroll(rawPxX * scrollSpeed, rawPxY * scrollSpeed);

    // Convert pixels -> Windows WHEEL_DELTA units (120 units ≈ 100px = 1 standard wheel click)
    // RDP vertical wheel: positive = scroll UP, negative = scroll DOWN
    wheelAccumYRef.current += -rawPxY * 1.25 * scrollSpeed;
    wheelAccumXRef.current += rawPxX * 1.25 * scrollSpeed;
    scheduleInputFlush();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    const scancode = DOM_CODE_TO_RDP_SCANCODE[e.code];
    if (scancode !== undefined) {
      sendImmediateInput({ kind: "key_down", scancode });
    } else if (e.key.length === 1) {
      sendImmediateInput({ kind: "unicode_down", ch: e.key });
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    const scancode = DOM_CODE_TO_RDP_SCANCODE[e.code];
    if (scancode !== undefined) {
      sendImmediateInput({ kind: "key_up", scancode });
    } else if (e.key.length === 1) {
      sendImmediateInput({ kind: "unicode_up", ch: e.key });
    }
  };

  const handleDynamicResize = () => {
    const wrapper = wrapperRef.current;
    const sid = sessionIdRef.current;
    if (!wrapper || !sid) return;
    const w = Math.max(640, Math.min(3840, Math.floor(wrapper.clientWidth) & ~1));
    const h = Math.max(480, Math.min(2160, Math.floor(wrapper.clientHeight) & ~1));
    api
      .rdpResize(sid, w, h)
      .then(() => onNotify("info", "Dynamic resize requested", `${w}×${h}`))
      .catch((e) => onNotify("error", "Resize failed", String(e)));
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await readText();
      if (!text) return;
      sendImmediateInput({ kind: "type_text", text });
      onNotify("success", "Typed clipboard text into remote desktop");
    } catch (e) {
      onNotify("error", "Clipboard read failed", String(e));
    }
  };

  const handleScreenshot = async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      const savePath = await save({
        defaultPath: `${tab.title.replace(/[^a-zA-Z0-9_-]/g, "_")}_rdp.png`,
        filters: [{ name: "PNG Image", extensions: ["png"] }],
      });
      if (!savePath) return;
      await api.rdpScreenshot(sid, savePath);
      onNotify("success", "Screenshot saved", savePath);
    } catch (e) {
      onNotify("error", "Screenshot failed", String(e));
    }
  };

  const handleLaunchNative = async () => {
    if (!tab.host) return;
    try {
      const msg = await api.rdpLaunchNative(tab.host);
      onNotify("info", "Native RDP launched", msg);
    } catch (e) {
      onNotify("error", "Native RDP launch failed", String(e));
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      wrapperRef.current?.parentElement?.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const cycleFrameGen = () => {
    const order: FrameGenMode[] = ["off", "smooth", "ultra"];
    const next = order[(order.indexOf(frameGenMode) + 1) % order.length];
    setFrameGenMode(next);
    onNotify(
      "info",
      `RDP Frame Generator: ${next.toUpperCase()}`,
      next === "ultra"
        ? "Motion interpolation + zero-latency predictive scroll enabled"
        : next === "smooth"
        ? "60/120fps inter-frame scroll interpolation enabled"
        : "Lossless direct VSync passthrough"
    );
  };

  const cycleScrollSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.75, 2.25];
    const idx = speeds.findIndex((s) => Math.abs(s - scrollSpeed) < 0.05);
    setScrollSpeed(speeds[(idx + 1) % speeds.length]);
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#070a10] select-none">
      {/* RDP Control Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#111622] border-b border-slate-800/80 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
              tab.status === "connected"
                ? "bg-purple-400 shadow-[0_0_8px_rgba(192,132,252,0.7)]"
                : tab.status === "connecting"
                ? "bg-amber-400 animate-pulse"
                : "bg-rose-500"
            }`}
          />
          <Monitor className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          <span className="font-medium text-slate-200 truncate">{tab.title}</span>
          <span className="text-[11px] font-mono text-slate-500 hidden sm:inline">
            {resolution.width}×{resolution.height}
          </span>
          {tab.status === "connected" && (
            <div className="hidden md:flex items-center gap-1.5">
              {stats.egfxActive && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono font-semibold">
                  EGFX
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[10px] font-mono">
                {frameGenMode === "off"
                  ? `${stats.serverFps} FPS`
                  : `${stats.serverFps} → ${stats.renderFps} FPS`}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {/* Frame Generator Mode Pill */}
          <button
            onClick={cycleFrameGen}
            title="Cycle RDP Frame Generator: OFF / Smooth (60-120fps interpolation) / Ultra (+ predictive zero-lag scroll)"
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold transition border ${
              frameGenMode === "ultra"
                ? "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40"
                : frameGenMode === "smooth"
                ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40"
                : "bg-slate-800/70 text-slate-400 border-slate-700/60 hover:text-slate-200"
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>
              FG: {frameGenMode === "ultra" ? "Ultra" : frameGenMode === "smooth" ? "Smooth" : "Off"}
            </span>
          </button>

          {/* Scroll Sensitivity Pill */}
          <button
            onClick={cycleScrollSpeed}
            title="Adjust scroll wheel/trackpad sensitivity"
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800/70 hover:bg-slate-700 text-slate-300 text-[11px] font-mono transition"
          >
            <Gauge className="w-3 h-3 text-sky-400" />
            <span>{scrollSpeed}×</span>
          </button>

          <button
            onClick={() => sendImmediateInput({ kind: "send_ctrl_alt_del" })}
            title="Send Ctrl+Alt+Del"
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition"
          >
            <Keyboard className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden xl:inline">Ctrl+Alt+Del</span>
          </button>
          <button
            onClick={() => sendImmediateInput({ kind: "send_win_key" })}
            title="Send Windows / Super Key"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 transition hidden sm:inline"
          >
            Win
          </button>
          <button
            onClick={() => sendImmediateInput({ kind: "send_alt_tab" })}
            title="Send Alt+Tab"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 transition hidden lg:inline"
          >
            Alt+Tab
          </button>
          <button
            onClick={handlePasteClipboard}
            title="Type local clipboard text into remote desktop"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDynamicResize}
            title="Resize remote desktop to fit this window (MS-RDPEDISP)"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            <Scaling className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setFitMode((m) => (m === "fit" ? "native" : "fit"))}
            title="Toggle Fit-to-Window vs 1:1 pixel scaling"
            className={`px-2 py-1 rounded text-[11px] font-medium transition ${
              fitMode === "fit"
                ? "bg-indigo-500/20 text-indigo-300"
                : "hover:bg-slate-800 text-slate-400"
            }`}
          >
            {fitMode === "fit" ? "Fit" : "1:1"}
          </button>
          <button
            onClick={handleScreenshot}
            title="Save PNG screenshot"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleLaunchNative}
            title="Open in external OS Remote Desktop client (mstsc / Windows App)"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            onClick={() => setReconnectTick((t) => t + 1)}
            title="Reconnect RDP session"
            className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-emerald-400 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* RDP Viewport */}
      <div
        ref={wrapperRef}
        className={`flex-1 min-h-0 w-full relative flex items-center justify-center bg-[#05070c] ${
          fitMode === "native" ? "overflow-auto" : "overflow-hidden"
        }`}
      >
        {tab.status === "connecting" && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#070a10]/90 backdrop-blur-sm gap-3">
            <div className="w-10 h-10 rounded-full border-2 border-purple-500/30 border-t-purple-400 animate-spin" />
            <div className="text-sm font-medium text-slate-200">
              Negotiating TLS + NLA + MS-RDPEGFX...
            </div>
            <div className="text-xs text-slate-500">
              {tab.host?.hostname}:{tab.host?.port}
            </div>
          </div>
        )}

        {(tab.status === "error" || tab.status === "disconnected") && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#070a10]/92 backdrop-blur-sm p-6 text-center gap-3">
            <ShieldAlert className="w-10 h-10 text-rose-400" />
            <div className="text-base font-semibold text-slate-100">
              {tab.status === "error" ? "RDP Connection Failed" : "RDP Session Ended"}
            </div>
            {tab.errorMessage && (
              <p className="text-xs text-slate-400 max-w-md font-mono bg-slate-900/90 border border-slate-800 rounded-lg p-3">
                {tab.errorMessage}
              </p>
            )}
            <div className="flex items-center gap-2 mt-2">
              <button
                onClick={() => setReconnectTick((t) => t + 1)}
                className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium transition"
              >
                Reconnect
              </button>
              <button
                onClick={handleLaunchNative}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
              >
                Launch Native OS Client
              </button>
            </div>
          </div>
        )}

        <canvas
          ref={canvasRef}
          tabIndex={0}
          width={resolution.width}
          height={resolution.height}
          style={{ cursor: cursorCss }}
          onContextMenu={(e) => e.preventDefault()}
          onMouseMove={(e) => {
            pendingMouseRef.current = mapMouseCoords(e);
            scheduleInputFlush();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            canvasRef.current?.focus();
            const { x, y } = mapMouseCoords(e);
            sendImmediateInput({ kind: "mouse_down", button: e.button, x, y });
          }}
          onMouseUp={(e) => {
            e.preventDefault();
            const { x, y } = mapMouseCoords(e);
            sendImmediateInput({ kind: "mouse_up", button: e.button, x, y });
          }}
          onWheel={handleWheel}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          className={`outline-none shadow-2xl ${
            fitMode === "fit"
              ? "max-w-full max-h-full object-contain"
              : "shrink-0"
          }`}
        />
      </div>
    </div>
  );
};
