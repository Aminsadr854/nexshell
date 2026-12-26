import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Copy,
  KeyRound,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  AuthMethod,
  HostEntry,
  IdentityEntry,
  KnownHostEntry,
  SshKeyEntry,
} from "../types";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassTabs,
} from "./liquid-glass";
import { GlassSelect } from "./liquid-glass/glass-select";

interface Props {
  sshKeys: SshKeyEntry[];
  identities: IdentityEntry[];
  knownHosts: KnownHostEntry[];
  hosts: HostEntry[];
  onVaultUpdated: () => Promise<void>;
  onSaveIdentity: (identity: IdentityEntry) => void;
  onDeleteIdentity: (id: string) => void;
  onDeleteKey: (id: string) => void;
  onDeleteKnownHost: (id: string) => void;
  onNotify: (
    type: "info" | "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
}

export const KeysView: React.FC<Props> = ({
  sshKeys,
  identities,
  knownHosts,
  hosts,
  onVaultUpdated,
  onSaveIdentity,
  onDeleteIdentity,
  onDeleteKey,
  onDeleteKnownHost,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<"keys" | "identities" | "known_hosts">("keys");
  const [showGen, setShowGen] = useState(false);
  const [genName, setGenName] = useState("My Ed25519 Key");
  const [genAlgo, setGenAlgo] = useState("ed25519");
  const [genPass, setGenPass] = useState("");

  const [deployKey, setDeployKey] = useState<SshKeyEntry | null>(null);
  const [deployHostId, setDeployHostId] = useState("");

  const [editingIdent, setEditingIdent] = useState<IdentityEntry | null>(null);

  const sshHosts = hosts.filter((h) => h.protocol === "ssh");

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.generateSshKey(genName.trim() || "SSH Key", genAlgo, genPass || null);
      await onVaultUpdated();
      setShowGen(false);
      setGenPass("");
      onNotify("success", "SSH Key Pair generated", genAlgo);
    } catch (err) {
      onNotify("error", "Key generation failed", String(err));
    }
  };

  const handleImportKeyFile = async () => {
    try {
      const picked = await open({ multiple: false });
      if (!picked || typeof picked !== "string") return;
      await api.importSshKey({ path: picked });
      await onVaultUpdated();
      onNotify("success", "SSH Key imported into vault");
    } catch (err) {
      onNotify("error", "Import failed", String(err));
    }
  };

