import React, { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Download,
  Droplets,
  Lock,
  Palette,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Upload,
} from "lucide-react";
import { api, TERMINAL_THEMES } from "../api";
import type { AppSettings, UpdateInfo, VaultStatus } from "../types";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
  type GlassSurface,
} from "./liquid-glass";
import { Switch } from "./liquid-glass/controls/Switch";
import { GlassInput } from "./liquid-glass/glass-input";
import { GlassSelect } from "./liquid-glass/glass-select";

interface Props {
  settings: AppSettings;
  vaultStatus: VaultStatus;
  appVersion: string;
  glassSurface: GlassSurface;
  onGlassSurfaceChange: (surface: GlassSurface) => void;
  checkingUpdate: boolean;
  updateResult: UpdateInfo | null;
  onSaveSettings: (settings: AppSettings) => void;
  onCheckUpdate: () => void;
  onVaultStatusChanged: (status: VaultStatus) => void;
  onVaultImported: () => Promise<void>;
  onLockNow: () => void;
  onNotify: (
    type: "info" | "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
}

export const SettingsView: React.FC<Props> = ({
  settings,
  vaultStatus,
  appVersion,
  glassSurface,
  onGlassSurfaceChange,
  checkingUpdate,
  updateResult,
  onSaveSettings,
  onCheckUpdate,
  onVaultStatusChanged,
  onVaultImported,
  onLockNow,
  onNotify,
}) => {
  const [draft, setDraft] = useState<AppSettings>(structuredClone(settings));
  const [newMasterPw, setNewMasterPw] = useState("");
  const [backupPw, setBackupPw] = useState("");

  const handleSetMasterPassword = async (pw: string | null) => {
    try {
      const status = await api.vaultSetMasterPassword(pw);
      onVaultStatusChanged(status);
      setNewMasterPw("");
      onNotify(
        "success",
        pw
          ? "Master password enabled (Argon2id + AES-256-GCM)"
          : "Switched back to automatic local unlock"
      );
    } catch (e) {
      onNotify("error", "Failed to update master password", String(e));
    }
  };

  const handleExportVault = async () => {
    if (!backupPw) {
      onNotify("warning", "Enter a backup password first");
      return;
    }
    const target = await save({
      defaultPath: "nexshell-backup.nexvault",
      filters: [{ name: "NexShell Encrypted Backup", extensions: ["nexvault"] }],
    });
    if (!target) return;
    try {
      await api.vaultExport(backupPw, target);
      onNotify("success", "Encrypted vault backup exported", target);
    } catch (e) {
      onNotify("error", "Export failed", String(e));
    }
  };

  const handleImportVault = async () => {
    if (!backupPw) {
      onNotify("warning", "Enter the backup decryption password first");
      return;
    }
    const source = await open({
      multiple: false,
      filters: [{ name: "NexShell Encrypted Backup", extensions: ["nexvault"] }],
    });
    if (!source || typeof source !== "string") return;
    try {
      await api.vaultImport(source, backupPw);
      await onVaultImported();
      onNotify("success", "Encrypted backup merged into vault");
    } catch (e) {
      onNotify("error", "Import failed", String(e));
    }
  };

  const themeOptions = Object.entries(TERMINAL_THEMES).map(([id, t]) => ({
    value: id,
    label: t.label,
  }));

  const cursorOptions = [
    { value: "bar", label: "Bar" },
    { value: "block", label: "Block" },
    { value: "underline", label: "Underline" },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-6 py-4 nx-header flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">Settings</h1>
          <p className="text-xs text-slate-300/75 mt-0.5">
            Liquid Glass material, terminal preferences, encrypted vault, and GitHub Releases updater
          </p>
        </div>
        <GlassButton
          material="tinted"
          size="md"
          icon={<Save />}
          iconPosition="start"
          onClick={() => onSaveSettings(draft)}
          className="bg-indigo-600 text-white"
        >
          Save Changes
        </GlassButton>
      </div>

      <div className="flex-1 overflow-y-auto p-6 pb-28">
        <div className="space-y-6 max-w-4xl mx-auto text-xs">
          {/* Liquid Glass Material Switcher */}
          <section className="nx-panel rounded-[24px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300">
                  <Droplets className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Liquid Glass Surface
                  </h2>
                  <p className="text-[11px] text-slate-300/75 mt-0.5">
                    Real-time WebGL2 refraction material applied across buttons, dock, tabs, and dialogs
                  </p>
                </div>
              </div>

              <GlassTabs<GlassSurface>
                aria-label="Liquid Glass Surface"
                size="md"
                value={glassSurface}
                onValueChange={onGlassSurfaceChange}
                options={[
                  { value: "hybrid", label: "Hybrid" },
                  { value: "liquid", label: "Liquid" },
                  { value: "frosted", label: "Frosted" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] text-slate-300/80">
              <div
                className={`rounded-2xl p-3 border transition ${
                  glassSurface === "hybrid"
                    ? "bg-indigo-500/15 border-indigo-400/40 text-white"
                    : "bg-white/[0.03] border-white/[0.07]"
                }`}
              >
                <div className="font-semibold text-white">Hybrid (Default)</div>
                <p className="mt-0.5 opacity-80">
                  Frosted glass body paired with a bright pointer-tracking specular rim.
                </p>
              </div>
              <div
                className={`rounded-2xl p-3 border transition ${
                  glassSurface === "liquid"
                    ? "bg-sky-500/15 border-sky-400/40 text-white"
                    : "bg-white/[0.03] border-white/[0.07]"
                }`}
              >
                <div className="font-semibold text-white">Liquid</div>
                <p className="mt-0.5 opacity-80">
                  Crystal-clear optical glass with deep rim refraction and specular edge bend.
                </p>
              </div>
              <div
                className={`rounded-2xl p-3 border transition ${
                  glassSurface === "frosted"
                    ? "bg-purple-500/15 border-purple-400/40 text-white"
                    : "bg-white/[0.03] border-white/[0.07]"
                }`}
              >
                <div className="font-semibold text-white">Frosted</div>
                <p className="mt-0.5 opacity-80">
                  Soft milky translucent glass inspired by visionOS & macOS Sequoia.
                </p>
              </div>
            </div>
          </section>

          {/* Serverless GitHub Releases Auto-Updater */}
          <section className="nx-panel rounded-[24px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Serverless Auto-Updates (GitHub Releases)
                  </h2>
                  <p className="text-[11px] text-slate-300/75 mt-0.5">
                    Checks GitHub Releases directly when online — zero server required.
                    Installed: <span className="font-mono text-white">v{appVersion}</span>
                  </p>
                </div>
              </div>

              <GlassButton
                size="md"
                disabled={checkingUpdate}
                icon={<RefreshCw className={checkingUpdate ? "animate-spin" : ""} />}
                iconPosition="start"
                onClick={() => {
                  onSaveSettings(draft);
                  setTimeout(onCheckUpdate, 150);
                }}
              >
                Check Now
              </GlassButton>
            </div>

            <div className="pt-1">
              <Switch
                size="sm"
                color="#6366f1"
                checked={draft.updater.autoCheck}
                onChange={(checked) =>
                  setDraft({
                    ...draft,
                    updater: { ...draft.updater, autoCheck: checked },
                  })
                }
                label="Automatically check GitHub Releases on launch"
                description="Shows an update banner whenever a newer release is published"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-slate-300 font-medium">GitHub Owner</label>
                <GlassInput
                  size="md"
                  value={draft.updater.githubOwner}
                  onValueChange={(val) =>
                    setDraft({
                      ...draft,
                      updater: { ...draft.updater, githubOwner: val },
                    })
                  }
                  inputClassName="font-mono"
                  className="!w-full"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-slate-300 font-medium">
                  GitHub Repo
                </label>
                <GlassInput
                  size="md"
                  value={draft.updater.githubRepo}
                  onValueChange={(val) =>
                    setDraft({
                      ...draft,
                      updater: { ...draft.updater, githubRepo: val },
                    })
                  }
                  inputClassName="font-mono"
                  className="!w-full"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-slate-300 font-medium">
                Optional GitHub Token (Read-Only PAT for private repositories)
              </label>
              <GlassInput
                size="md"
                type="password"
                value={draft.updater.githubToken || ""}
                onValueChange={(val) =>
                  setDraft({
                    ...draft,
                    updater: { ...draft.updater, githubToken: val || null },
                  })
                }
                placeholder="github_pat_... (stored encrypted in your local vault)"
                inputClassName="font-mono"
                className="!w-full"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <Switch
                size="sm"
                color="#6366f1"
                checked={draft.updater.includePrereleases}
                onChange={(checked) =>
                  setDraft({
                    ...draft,
                    updater: { ...draft.updater, includePrereleases: checked },
                  })
                }
                label="Include pre-releases"
              />

              <div className="flex items-center gap-2">
                <span className="text-slate-300">Check every</span>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={draft.updater.checkIntervalHours}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      updater: {
                        ...draft.updater,
                        checkIntervalHours: parseInt(e.target.value, 10) || 6,
                      },
                    })
                  }
                  className="w-16 px-2.5 py-1.5 rounded-xl nx-field font-mono text-center"
                />
                <span className="text-slate-300">hours</span>
              </div>
            </div>

            {updateResult && (
              <div
                className={`p-3.5 rounded-2xl border text-[11px] ${
                  updateResult.updateAvailable
                    ? "bg-indigo-500/15 border-indigo-400/40 text-indigo-100"
                    : updateResult.error
                    ? "bg-amber-500/15 border-amber-400/40 text-amber-100"
                    : "bg-emerald-500/15 border-emerald-400/40 text-emerald-100"
                }`}
              >
                {updateResult.updateAvailable
                  ? `Update found: v${updateResult.latestVersion} (${updateResult.assetName || "no platform asset"}). Use the banner at the top to install automatically.`
                  : updateResult.error
                  ? updateResult.error
                  : `You are up to date (v${updateResult.currentVersion}).`}
              </div>
            )}
          </section>

          {/* Terminal Preferences */}
          <section className="nx-panel rounded-[24px] p-5 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/35 flex items-center justify-center text-purple-300">
                <Palette className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Terminal & Behavior
                </h2>
                <p className="text-[11px] text-slate-300/75 mt-0.5">
                  Configure xterm.js color scheme, typography, cursor, and SSH telemetry
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
              <GlassSelect
                label="Color Theme"
                options={themeOptions}
                value={draft.terminal.theme}
                onValueChange={(val) => {
                  if (val) {
                    setDraft({
                      ...draft,
                      terminal: { ...draft.terminal, theme: val },
                    });
                  }
                }}
                className="!w-full"
              />

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-white">Font Size</label>
                <GlassInput
                  size="lg"
                  type="number"
                  min={9}
                  max={26}
                  clearable={false}
                  value={String(draft.terminal.fontSize)}
                  onValueChange={(val) =>
                    setDraft({
                      ...draft,
                      terminal: {
                        ...draft.terminal,
                        fontSize: parseInt(val, 10) || 13,
                      },
                    })
                  }
                  inputClassName="font-mono"
                  className="!w-full"
                />
              </div>

              <GlassSelect
                label="Cursor Style"
                options={cursorOptions}
                value={draft.terminal.cursorStyle}
                onValueChange={(val) => {
                  if (val) {
                    setDraft({
                      ...draft,
                      terminal: { ...draft.terminal, cursorStyle: val },
                    });
                  }
                }}
                className="!w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <Switch
                size="sm"
                color="#38bdf8"
                checked={draft.terminal.copyOnSelect}
                onChange={(checked) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, copyOnSelect: checked },
                  })
                }
                label="Copy on select"
              />
              <Switch
                size="sm"
                color="#38bdf8"
                checked={draft.terminal.rightClickPaste}
                onChange={(checked) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, rightClickPaste: checked },
                  })
                }
                label="Right-click paste"
              />
              <Switch
                size="sm"
                color="#6366f1"
                checked={draft.showServerTelemetry}
                onChange={(checked) =>
                  setDraft({ ...draft, showServerTelemetry: checked })
                }
                label="Live server telemetry bar (CPU / RAM / Disk)"
              />
              <Switch
                size="sm"
                color="#10b981"
                checked={draft.verifyHostKeys}
                onChange={(checked) =>
                  setDraft({ ...draft, verifyHostKeys: checked })
                }
                label="Verify SSH host keys (TOFU)"
              />
            </div>
          </section>

          {/* Encrypted Vault & Backup */}
          <section className="nx-panel rounded-[24px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Encrypted Vault (AES-256-GCM + Argon2id)
                  </h2>
                  <p className="text-[11px] text-slate-300/70 font-mono truncate max-w-md mt-0.5">
                    {vaultStatus.vaultPath}
                  </p>
                </div>
              </div>

              {vaultStatus.hasMasterPassword && (
                <GlassButton
                  size="md"
                  icon={<Lock />}
                  iconPosition="start"
                  onClick={onLockNow}
                >
                  Lock Now
                </GlassButton>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex-1 min-w-[220px]">
                <GlassInput
                  size="md"
                  type="password"
                  value={newMasterPw}
                  onValueChange={setNewMasterPw}
                  placeholder={
                    vaultStatus.hasMasterPassword
                      ? "New master password..."
                      : "Set master password to protect vault..."
                  }
                  className="!w-full"
                />
              </div>

              <GlassButton
                material="tinted"
                size="md"
                disabled={!newMasterPw}
                onClick={() => handleSetMasterPassword(newMasterPw)}
                className="bg-emerald-600 text-white"
              >
                {vaultStatus.hasMasterPassword
                  ? "Update Password"
                  : "Enable Master Password"}
              </GlassButton>

              {vaultStatus.hasMasterPassword && (
                <GlassButton
                  size="md"
                  onClick={() => handleSetMasterPassword(null)}
                >
                  Auto-Unlock
                </GlassButton>
              )}
            </div>

            <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center gap-2.5">
              <div className="flex-1 min-w-[220px]">
                <GlassInput
                  size="md"
                  type="password"
                  value={backupPw}
                  onValueChange={setBackupPw}
                  placeholder="Backup encryption / decryption password..."
                  className="!w-full"
                />
              </div>

              <GlassButtonGroup size="md" aria-label="Vault backup actions">
                <GlassButtonGroupItem onClick={handleExportVault}>
                  <Download />
                  Export .nexvault
                </GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem onClick={handleImportVault}>
                  <Upload />
                  Import .nexvault
                </GlassButtonGroupItem>
              </GlassButtonGroup>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
