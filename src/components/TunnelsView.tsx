import React, { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Network,
  Play,
  Plus,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { api, formatBytes } from "../api";
import type {
  ActiveTunnelInfo,
  HostEntry,
  PortForwardRule,
  TunnelKind,
} from "../types";

interface Props {
  rules: PortForwardRule[];
  hosts: HostEntry[];
  onSaveRule: (rule: PortForwardRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
}

export const TunnelsView: React.FC<Props> = ({
  rules,
  hosts,
  onSaveRule,
  onDeleteRule,
  onNotify,
}) => {
  const sshHosts = hosts.filter((h) => h.protocol === "ssh");
  const [activeTunnels, setActiveTunnels] = useState<ActiveTunnelInfo[]>([]);
  const [editing, setEditing] = useState<PortForwardRule | null>(null);
  const [busyRule, setBusyRule] = useState<string | null>(null);

  const refreshActive = async () => {
    try {
      const list = await api.tunnelListActive();
      setActiveTunnels(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshActive();
    const id = setInterval(refreshActive, 2500);
    return () => clearInterval(id);
  }, []);

  const openNewRule = () => {
    setEditing({
      id: "",
      name: "",
      hostId: sshHosts[0]?.id || "",
      kind: "local",
      bindAddress: "127.0.0.1",
      bindPort: 8080,
      targetHost: "127.0.0.1",
      targetPort: 80,
      autoStart: false,
      createdAt: new Date().toISOString(),
    });
  };

  const handleToggleTunnel = async (rule: PortForwardRule) => {
    const running = activeTunnels.find((t) => t.ruleId === rule.id);
    setBusyRule(rule.id);
    try {
      if (running) {
        await api.tunnelStop(running.id);
        onNotify("info", "Tunnel stopped", rule.name);
      } else {
        const host = hosts.find((h) => h.id === rule.hostId);
        if (!host) {
          onNotify("error", "Linked SSH host not found");
          return;
        }
        await api.tunnelStart(rule, host);
        onNotify(
          "success",
          "Tunnel started",
          `${rule.bindAddress}:${rule.bindPort}`
        );
      }
      await refreshActive();
    } catch (e) {
      onNotify("error", "Tunnel action failed", String(e));
    } finally {
      setBusyRule(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#0b0e14] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-800/80 bg-[#0d111a]/70 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            SSH Port Forwarding & SOCKS5 Tunnels
          </h1>
          <p className="text-xs text-slate-400">
            Local (-L), Remote (-R), and Dynamic SOCKS5 (-D) tunnels with live traffic counters
          </p>
        </div>
        <button
          onClick={openNewRule}
          disabled={sshHosts.length === 0}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold transition"
        >
          <Plus className="w-3.5 h-3.5" /> New Tunnel
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {rules.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-16">
            <div className="w-16 h-16 rounded-2xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400 mb-4">
              <Network className="w-8 h-8" />
            </div>
            <h2 className="text-base font-semibold text-white">No tunnels configured</h2>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              Forward internal databases, web dashboards, or spin up an encrypted SOCKS5 proxy through any SSH bastion host.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rules.map((rule) => {
              const host = hosts.find((h) => h.id === rule.hostId);
              const active = activeTunnels.find((t) => t.ruleId === rule.id);
              return (
                <div
                  key={rule.id}
                  className={`bg-[#111622] border rounded-2xl p-4 space-y-3 transition ${
                    active ? "border-emerald-500/50" : "border-slate-800"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            active ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
                          }`}
                        />
                        <h3 className="text-sm font-semibold text-white truncate">
                          {rule.name}
                        </h3>
                        <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-indigo-500/15 text-indigo-300">
                          {rule.kind === "local"
                            ? "-L Local"
                            : rule.kind === "remote"
                            ? "-R Remote"
                            : "-D SOCKS5"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        via{" "}
                        <span className="text-slate-200 font-medium">
                          {host ? `${host.name} (${host.hostname})` : "Missing host"}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        disabled={busyRule === rule.id}
                        onClick={() => handleToggleTunnel(rule)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                          active
                            ? "bg-rose-600/90 hover:bg-rose-500 text-white"
                            : "bg-emerald-600/90 hover:bg-emerald-500 text-white"
                        }`}
                      >
                        {active ? (
                          <>
                            <Square className="w-3 h-3" /> Stop
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" /> Start
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => onDeleteRule(rule.id)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-mono bg-[#0b0e14] border border-slate-800/80 rounded-xl px-3 py-2 text-slate-300">
                    <span>
                      {rule.bindAddress}:{rule.bindPort}
                    </span>
                    {rule.kind !== "dynamic" && (
                      <>
                        <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="text-sky-300">
                          {rule.targetHost}:{rule.targetPort}
                        </span>
                      </>
                    )}
                    {rule.kind === "dynamic" && (
                      <span className="ml-auto text-emerald-400 text-[10px]">
                        SOCKS5 Proxy
                      </span>
                    )}
                  </div>

                  {active && (
                    <div className="flex items-center gap-4 text-[11px] font-mono text-emerald-300/90">
                      <span>Conns: {active.activeConnections}</span>
                      <span>TX: {formatBytes(active.bytesTx)}</span>
                      <span>RX: {formatBytes(active.bytesRx)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Tunnel Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editing.hostId) return;
              onSaveRule({
                ...editing,
                name:
                  editing.name.trim() ||
                  `${editing.kind.toUpperCase()} :${editing.bindPort}`,
              });
              setEditing(null);
            }}
            className="w-full max-w-md bg-[#111622] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#151c2c] border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">New Port Forward Rule</h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Rule Name</label>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Prod PostgreSQL Tunnel"
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Tunnel Type</label>
                  <select
                    value={editing.kind}
                    onChange={(e) =>
                      setEditing({ ...editing, kind: e.target.value as TunnelKind })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                  >
                    <option value="local">Local (-L)</option>
                    <option value="remote">Remote (-R)</option>
                    <option value="dynamic">Dynamic SOCKS5 (-D)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">SSH Host</label>
                  <select
                    value={editing.hostId}
                    onChange={(e) => setEditing({ ...editing, hostId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                  >
                    {sshHosts.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-slate-400 mb-1">Bind Address</label>
                  <input
                    value={editing.bindAddress}
                    onChange={(e) =>
                      setEditing({ ...editing, bindAddress: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Bind Port</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={editing.bindPort}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        bindPort: parseInt(e.target.value, 10) || 8080,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
                  />
                </div>
              </div>
              {editing.kind !== "dynamic" && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-slate-400 mb-1">Target Host</label>
                    <input
                      value={editing.targetHost}
                      onChange={(e) =>
                        setEditing({ ...editing, targetHost: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Target Port</label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={editing.targetPort}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          targetPort: parseInt(e.target.value, 10) || 80,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-[#151c2c] border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
              >
                Save Rule
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
