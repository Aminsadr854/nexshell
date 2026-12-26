import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  X,
} from "lucide-react";
import { formatBytes } from "../api";
import type { UpdateInfo, UpdateProgressEvent } from "../types";
import {
  GlassBadge,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from "./liquid-glass";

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
    <div className="relative z-20 mx-3 mt-2 rounded-2xl nx-panel border-indigo-400/30 px-4 py-2.5 text-xs shadow-xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <GlassBadge className="bg-indigo-500 text-white shrink-0">
            NEW
          </GlassBadge>
          <div className="min-w-0">
            <span className="font-semibold text-white">
              NexShell v{updateInfo.latestVersion} is ready
            </span>
            <span className="text-indigo-200/75 ml-2 hidden sm:inline">
              (Current v{updateInfo.currentVersion}
              {updateInfo.assetSize ? ` • ${formatBytes(updateInfo.assetSize)}` : ""})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <GlassButtonGroup size="sm" aria-label="Update details">
            {updateInfo.releaseNotes && (
              <GlassButtonGroupItem onClick={() => setExpanded((v) => !v)}>
                {expanded ? <ChevronUp /> : <ChevronDown />}
                Notes
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem
              aria-label="View release on GitHub"
              reveal="GitHub"
              onClick={() => open(updateInfo.htmlUrl).catch(() => {})}
            >
              <ExternalLink />
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={onSkip}>Skip</GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="Dismiss banner" onClick={onDismiss}>
              <X />
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassButton
            material="tinted"
            size="sm"
            disabled={installing || !updateInfo.assetName}
            onClick={onInstall}
            icon={<Download />}
            iconPosition="start"
            className="bg-indigo-500 text-white"
          >
            {installing
              ? progress?.stage === "verifying"
                ? "Verifying..."
                : progress?.stage === "installing"
                ? "Installing..."
                : `${Math.round(progress?.percent || 0)}%`
              : "Update Now"}
          </GlassButton>
        </div>
      </div>

      {/* Live download / verify progress */}
      {progress && (
        <div className="mt-2.5 flex items-center gap-3">
          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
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
        <div className="mt-2.5 p-3 rounded-xl bg-black/45 border border-white/10 text-slate-200 whitespace-pre-wrap font-mono text-[11px] max-h-40 overflow-y-auto">
          {updateInfo.releaseNotes}
        </div>
      )}
    </div>
  );
};
