import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  FolderOpen,
  KeyRound,
  Monitor,
  Server,
  Shield,
  Terminal,
  X,
} from "lucide-react";
import type {
  AuthMethod,
  HostEntry,
  IdentityEntry,
  Protocol,
  SshKeyEntry,
} from "../types";

interface Props {
  initial: HostEntry;
  allHosts: HostEntry[];
  sshKeys: SshKeyEntry[];
  identities: IdentityEntry[];
  onSave: (host: HostEntry) => void;
  onClose: () => void;
}

const ACCENT_COLORS = [
  "#38bdf8",
  "#818cf8",
  "#a855f7",
  "#34d399",
  "#fbbf24",
  "#fb7185",
  "#2dd4bf",
  "#f97316",
];

export const HostModal: React.FC<Props> = ({
  initial,
  allHosts,
  sshKeys,
  identities,
  onSave,
  onClose,
}) => {
  const [host, setHost] = useState<HostEntry>(structuredClone(initial));
  const [tagsText, setTagsText] = useState(initial.tags.join(", "));
  const [section, setSection] = useState<"general" | "advanced">("general");

  const setProtocol = (protocol: Protocol) => {
    setHost((prev) => ({
      ...prev,
      protocol,
      port:
        protocol === "rdp" && prev.port === 22
          ? 3389
          : protocol === "ssh" && prev.port === 3389
          ? 22
          : prev.port,
      username:
        protocol === "rdp" && prev.username === "root"
          ? "Administrator"
          : protocol === "ssh" && prev.username === "Administrator"
          ? "root"
          : prev.username,
      color:
        protocol === "rdp" && prev.color === "#38bdf8"
          ? "#a855f7"
          : protocol === "ssh" && prev.color === "#a855f7"
          ? "#38bdf8"
          : prev.color,
    }));
  };

  const handleBrowseKey = async () => {
    const picked = await open({ multiple: false });
    if (picked && typeof picked === "string") {
      setHost((prev) => ({
        ...prev,
        authMethod: "private_key",
        keyId: null,
        keyPath: picked,
      }));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.hostname.trim()) return;
    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    onSave({
      ...host,
      name: host.name.trim() || host.hostname.trim(),
      hostname: host.hostname.trim(),
      group: host.group.trim() || "General",
      tags,
    });
  };

  const sshJumpCandidates = allHosts.filter(
    (h) => h.protocol === "ssh" && h.id !== host.id
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-[#111622] border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#151c2c] border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{
                backgroundColor: `${host.color || "#38bdf8"}22`,
                color: host.color || "#38bdf8",
              }}
            >
              {host.protocol === "rdp" ? (
                <Monitor className="w-4 h-4" />
              ) : (
                <Terminal className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {host.id ? "Edit Host" : "New Connection"}
              </h2>
              <p className="text-[11px] text-slate-400">
                Encrypted locally with AES-256-GCM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Protocol Switcher + Section Tabs */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2 border-b border-slate-800/70 gap-3">
          <div className="inline-flex rounded-lg bg-[#0b0e14] p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => setProtocol("ssh")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                host.protocol === "ssh"
                  ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Terminal className="w-3.5 h-3.5" /> SSH / SFTP
            </button>
            <button
              type="button"
              onClick={() => setProtocol("rdp")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                host.protocol === "rdp"
                  ? "bg-purple-500/20 text-purple-300 border border-purple-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Monitor className="w-3.5 h-3.5" /> RDP Desktop
            </button>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setSection("general")}
              className={`px-3 py-1.5 rounded-lg transition ${
                section === "general"
                  ? "bg-slate-800 text-white font-medium"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Connection
            </button>
            <button
              type="button"
              onClick={() => setSection("advanced")}
              className={`px-3 py-1.5 rounded-lg transition ${
                section === "advanced"
                  ? "bg-slate-800 text-white font-medium"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {host.protocol === "ssh" ? "SSH & Jump Host" : "Display & Security"}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {section === "general" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Display Label</label>
                  <input
                    value={host.name}
                    onChange={(e) => setHost({ ...host, name: e.target.value })}
                    placeholder="e.g. Production API / Windows DC"
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Group / Folder</label>
                  <input
                    value={host.group}
                    onChange={(e) => setHost({ ...host, group: e.target.value })}
                    placeholder="General, Production, Homelab..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-slate-400 mb-1">Hostname or IP *</label>
                  <input
                    required
                    value={host.hostname}
                    onChange={(e) => setHost({ ...host, hostname: e.target.value })}
                    placeholder="192.168.1.50 or server.example.com"
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Port</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={host.port}
                    onChange={(e) =>
                      setHost({ ...host, port: parseInt(e.target.value, 10) || 22 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Reusable Identity selector */}
              {identities.length > 0 && (
                <div>
                  <label className="block text-slate-400 mb-1">
                    Linked Identity (Optional)
                  </label>
                  <select
                    value={host.identityId || ""}
                    onChange={(e) =>
                      setHost({ ...host, identityId: e.target.value || null })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">— Custom credentials below —</option>
                    {identities.map((id) => (
                      <option key={id.id} value={id.id}>
                        {id.name} ({id.username})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Username</label>
                  <input
                    value={host.username}
                    onChange={(e) => setHost({ ...host, username: e.target.value })}
                    placeholder={host.protocol === "rdp" ? "Administrator" : "root"}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
                {host.protocol === "ssh" ? (
                  <div>
                    <label className="block text-slate-400 mb-1">Auth Method</label>
                    <select
                      value={host.authMethod}
                      onChange={(e) =>
                        setHost({ ...host, authMethod: e.target.value as AuthMethod })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="password">Password</option>
                      <option value="private_key">SSH Private Key</option>
                      <option value="agent">OS SSH Agent</option>
                      <option value="keyboard_interactive">Keyboard-Interactive</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Windows Domain (Optional)
                    </label>
                    <input
                      value={host.rdpOptions.domain || ""}
                      onChange={(e) =>
                        setHost({
                          ...host,
                          rdpOptions: { ...host.rdpOptions, domain: e.target.value },
                        })
                      }
                      placeholder="CORP or WORKGROUP"
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              {(host.protocol === "rdp" ||
                host.authMethod === "password" ||
                host.authMethod === "keyboard_interactive") && (
                <div>
                  <label className="block text-slate-400 mb-1">Password</label>
                  <input
                    type="password"
                    value={host.password || ""}
                    onChange={(e) => setHost({ ...host, password: e.target.value })}
                    placeholder="Stored encrypted in vault"
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {host.protocol === "ssh" && host.authMethod === "private_key" && (
                <div className="space-y-3 p-3 rounded-xl bg-[#0d121d] border border-slate-800">
                  <div className="flex items-center gap-1.5 text-sky-400 font-medium">
                    <KeyRound className="w-3.5 h-3.5" /> SSH Key Selection
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Vault SSH Key</label>
                    <select
                      value={host.keyId || ""}
                      onChange={(e) =>
                        setHost({
                          ...host,
                          keyId: e.target.value || null,
                          keyPath: e.target.value ? null : host.keyPath,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">— Or choose a local key file path below —</option>
                      {sshKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.name} ({k.algorithm})
                        </option>
                      ))}
                    </select>
                  </div>
                  {!host.keyId && (
                    <div className="flex gap-2">
                      <input
                        value={host.keyPath || ""}
                        onChange={(e) => setHost({ ...host, keyPath: e.target.value })}
                        placeholder="~/.ssh/id_ed25519"
                        className="flex-1 px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleBrowseKey}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        <FolderOpen className="w-3.5 h-3.5" /> Browse
                      </button>
                    </div>
                  )}
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Key Passphrase (If encrypted)
                    </label>
                    <input
                      type="password"
                      value={host.keyPassphrase || ""}
                      onChange={(e) =>
                        setHost({ ...host, keyPassphrase: e.target.value })
                      }
                      placeholder="Optional"
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-slate-400 mb-1">Tags (comma-separated)</label>
                  <input
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="prod, aws, ubuntu"
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1.5">Accent Badge</label>
                  <div className="flex items-center gap-2">
                    {ACCENT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setHost({ ...host, color: c })}
                        className={`w-6 h-6 rounded-full transition transform ${
                          host.color === c
                            ? "ring-2 ring-white scale-110"
                            : "opacity-70 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : host.protocol === "ssh" ? (
            <div className="space-y-4">
              <div>
                <label className="block text-slate-400 mb-1">
                  ProxyJump / Bastion Host
                </label>
                <select
                  value={host.sshOptions.jumpHostId || ""}
                  onChange={(e) =>
                    setHost({
                      ...host,
                      sshOptions: {
                        ...host.sshOptions,
                        jumpHostId: e.target.value || null,
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Direct Connection (No Jump Host)</option>
                  {sshJumpCandidates.map((jh) => (
                    <option key={jh.id} value={jh.id}>
                      {jh.name} ({jh.username}@{jh.hostname}:{jh.port})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Keepalive Interval (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={host.sshOptions.keepaliveSecs}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        sshOptions: {
                          ...host.sshOptions,
                          keepaliveSecs: parseInt(e.target.value, 10) || 0,
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">TERM Type</label>
                  <input
                    value={host.sshOptions.termType}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        sshOptions: { ...host.sshOptions, termType: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">
                  Startup Command (runs automatically on login)
                </label>
                <input
                  value={host.sshOptions.startupCommand || ""}
                  onChange={(e) =>
                    setHost({
                      ...host,
                      sshOptions: { ...host.sshOptions, startupCommand: e.target.value },
                    })
                  }
                  placeholder="e.g. cd /var/www && tmux attach || tmux"
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Notes</label>
                <textarea
                  rows={3}
                  value={host.notes}
                  onChange={(e) => setHost({ ...host, notes: e.target.value })}
                  placeholder="Optional operational notes..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 resize-none"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Desktop Width</label>
                  <input
                    type="number"
                    min={640}
                    max={3840}
                    value={host.rdpOptions.width}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: {
                          ...host.rdpOptions,
                          width: parseInt(e.target.value, 10) || 1280,
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Desktop Height</label>
                  <input
                    type="number"
                    min={480}
                    max={2160}
                    value={host.rdpOptions.height}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: {
                          ...host.rdpOptions,
                          height: parseInt(e.target.value, 10) || 800,
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Color Depth</label>
                  <select
                    value={host.rdpOptions.colorDepth}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: {
                          ...host.rdpOptions,
                          colorDepth: parseInt(e.target.value, 10),
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100"
                  >
                    <option value={32}>32-bit True Color</option>
                    <option value={24}>24-bit Color</option>
                    <option value={16}>16-bit High Color</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 p-3 rounded-xl bg-[#0d121d] border border-slate-800">
                <div className="flex items-center gap-1.5 text-purple-400 font-medium mb-1">
                  <Shield className="w-3.5 h-3.5" /> IronRDP Protocol Options
                </div>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={host.rdpOptions.enableNla}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: { ...host.rdpOptions, enableNla: e.target.checked },
                      })
                    }
                    className="accent-purple-500"
                  />
                  <span className="text-slate-200">
                    Enable Network Level Authentication (CredSSP / NLA)
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={host.rdpOptions.ignoreCertificate}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: {
                          ...host.rdpOptions,
                          ignoreCertificate: e.target.checked,
                        },
                      })
                    }
                    className="accent-purple-500"
                  />
                  <span className="text-slate-200">
                    Accept self-signed RDP TLS certificates
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={host.rdpOptions.dynamicResize}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        rdpOptions: {
                          ...host.rdpOptions,
                          dynamicResize: e.target.checked,
                        },
                      })
                    }
                    className="accent-purple-500"
                  />
                  <span className="text-slate-200">
                    Enable Dynamic Resolution Resize (MS-RDPEDISP)
                  </span>
                </label>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Notes</label>
                <textarea
                  rows={3}
                  value={host.notes}
                  onChange={(e) => setHost({ ...host, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700/80 text-slate-100 resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#151c2c] border-t border-slate-800">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={host.favorite}
              onChange={(e) => setHost({ ...host, favorite: e.target.checked })}
              className="accent-amber-400"
            />
            Pin to Favorites
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20"
            >
              <Server className="w-3.5 h-3.5" />
              Save Host
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
