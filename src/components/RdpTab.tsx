import React, { useEffect, useRef, useState } from "react";
import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Camera,
  ClipboardPaste,
  ExternalLink,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Scaling,
  ShieldAlert,
} from "lucide-react";
import { api, DOM_CODE_TO_RDP_SCANCODE } from "../api";
import type { WorkspaceTab } from "../types";

interface Props {
  tab: WorkspaceTab;
  active: boolean;
  onSessionBound: (
    tabId: string,
    sessionId: string | undefined,
    status: WorkspaceTab["status"],
    errorMessage?: string
  ) => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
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

  const [resolution, setResolution] = useState({
    width: tab.host?.rdpOptions.width || 1280,
    height: tab.host?.rdpOptions.height || 800,
  });
  const [fitMode, setFitMode] = useState<"fit" | "native">("fit");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fps, setFps] = useState(0);
  const [reconnectTick, setReconnectTick] = useState(0);
  const frameCounterRef = useRef(0);

  // Track approximate FPS
  useEffect(() => {
    const id = setInterval(() => {
      setFps(frameCounterRef.current);
      frameCounterRef.current = 0;
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Connect IronRDP backend & consume binary dirty-rect stream
  useEffect(() => {
    if (!tab.host) return;
    let disposed = false;
    let unlistenConnected: (() => void) | null = null;
    let unlistenResized: (() => void) | null = null;
    let unlistenClosed: (() => void) | null = null;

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

      unlistenClosed = await listen<{ sessionId: string; reason: string }>(
        "rdp://closed",
        (e) => {
          if (e.payload.sessionId !== sessionIdRef.current) return;
          sessionIdRef.current = undefined;
          onSessionBound(tab.id, undefined, "disconnected", e.payload.reason);
        }
      );

      // Zero-overhead binary dirty-rect Channel
      const frameChannel = new Channel<ArrayBuffer>();
      frameChannel.onmessage = (buf) => {
        if (disposed) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const raw =
          buf instanceof ArrayBuffer
            ? new Uint8Array(buf)
            : ArrayBuffer.isView(buf)
            ? new Uint8Array((buf as ArrayBufferView).buffer)
            : new Uint8Array(buf as unknown as number[]);

        if (raw.byteLength < 12) return;
        const view = new DataView(raw.buffer, raw.byteOffset, 12);
        const desktopW = view.getUint16(0, true);
        const desktopH = view.getUint16(2, true);
        const rectX = view.getUint16(4, true);
        const rectY = view.getUint16(6, true);
        const rectW = view.getUint16(8, true);
        const rectH = view.getUint16(10, true);

        if (canvas.width !== desktopW || canvas.height !== desktopH) {
          canvas.width = desktopW;
          canvas.height = desktopH;
          setResolution({ width: desktopW, height: desktopH });
        }

        const expectedBytes = rectW * rectH * 4;
        if (raw.byteLength < 12 + expectedBytes || rectW === 0 || rectH === 0) return;

        const copy = new Uint8ClampedArray(expectedBytes);
        copy.set(raw.subarray(12, 12 + expectedBytes));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const imgData = new ImageData(copy, rectW, rectH);
        ctx.putImageData(imgData, rectX, rectY);
        frameCounterRef.current += 1;
      };

      // Pick initial canvas size matching host config or viewport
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
      unlistenConnected?.();
      unlistenResized?.();
      unlistenClosed?.();
      const sid = sessionIdRef.current;
      if (sid) {
        api.rdpDisconnect(sid).catch(() => {});
        sessionIdRef.current = undefined;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnectTick]);

  // Convert DOM pointer position on scaled canvas -> remote RDP coordinates
  const mapMouseCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(rect.width, 1);
    const scaleY = canvas.height / Math.max(rect.height, 1);
    const x = Math.max(0, Math.min(canvas.width - 1, Math.round((e.clientX - rect.left) * scaleX)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.round((e.clientY - rect.top) * scaleY)));
    return { x, y };
  };

  const sendInput = (payload: Record<string, unknown>) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    api.rdpInput(sid, payload).catch(() => {});
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    const scancode = DOM_CODE_TO_RDP_SCANCODE[e.code];
    if (scancode !== undefined) {
      sendInput({ kind: "key_down", scancode });
    } else if (e.key.length === 1) {
      sendInput({ kind: "unicode_down", ch: e.key });
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    const scancode = DOM_CODE_TO_RDP_SCANCODE[e.code];
    if (scancode !== undefined) {
      sendInput({ kind: "key_up", scancode });
    } else if (e.key.length === 1) {
      sendInput({ kind: "unicode_up", ch: e.key });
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
      sendInput({ kind: "type_text", text });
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
          <span className="text-[11px] font-mono text-slate-500">
            {resolution.width}×{resolution.height}
          </span>
          {tab.status === "connected" && (
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[10px] font-mono">
              IronRDP • {fps} upd/s
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <button
            onClick={() => sendInput({ kind: "send_ctrl_alt_del" })}
            title="Send Ctrl+Alt+Del"
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition"
          >
            <Keyboard className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Ctrl+Alt+Del</span>
          </button>
          <button
            onClick={() => sendInput({ kind: "send_win_key" })}
            title="Send Windows / Super Key"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 transition"
          >
            Win
          </button>
          <button
            onClick={() => sendInput({ kind: "send_alt_tab" })}
            title="Send Alt+Tab"
            className="px-2 py-1 rounded hover:bg-slate-800 text-slate-300 transition hidden sm:inline"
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
              Negotiating TLS + NLA (IronRDP)...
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
          onContextMenu={(e) => e.preventDefault()}
          onMouseMove={(e) => {
            const { x, y } = mapMouseCoords(e);
            sendInput({ kind: "mouse_move", x, y });
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            canvasRef.current?.focus();
            const { x, y } = mapMouseCoords(e);
            sendInput({ kind: "mouse_down", button: e.button, x, y });
          }}
          onMouseUp={(e) => {
            e.preventDefault();
            const { x, y } = mapMouseCoords(e);
            sendInput({ kind: "mouse_up", button: e.button, x, y });
          }}
          onWheel={(e) => {
            e.preventDefault();
            const vertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
            const delta = vertical
              ? e.deltaY > 0
                ? -1
                : 1
              : e.deltaX > 0
              ? 1
              : -1;
            sendInput({ kind: "wheel", vertical, delta });
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          className={`outline-none cursor-crosshair shadow-2xl ${
            fitMode === "fit"
              ? "max-w-full max-h-full object-contain"
              : "shrink-0"
          }`}
        />
      </div>
    </div>
  );
};
