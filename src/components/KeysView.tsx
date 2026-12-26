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
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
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
    <div className="h-full flex flex-col bg-[#0b0e14] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-800/80 bg-[#0d111a]/70 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            SSH Keys, Identities & Trust Store
          </h1>
          <p className="text-xs text-slate-400">
            Generate Ed25519/ECDSA/RSA keys, deploy authorized_keys, and manage reusable credentials
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleImportKeyFile}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            <Upload className="w-3.5 h-3.5" /> Import Key
          </button>
          <button
            onClick={() => setShowGen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" /> Generate Key
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="px-6 pt-3 border-b border-slate-800/70 flex items-center gap-4 text-xs">
        <button
          onClick={() => setSubTab("keys")}
          className={`pb-2.5 border-b-2 font-medium flex items-center gap-1.5 transition ${
            subTab === "keys"
              ? "border-indigo-500 text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" /> SSH Keys ({sshKeys.length})
        </button>
        <button
          onClick={() => setSubTab("identities")}
          className={`pb-2.5 border-b-2 font-medium flex items-center gap-1.5 transition ${
            subTab === "identities"
              ? "border-indigo-500 text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" /> Identities ({identities.length})
        </button>
        <button
          onClick={() => setSubTab("known_hosts")}
          className={`pb-2.5 border-b-2 font-medium flex items-center gap-1.5 transition ${
            subTab === "known_hosts"
              ? "border-indigo-500 text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" /> Known Hosts ({knownHosts.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {subTab === "keys" && (
          <div className="space-y-3">
            {sshKeys.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-14">
                No keys stored in vault yet. Generate an Ed25519 key pair or import an existing private key.
              </div>
            ) : (
              sshKeys.map((k) => (
                <div
                  key={k.id}
                  className="bg-[#111622] border border-slate-800 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{k.name}</h3>
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono">
                          {k.algorithm}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 mt-1">
                        {k.fingerprint}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          writeText(k.publicKey)
                            .then(() => onNotify("success", "Public key copied"))
                            .catch(() => {});
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                      >
                        <Copy className="w-3 h-3" /> Copy Pub
                      </button>
                      <button
                        onClick={() => {
                          setDeployKey(k);
                          setDeployHostId(sshHosts[0]?.id || "");
                        }}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white text-[11px] font-medium"
                      >
                        <Send className="w-3 h-3" /> Deploy
                      </button>
                      <button
                        onClick={() => onDeleteKey(k.id)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0b0e14] border border-slate-800/80 font-mono text-[10px] text-slate-400 break-all">
                    {k.publicKey}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "identities" && (
          <div className="space-y-4">
            <button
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
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> New Reusable Identity
            </button>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {identities.map((id) => (
                <div
                  key={id.id}
                  className="bg-[#111622] border border-slate-800 rounded-2xl p-4 flex items-center justify-between"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">{id.name}</div>
                    <div className="text-xs font-mono text-slate-400 mt-0.5">
                      {id.domain ? `${id.domain}\\` : ""}
                      {id.username} • {id.authMethod}
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteIdentity(id.id)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {subTab === "known_hosts" && (
          <div className="space-y-2">
            {knownHosts.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-14">
                No trusted SSH host fingerprints recorded yet.
              </div>
            ) : (
              knownHosts.map((kh) => (
                <div
                  key={kh.id}
                  className="bg-[#111622] border border-slate-800 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-white">
                      {kh.hostPort}{" "}
                      <span className="text-slate-500 font-normal">({kh.algorithm})</span>
                    </div>
                    <div className="font-mono text-[11px] text-sky-400 truncate">
                      {kh.fingerprint}
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteKnownHost(kh.id)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Generate Key Modal */}
      {showGen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleGenerate}
            className="w-full max-w-md bg-[#111622] border border-slate-700 rounded-2xl overflow-hidden shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#151c2c] border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">Generate SSH Key Pair</h3>
              <button type="button" onClick={() => setShowGen(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Key Name</label>
                <input
                  value={genName}
                  onChange={(e) => setGenName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Algorithm</label>
                <select
                  value={genAlgo}
                  onChange={(e) => setGenAlgo(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                >
                  <option value="ed25519">Ed25519 (Recommended)</option>
                  <option value="ecdsa-p256">ECDSA NIST P-256</option>
                  <option value="ecdsa-p384">ECDSA NIST P-384</option>
                  <option value="rsa">RSA 4096-bit (SHA-512)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Passphrase (Optional)</label>
                <input
                  type="password"
                  value={genPass}
                  onChange={(e) => setGenPass(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-[#151c2c] border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowGen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
              >
                Generate
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deploy Key Modal */}
      {deployKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-[#111622] border border-slate-700 rounded-2xl p-5 space-y-4 text-xs shadow-2xl">
            <h3 className="text-sm font-semibold text-white">
              Deploy “{deployKey.name}” to Server
            </h3>
            <p className="text-slate-400">
              Appends the public key to <code className="text-sky-300">~/.ssh/authorized_keys</code>{" "}
              (equivalent to <code>ssh-copy-id</code>).
            </p>
            <select
              value={deployHostId}
              onChange={(e) => setDeployHostId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
            >
              {sshHosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.username}@{h.hostname}:{h.port})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeployKey(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleDeploy}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
              >
                Deploy Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Identity Modal */}
      {editingIdent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingIdent.name.trim()) return;
              onSaveIdentity(editingIdent);
              setEditingIdent(null);
            }}
            className="w-full max-w-md bg-[#111622] border border-slate-700 rounded-2xl p-5 space-y-3 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-white">New Reusable Identity</h3>
            <input
              required
              placeholder="Identity Label (e.g. Prod Admin)"
              value={editingIdent.name}
              onChange={(e) => setEditingIdent({ ...editingIdent, name: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Username"
                value={editingIdent.username}
                onChange={(e) =>
                  setEditingIdent({ ...editingIdent, username: e.target.value })
                }
                className="px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
              <input
                placeholder="Domain (RDP optional)"
                value={editingIdent.domain || ""}
                onChange={(e) =>
                  setEditingIdent({ ...editingIdent, domain: e.target.value })
                }
                className="px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
              />
            </div>
            <select
              value={editingIdent.authMethod}
              onChange={(e) =>
                setEditingIdent({
                  ...editingIdent,
                  authMethod: e.target.value as AuthMethod,
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
            >
              <option value="password">Password</option>
              <option value="private_key">SSH Key</option>
              <option value="agent">SSH Agent</option>
            </select>
            {editingIdent.authMethod === "password" && (
              <input
                type="password"
                placeholder="Password"
                value={editingIdent.password || ""}
                onChange={(e) =>
                  setEditingIdent({ ...editingIdent, password: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
              />
            )}
            {editingIdent.authMethod === "private_key" && (
              <select
                value={editingIdent.keyId || ""}
                onChange={(e) =>
                  setEditingIdent({ ...editingIdent, keyId: e.target.value || null })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
              >
                <option value="">Select vault key...</option>
                {sshKeys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingIdent(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
