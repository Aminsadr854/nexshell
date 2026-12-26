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
import { GlassButton, GlassCard, GlassTabs } from "./liquid-glass";
import { Switch } from "./liquid-glass/controls/Switch";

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
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
    >
      <GlassCard
        surface="liquid"
        blur={12}
        tint={0.74}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-[32px] p-0 flex flex-col max-h-[90vh] overflow-hidden"
      >
        <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh]">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center"
                style={{
                  backgroundColor: `${host.color || "#38bdf8"}25`,
                  border: `1px solid ${host.color || "#38bdf8"}55`,
                  color: host.color || "#38bdf8",
                }}
              >
                {host.protocol === "rdp" ? (
                  <Monitor className="w-5 h-5" />
                ) : (
                  <Terminal className="w-5 h-5" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {host.id ? "Edit Host" : "New Connection"}
                </h2>
                <p className="text-[11px] text-slate-300/75">
                  Encrypted locally with AES-256-GCM
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Protocol Switcher + Section Tabs */}
          <div className="flex flex-wrap items-center justify-between px-6 py-3 border-b border-white/10 gap-3 shrink-0">
            <GlassTabs<Protocol>
              aria-label="Connection protocol"
              size="sm"
              value={host.protocol}
              onValueChange={setProtocol}
              options={[
                { value: "ssh", label: "SSH / SFTP", icon: <Terminal /> },
                { value: "rdp", label: "RDP Desktop", icon: <Monitor /> },
              ]}
            />

            <GlassTabs<"general" | "advanced">
              aria-label="Host configuration section"
              size="sm"
              value={section}
              onValueChange={setSection}
              options={[
                { value: "general", label: "Connection" },
                {
                  value: "advanced",
                  label:
                    host.protocol === "ssh"
                      ? "SSH & Jump Host"
                      : "Display & Security",
                },
              ]}
            />
          </div>

          {/* Body */}
          <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1 min-h-0">
            {section === "general" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Display Label
                    </label>
                    <input
                      value={host.name}
                      onChange={(e) => setHost({ ...host, name: e.target.value })}
                      placeholder="e.g. Production API / Windows DC"
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Group / Folder
                    </label>
                    <input
                      value={host.group}
                      onChange={(e) => setHost({ ...host, group: e.target.value })}
                      placeholder="General, Production, Homelab..."
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                  <div className="sm:col-span-3">
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Hostname or IP *
                    </label>
                    <input
                      required
                      value={host.hostname}
                      onChange={(e) => setHost({ ...host, hostname: e.target.value })}
                      placeholder="192.168.1.50 or server.example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Port
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={host.port}
                      onChange={(e) =>
                        setHost({ ...host, port: parseInt(e.target.value, 10) || 22 })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                </div>

                {/* Reusable Identity selector */}
                {identities.length > 0 && (
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Linked Identity (Optional)
                    </label>
                    <select
                      value={host.identityId || ""}
                      onChange={(e) =>
                        setHost({ ...host, identityId: e.target.value || null })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Username
                    </label>
                    <input
                      value={host.username}
                      onChange={(e) => setHost({ ...host, username: e.target.value })}
                      placeholder={host.protocol === "rdp" ? "Administrator" : "root"}
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  {host.protocol === "ssh" ? (
                    <div>
                      <label className="block text-slate-300 mb-1.5 font-medium">
                        Auth Method
                      </label>
                      <select
                        value={host.authMethod}
                        onChange={(e) =>
                          setHost({ ...host, authMethod: e.target.value as AuthMethod })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                      >
                        <option value="password">Password</option>
                        <option value="private_key">SSH Private Key</option>
                        <option value="agent">OS SSH Agent</option>
                        <option value="keyboard_interactive">Keyboard-Interactive</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-slate-300 mb-1.5 font-medium">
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
                        className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                      />
                    </div>
                  )}
                </div>

                {(host.protocol === "rdp" ||
                  host.authMethod === "password" ||
                  host.authMethod === "keyboard_interactive") && (
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Password
                    </label>
                    <input
                      type="password"
                      value={host.password || ""}
                      onChange={(e) => setHost({ ...host, password: e.target.value })}
                      placeholder="Stored encrypted in vault"
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                )}

                {host.protocol === "ssh" && host.authMethod === "private_key" && (
                  <div className="space-y-3 p-4 rounded-2xl bg-black/35 border border-white/10">
                    <div className="flex items-center gap-1.5 text-sky-300 font-semibold">
                      <KeyRound className="w-3.5 h-3.5" /> SSH Key Selection
                    </div>
                    <div>
                      <label className="block text-slate-300 mb-1.5">
                        Vault SSH Key
                      </label>
                      <select
                        value={host.keyId || ""}
                        onChange={(e) =>
                          setHost({
                            ...host,
                            keyId: e.target.value || null,
                            keyPath: e.target.value ? null : host.keyPath,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl nx-field"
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
                      <div className="flex gap-2.5 items-center">
                        <input
                          value={host.keyPath || ""}
                          onChange={(e) => setHost({ ...host, keyPath: e.target.value })}
                          placeholder="~/.ssh/id_ed25519"
                          className="flex-1 px-3.5 py-2.5 rounded-xl nx-field font-mono"
                        />
                        <GlassButton
                          size="sm"
                          icon={<FolderOpen />}
                          iconPosition="start"
                          onClick={handleBrowseKey}
                        >
                          Browse
                        </GlassButton>
                      </div>
                    )}
                    <div>
                      <label className="block text-slate-300 mb-1.5">
                        Key Passphrase (If encrypted)
                      </label>
                      <input
                        type="password"
                        value={host.keyPassphrase || ""}
                        onChange={(e) =>
                          setHost({ ...host, keyPassphrase: e.target.value })
                        }
                        placeholder="Optional"
                        className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Tags (comma-separated)
                    </label>
                    <input
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="prod, aws, ubuntu"
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-2 font-medium">
                      Accent Color
                    </label>
                    <div className="flex items-center gap-2">
                      {ACCENT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setHost({ ...host, color: c })}
                          className={`w-6 h-6 rounded-full transition transform cursor-pointer ${
                            host.color === c
                              ? "ring-2 ring-white scale-115"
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
                  <label className="block text-slate-300 mb-1.5 font-medium">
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
                    className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                  >
                    <option value="">Direct Connection (No Jump Host)</option>
                    {sshJumpCandidates.map((jh) => (
                      <option key={jh.id} value={jh.id}>
                        {jh.name} ({jh.username}@{jh.hostname}:{jh.port})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Keepalive Interval (sec)
                    </label>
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
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      TERM Type
                    </label>
                    <input
                      value={host.sshOptions.termType}
                      onChange={(e) =>
                        setHost({
                          ...host,
                          sshOptions: { ...host.sshOptions, termType: e.target.value },
                        })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1.5 font-medium">
                    Startup Command (runs automatically on login)
                  </label>
                  <input
                    value={host.sshOptions.startupCommand || ""}
                    onChange={(e) =>
                      setHost({
                        ...host,
                        sshOptions: {
                          ...host.sshOptions,
                          startupCommand: e.target.value,
                        },
                      })
                    }
                    placeholder="e.g. cd /var/www && tmux attach || tmux"
                    className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1.5 font-medium">
                    Notes
                  </label>
                  <textarea
                    rows={3}
                    value={host.notes}
                    onChange={(e) => setHost({ ...host, notes: e.target.value })}
                    placeholder="Optional operational notes..."
                    className="w-full px-3.5 py-2.5 rounded-xl nx-field resize-none"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Desktop Width
                    </label>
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
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Desktop Height
                    </label>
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
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1.5 font-medium">
                      Color Depth
                    </label>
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
                      className="w-full px-3.5 py-2.5 rounded-xl nx-field"
                    >
                      <option value={32}>32-bit True Color</option>
                      <option value={24}>24-bit Color</option>
                      <option value={16}>16-bit High Color</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-3 p-4 rounded-2xl bg-black/35 border border-white/10">
                  <div className="flex items-center gap-1.5 text-purple-300 font-semibold">
                    <Shield className="w-3.5 h-3.5" /> IronRDP Protocol Options
                  </div>
                  <Switch
                    size="sm"
                    color="#a855f7"
                    checked={host.rdpOptions.enableNla}
                    onChange={(checked) =>
                      setHost({
                        ...host,
                        rdpOptions: { ...host.rdpOptions, enableNla: checked },
                      })
                    }
                    label="Network Level Authentication (CredSSP / NLA)"
                  />
                  <Switch
                    size="sm"
                    color="#a855f7"
                    checked={host.rdpOptions.ignoreCertificate}
                    onChange={(checked) =>
                      setHost({
                        ...host,
                        rdpOptions: { ...host.rdpOptions, ignoreCertificate: checked },
                      })
                    }
                    label="Accept self-signed RDP TLS certificates"
                  />
                  <Switch
                    size="sm"
                    color="#a855f7"
                    checked={host.rdpOptions.dynamicResize}
                    onChange={(checked) =>
                      setHost({
                        ...host,
                        rdpOptions: { ...host.rdpOptions, dynamicResize: checked },
                      })
                    }
                    label="Dynamic Resolution Resize (MS-RDPEDISP)"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1.5 font-medium">
                    Notes
                  </label>
                  <textarea
                    rows={3}
                    value={host.notes}
                    onChange={(e) => setHost({ ...host, notes: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl nx-field resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-6 py-4 border-t border-white/10 shrink-0 gap-3 flex-wrap">
            <Switch
              size="sm"
              color="#f59e0b"
              checked={host.favorite}
              onChange={(checked) => setHost({ ...host, favorite: checked })}
              label="Pin to Favorites"
            />
            <div className="flex items-center gap-2.5">
              <GlassButton size="md" onClick={onClose}>
                Cancel
              </GlassButton>
              <GlassButton
                type="submit"
                material="tinted"
                size="md"
                icon={<Server />}
                iconPosition="start"
                className="bg-indigo-600 text-white"
              >
                Save Host
              </GlassButton>
            </div>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};
