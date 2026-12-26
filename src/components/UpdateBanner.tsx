import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Sparkles,
  X,
} from "lucide-react";
import { formatBytes } from "../api";
import type { UpdateInfo, UpdateProgressEvent } from "../types";

interface Props {
  updateInfo: UpdateInfo;
  progress: UpdateProgressEvent | null;
  installing: boolean;
  onInstall: () => void;
  onSkip: () => void;
  onDismiss: () => void;
}

export const UpdateBanner: React.FC<Props> = ({
  updateInfo,
  progress,
  installing,
  onInstall,
  onSkip,
  onDismiss,
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-gradient-to-r from-indigo-950/95 via-[#171c36] to-purple-950/95 border-b border-indigo-500/40 px-4 py-2 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-white">
              NexShell v{updateInfo.latestVersion} is available!
            </span>
            <span className="text-indigo-200/70 ml-2 hidden sm:inline">
              (Current: v{updateInfo.currentVersion}
              {updateInfo.assetSize ? ` • ${formatBytes(updateInfo.assetSize)}` : ""})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {updateInfo.releaseNotes && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-indigo-200 transition"
            >
              Notes
              {expanded ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
          <button
            onClick={() => open(updateInfo.htmlUrl).catch(() => {})}
            title="View release on GitHub"
            className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-indigo-200 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={installing || !updateInfo.assetName}
            onClick={onInstall}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-semibold transition shadow-md shadow-indigo-500/25"
          >
            <Download className="w-3.5 h-3.5" />
            {installing
              ? progress?.stage === "verifying"
                ? "Verifying..."
                : progress?.stage === "installing"
                ? "Installing..."
                : `${Math.round(progress?.percent || 0)}%`
              : "Update Now"}
          </button>
          <button
            onClick={onSkip}
            className="px-2 py-1 rounded text-indigo-300/70 hover:text-indigo-200 hover:bg-white/5 transition"
          >
            Skip
          </button>
          <button
            onClick={onDismiss}
            className="p-1 rounded text-indigo-300/70 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live download / verify progress */}
      {progress && (
        <div className="mt-2 flex items-center gap-3">
          <div className="flex-1 h-1.5 rounded-full bg-slate-900/90 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-400 via-indigo-400 to-purple-400 transition-all duration-150"
              style={{ width: `${Math.max(4, progress.percent)}%` }}
            />
          </div>
          <span className="font-mono text-[11px] text-indigo-200 shrink-0">
            {progress.message}
            {progress.totalBytes > 0 &&
              ` (${formatBytes(progress.downloadedBytes)} / ${formatBytes(
                progress.totalBytes
              )})`}
          </span>
        </div>
      )}

      {/* Collapsible GitHub Release Notes */}
      {expanded && updateInfo.releaseNotes && (
        <div className="mt-2.5 p-3 rounded-lg bg-[#0b0e14]/80 border border-indigo-500/20 text-slate-300 whitespace-pre-wrap font-mono text-[11px] max-h-40 overflow-y-auto">
          {updateInfo.releaseNotes}
        </div>
      )}
    </div>
  );
};