  const handleDeploy = async () => {
    if (!deployKey || !deployHostId) return;
    const host = hosts.find((h) => h.id === deployHostId);
    if (!host) return;
    try {
      await api.sshDeployKey(host, deployKey.publicKey);
      onNotify("success", "Public key deployed", `Added to ${host.name}`);
      setDeployKey(null);
    } catch (err) {
      onNotify("error", "Deploy failed", String(err));
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-6 py-4 nx-header flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            SSH Keys, Identities & Trust Store
          </h1>
          <p className="text-xs text-slate-300/75 mt-0.5">
            Generate Ed25519/ECDSA/RSA keys, deploy authorized_keys, and manage reusable credentials
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <GlassButton
            size="md"
            icon={<Upload />}
            iconPosition="start"
            onClick={handleImportKeyFile}
          >
            Import Key
          </GlassButton>
          <GlassButton
            material="tinted"
            size="md"
            icon={<Plus />}
            iconPosition="start"
            onClick={() => setShowGen(true)}
            className="bg-indigo-600 text-white"
          >
            Generate Key
          </GlassButton>
        </div>
      </div>

      {/* Traveling-Lens Sub-Tabs */}
      <div className="px-6 py-3 border-b border-white/[0.07] bg-black/15 flex items-center justify-between gap-3 flex-wrap shrink-0">
        <GlassTabs<"keys" | "identities" | "known_hosts">
          aria-label="Key store sections"
          size="md"
          value={subTab}
          onValueChange={setSubTab}
          options={[
            {
              value: "keys",
              label: `SSH Keys (${sshKeys.length})`,
              icon: <KeyRound />,
            },
            {
              value: "identities",
              label: `Identities (${identities.length})`,
              icon: <UserCheck />,
            },
            {
              value: "known_hosts",
              label: `Known Hosts (${knownHosts.length})`,
              icon: <ShieldCheck />,
            },
          ]}
        />

        {subTab === "identities" && (
          <GlassButton
            size="md"
            icon={<Plus />}
            iconPosition="start"
            onClick={() =>
              setEditingIdent({
                id: "",
                name: "",
                username: "root",
                authMethod: "password",
                password: "",
                keyId: null,
                domain: "",
                createdAt: new Date().toISOString(),
              })
            }
          >
            New Identity
          </GlassButton>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6 pb-28">
        {subTab === "keys" && (
          <div className="space-y-3">
            {sshKeys.length === 0 ? (
              <div className="flex justify-center py-12">
                <GlassCard className="w-full max-w-md rounded-[30px] p-8 text-center">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300 mb-3">
                    <KeyRound className="w-7 h-7" />
                  </div>
                  <h2 className="text-sm font-semibold text-white">No SSH keys in vault</h2>
                  <p className="text-xs text-slate-300/80 mt-1">
                    Generate an Ed25519 key pair or import an existing private key.
                  </p>
                </GlassCard>
              </div>
            ) : (
              sshKeys.map((k) => (
                <div
                  key={k.id}
                  className="nx-panel nx-panel-hover rounded-[24px] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{k.name}</h3>
                        <span className="px-2 py-0.5 rounded-full bg-sky-400/20 border border-sky-400/30 text-sky-200 text-[10px] font-mono">
                          {k.algorithm}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 mt-1">
                        {k.fingerprint}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <GlassButton
                        material="tinted"
                        size="sm"
                        icon={<Send />}
                        iconPosition="start"
                        onClick={() => {
                          setDeployKey(k);
                          setDeployHostId(sshHosts[0]?.id || "");
                        }}
                        className="bg-indigo-600 text-white"
                      >
                        Deploy
                      </GlassButton>
                      <GlassButtonGroup size="sm" aria-label={`Key ${k.name} actions`}>
                        <GlassButtonGroupItem
                          onClick={() => {
                            writeText(k.publicKey)
                              .then(() => onNotify("success", "Public key copied"))
                              .catch(() => {});
                          }}
                        >
                          <Copy />
                          Copy Pub
                        </GlassButtonGroupItem>
                        <GlassButtonGroupSeparator />
                        <GlassButtonGroupItem
                          aria-label="Delete key"
                          onClick={() => onDeleteKey(k.id)}
                          className="text-rose-300"
                        >
                          <Trash2 />
                        </GlassButtonGroupItem>
                      </GlassButtonGroup>
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-black/40 border border-white/[0.08] font-mono text-[10px] text-slate-300/80 break-all">
                    {k.publicKey}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "identities" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {identities.length === 0 ? (
              <div className="md:col-span-2 flex justify-center py-12">
                <GlassCard className="w-full max-w-md rounded-[30px] p-8 text-center">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 mb-3">
                    <UserCheck className="w-7 h-7" />
                  </div>
                  <h2 className="text-sm font-semibold text-white">No identities yet</h2>
                  <p className="text-xs text-slate-300/80 mt-1">
                    Save reusable SSH/RDP credentials to share across multiple hosts.
                  </p>
                </GlassCard>
              </div>
            ) : (
              identities.map((id) => (
                <div
                  key={id.id}
                  className="nx-panel nx-panel-hover rounded-[24px] p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">{id.name}</div>
                    <div className="text-xs font-mono text-slate-300/75 mt-0.5">
                      {id.domain ? `${id.domain}\\` : ""}
                      {id.username} • {id.authMethod}
                    </div>
                  </div>
                  <GlassButton
                    size="sm"
                    icon={<Trash2 />}
                    aria-label={`Delete ${id.name}`}
                    onClick={() => onDeleteIdentity(id.id)}
                    className="w-8 !px-0 text-rose-300"
                  />
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "known_hosts" && (
          <div className="space-y-2.5">
            {knownHosts.length === 0 ? (
              <div className="flex justify-center py-12">
                <GlassCard className="w-full max-w-md rounded-[30px] p-8 text-center">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300 mb-3">
                    <ShieldCheck className="w-7 h-7" />
                  </div>
                  <h2 className="text-sm font-semibold text-white">
                    No trusted host fingerprints yet
                  </h2>
                  <p className="text-xs text-slate-300/80 mt-1">
                    Verified SSH server fingerprints appear here automatically on first connection.
                  </p>
                </GlassCard>
              </div>
            ) : (
              knownHosts.map((kh) => (
                <div
                  key={kh.id}
                  className="nx-panel rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-white">
                      {kh.hostPort}{" "}
                      <span className="text-slate-400 font-normal">({kh.algorithm})</span>
                    </div>
                    <div className="font-mono text-[11px] text-sky-300 truncate mt-0.5">
                      {kh.fingerprint}
                    </div>
                  </div>
                  <GlassButton
                    size="sm"
                    icon={<Trash2 />}
                    aria-label={`Remove ${kh.hostPort}`}
                    onClick={() => onDeleteKnownHost(kh.id)}
                    className="w-8 !px-0 text-rose-300 shrink-0"
                  />
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Generate Key Modal */}
      {showGen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <GlassCard
            surface="liquid"
            blur={12}
            tint={0.72}
            className="w-full max-w-md rounded-[32px] p-0 overflow-visible"
          >
            <form onSubmit={handleGenerate} className="text-xs">
              <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
                <h3 className="text-sm font-semibold text-white">Generate SSH Key Pair</h3>
                <button
                  type="button"
                  onClick={() => setShowGen(false)}
                  className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-medium">Key Name</label>
                  <input
                    value={genName}
                    onChange={(e) => setGenName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl nx-field"
                  />
                </div>

                <GlassSelect
                  label="Algorithm"
                  value={genAlgo}
                  onValueChange={(val) => {
                    if (val) setGenAlgo(val);
                  }}
                  options={[
                    { value: "ed25519", label: "Ed25519 (Recommended)" },
                    { value: "ecdsa-p256", label: "ECDSA NIST P-256" },
                    { value: "ecdsa-p384", label: "ECDSA NIST P-384" },
                    { value: "rsa", label: "RSA 4096-bit (SHA-512)" },
                  ]}
                  className="!w-full"
                />

                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-medium">
                    Passphrase (Optional)
                  </label>
                  <input
                    type="password"
                    value={genPass}
                    onChange={(e) => setGenPass(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl nx-field"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2.5 px-6 py-4 border-t border-white/10">
                <GlassButton size="md" onClick={() => setShowGen(false)}>
                  Cancel
                </GlassButton>
                <GlassButton
                  type="submit"
                  material="tinted"
                  size="md"
                  className="bg-indigo-600 text-white"
                >
                  Generate
                </GlassButton>
              </div>
            </form>
          </GlassCard>
        </div>
      )}

      {/* Deploy Key Modal */}
      {deployKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <GlassCard
            surface="liquid"
            blur={12}
            tint={0.72}
            className="w-full max-w-md rounded-[32px] p-6 space-y-4 text-xs overflow-visible"
          >
            <h3 className="text-sm font-semibold text-white">
              Deploy “{deployKey.name}” to Server
            </h3>
            <p className="text-slate-300/80 leading-relaxed">
              Appends the public key to{" "}
              <code className="text-sky-300">~/.ssh/authorized_keys</code> (equivalent to{" "}
              <code>ssh-copy-id</code>).
            </p>
            <GlassSelect
              label="Target SSH Server"
              value={deployHostId}
              onValueChange={(val) => {
                if (val) setDeployHostId(val);
              }}
              options={sshHosts.map((h) => ({
                value: h.id,
                label: `${h.name} (${h.username}@${h.hostname}:${h.port})`,
              }))}
              className="!w-full"
            />
            <div className="flex justify-end gap-2.5 pt-2">
              <GlassButton size="md" onClick={() => setDeployKey(null)}>
                Cancel
              </GlassButton>
              <GlassButton
                material="tinted"
                size="md"
                onClick={handleDeploy}
                className="bg-indigo-600 text-white"
              >
                Deploy Now
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      )}

      {/* New Identity Modal */}
      {editingIdent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <GlassCard
            surface="liquid"
            blur={12}
            tint={0.72}
            className="w-full max-w-md rounded-[32px] p-6 overflow-visible"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!editingIdent.name.trim()) return;
                onSaveIdentity(editingIdent);
                setEditingIdent(null);
              }}
              className="space-y-3.5 text-xs"
            >
              <h3 className="text-sm font-semibold text-white">
                New Reusable Identity
              </h3>
              <input
                required
                placeholder="Identity Label (e.g. Prod Admin)"
                value={editingIdent.name}
                onChange={(e) =>
                  setEditingIdent({ ...editingIdent, name: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl nx-field"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder="Username"
                  value={editingIdent.username}
                  onChange={(e) =>
                    setEditingIdent({ ...editingIdent, username: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl nx-field font-mono"
                />
                <input
                  placeholder="Domain (RDP optional)"
                  value={editingIdent.domain || ""}
                  onChange={(e) =>
                    setEditingIdent({ ...editingIdent, domain: e.target.value })
                  }
                  className="px-3 py-2.5 rounded-xl nx-field font-mono"
                />
              </div>

              <GlassSelect
                label="Authentication Method"
                value={editingIdent.authMethod}
                onValueChange={(val) => {
                  if (val) {
                    setEditingIdent({
                      ...editingIdent,
                      authMethod: val as AuthMethod,
                    });
                  }
                }}
                options={[
                  { value: "password", label: "Password" },
                  { value: "private_key", label: "SSH Key" },
                  { value: "agent", label: "SSH Agent" },
                ]}
                className="!w-full"
              />

              {editingIdent.authMethod === "password" && (
                <input
                  type="password"
                  placeholder="Password"
                  value={editingIdent.password || ""}
                  onChange={(e) =>
                    setEditingIdent({ ...editingIdent, password: e.target.value })
                  }
                  className="w-full px-3 py-2.5 rounded-xl nx-field"
                />
              )}

              {editingIdent.authMethod === "private_key" && (
                <select
                  value={editingIdent.keyId || ""}
                  onChange={(e) =>
                    setEditingIdent({
                      ...editingIdent,
                      keyId: e.target.value || null,
                    })
                  }
                  className="w-full px-3 py-2.5 rounded-xl nx-field"
                >
                  <option value="">Select vault key...</option>
                  {sshKeys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <GlassButton size="md" onClick={() => setEditingIdent(null)}>
                  Cancel
                </GlassButton>
                <GlassButton
                  type="submit"
                  material="tinted"
                  size="md"
                  className="bg-indigo-600 text-white"
                >
                  Save
                </GlassButton>
              </div>
            </form>
          </GlassCard>
        </div>
      )}
    </div>
  );
};
