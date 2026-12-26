import React, { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Download,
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

interface Props {
  settings: AppSettings;
  vaultStatus: VaultStatus;
  appVersion: string;
  checkingUpdate: boolean;
  updateResult: UpdateInfo | null;
  onSaveSettings: (settings: AppSettings) => void;
  onCheckUpdate: () => void;
  onVaultStatusChanged: (status: VaultStatus) => void;
  onVaultImported: () => Promise<void>;
  onLockNow: () => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
}

export const SettingsView: React.FC<Props> = ({
  settings,
  vaultStatus,
  appVersion,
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
          : "Switched back to OS Keychain auto-unlock"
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

  return (
    <div className="h-full flex flex-col bg-[#0b0e14] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-800/80 bg-[#0d111a]/70 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">Settings</h1>
          <p className="text-xs text-slate-400">
            Terminal appearance, security vault, and serverless GitHub Releases auto-updater
          </p>
        </div>
        <button
          onClick={() => onSaveSettings(draft)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20"
        >
          <Save className="w-3.5 h-3.5" /> Save Changes
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-4xl text-xs">
        {/* Serverless GitHub Releases Auto-Updater */}
        <section className="bg-[#111622] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-indigo-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Serverless Auto-Updates (GitHub Releases)
                </h2>
                <p className="text-[11px] text-slate-400">
                  No backend server needed — checks GitHub Releases directly when online.
                  Current version: <span className="font-mono text-white">v{appVersion}</span>
                </p>
              </div>
            </div>
            <button
              disabled={checkingUpdate}
              onClick={() => {
                onSaveSettings(draft);
                setTimeout(onCheckUpdate, 150);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
              Check Now
            </button>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.updater.autoCheck}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  updater: { ...draft.updater, autoCheck: e.target.checked },
                })
              }
              className="accent-indigo-500"
            />
            <span className="text-slate-200">
              Automatically check GitHub Releases on launch and show update banner when a newer version is available
            </span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">GitHub Owner</label>
              <input
                value={draft.updater.githubOwner}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    updater: { ...draft.updater, githubOwner: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">
                GitHub Repo (private or separate public releases repo)
              </label>
              <input
                value={draft.updater.githubRepo}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    updater: { ...draft.updater, githubRepo: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              Optional GitHub Token (Read-Only Fine-Grained PAT — required only for private repos)
            </label>
            <input
              type="password"
              value={draft.updater.githubToken || ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  updater: {
                    ...draft.updater,
                    githubToken: e.target.value || null,
                  },
                })
              }
              placeholder="github_pat_... (stored encrypted in your local vault)"
              className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
            />
          </div>

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={draft.updater.includePrereleases}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    updater: {
                      ...draft.updater,
                      includePrereleases: e.target.checked,
                    },
                  })
                }
                className="accent-indigo-500"
              />
              Include pre-releases
            </label>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Check every</span>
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
                className="w-16 px-2 py-1 rounded bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
              <span className="text-slate-400">hours</span>
            </div>
          </div>

          {updateResult && (
            <div
              className={`p-3 rounded-xl border text-[11px] ${
                updateResult.updateAvailable
                  ? "bg-indigo-500/10 border-indigo-500/40 text-indigo-200"
                  : updateResult.error
                  ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
                  : "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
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
        <section className="bg-[#111622] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Terminal & Appearance</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Color Theme</label>
              <select
                value={draft.terminal.theme}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, theme: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
              >
                {Object.entries(TERMINAL_THEMES).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Font Size</label>
              <input
                type="number"
                min={9}
                max={26}
                value={draft.terminal.fontSize}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    terminal: {
                      ...draft.terminal,
                      fontSize: parseInt(e.target.value, 10) || 13,
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Cursor Style</label>
              <select
                value={draft.terminal.cursorStyle}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, cursorStyle: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
              >
                <option value="bar">Bar</option>
                <option value="block">Block</option>
                <option value="underline">Underline</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={draft.terminal.copyOnSelect}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, copyOnSelect: e.target.checked },
                  })
                }
                className="accent-indigo-500"
              />
              Copy on select
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={draft.terminal.rightClickPaste}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    terminal: { ...draft.terminal, rightClickPaste: e.target.checked },
                  })
                }
                className="accent-indigo-500"
              />
              Right-click paste
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={draft.showServerTelemetry}
                onChange={(e) =>
                  setDraft({ ...draft, showServerTelemetry: e.target.checked })
                }
                className="accent-indigo-500"
              />
              Show live server telemetry bar (CPU/RAM/Disk)
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={draft.verifyHostKeys}
                onChange={(e) =>
                  setDraft({ ...draft, verifyHostKeys: e.target.checked })
                }
                className="accent-indigo-500"
              />
              Verify SSH host keys (TOFU)
            </label>
          </div>
        </section>

        {/* Encrypted Vault & Backup */}
        <section className="bg-[#111622] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Encrypted Vault (AES-256-GCM + Argon2id)
                </h2>
                <p className="text-[11px] text-slate-400 font-mono truncate max-w-md">
                  {vaultStatus.vaultPath}
                </p>
              </div>
            </div>
            {vaultStatus.hasMasterPassword && (
              <button
                onClick={onLockNow}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300"
              >
                <Lock className="w-3.5 h-3.5" /> Lock Now
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={newMasterPw}
              onChange={(e) => setNewMasterPw(e.target.value)}
              placeholder={
                vaultStatus.hasMasterPassword
                  ? "New master password..."
                  : "Set master password to protect vault..."
              }
              className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
            />
            <button
              disabled={!newMasterPw}
              onClick={() => handleSetMasterPassword(newMasterPw)}
              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold"
            >
              {vaultStatus.hasMasterPassword ? "Update Password" : "Enable Master Password"}
            </button>
            {vaultStatus.hasMasterPassword && (
              <button
                onClick={() => handleSetMasterPassword(null)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                Use OS Keychain
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={backupPw}
              onChange={(e) => setBackupPw(e.target.value)}
              placeholder="Backup encryption / decryption password..."
              className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
            />
            <button
              onClick={handleExportVault}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <Download className="w-3.5 h-3.5" /> Export .nexvault
            </button>
            <button
              onClick={handleImportVault}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <Upload className="w-3.5 h-3.5" /> Import .nexvault
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
