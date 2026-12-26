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
import { GlassButton, GlassCard } from "./liquid-glass";
import { GlassInput } from "./liquid-glass/glass-input";
import { GlassSelect } from "./liquid-glass/glass-select";

interface Props {
  active?: boolean;
  rules: PortForwardRule[];
  hosts: HostEntry[];
  onSaveRule: (rule: PortForwardRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onNotify: (
    type: "info" | "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
}

export const TunnelsView: React.FC<Props> = ({
  active = true,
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
    if (!active) return;
    refreshActive();
    const id = setInterval(refreshActive, 2500);
    return () => clearInterval(id);
  }, [active]);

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
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-6 py-4 nx-header flex items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            SSH Port Forwarding & SOCKS5 Tunnels
          </h1>
          <p className="text-xs text-slate-300/75 mt-0.5">
            Local (-L), Remote (-R), and Dynamic SOCKS5 (-D) tunnels with live traffic counters
          </p>
        </div>
        <GlassButton
          material="tinted"
          size="md"
          icon={<Plus />}
          iconPosition="start"
          onClick={openNewRule}
          disabled={sshHosts.length === 0}
          className="bg-indigo-600 text-white"
        >
          New Tunnel
        </GlassButton>
      </div>

      <div className="flex-1 overflow-y-auto p-6 pb-28">
        {rules.length === 0 ? (
          <div className="h-full flex items-center justify-center py-10">
            <GlassCard className="w-full max-w-md rounded-[30px] p-8 text-center">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300 mb-4">
                <Network className="w-8 h-8" />
              </div>
              <h2 className="text-base font-semibold text-white">
                No tunnels configured
              </h2>
              <p className="text-xs text-slate-300/80 mt-1.5 leading-relaxed">
                Forward internal databases, web dashboards, or spin up an encrypted SOCKS5 proxy through any SSH bastion host.
              </p>
            </GlassCard>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rules.map((rule) => {
              const host = hosts.find((h) => h.id === rule.hostId);
              const active = activeTunnels.find((t) => t.ruleId === rule.id);
              return (
                <div
                  key={rule.id}
                  className={`nx-panel nx-panel-hover rounded-[24px] p-4 space-y-3.5 ${
                    active ? "!border-emerald-400/50" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            active
                              ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)] animate-pulse"
                              : "bg-slate-600"
                          }`}
                        />
                        <h3 className="text-sm font-semibold text-white truncate">
                          {rule.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-bold bg-indigo-400/20 text-indigo-200 border border-indigo-400/30">
                          {rule.kind === "local"
                            ? "-L Local"
                            : rule.kind === "remote"
                            ? "-R Remote"
                            : "-D SOCKS5"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300/75 mt-1">
                        via{" "}
                        <span className="text-white font-medium">
                          {host ? `${host.name} (${host.hostname})` : "Missing host"}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyRule === rule.id}
                        onClick={() => handleToggleTunnel(rule)}
                        className={`nx-pill-btn !border-transparent text-white ${
                          active
                            ? "!bg-rose-600/90 hover:!bg-rose-500"
                            : "!bg-emerald-600/90 hover:!bg-emerald-500"
                        }`}
                      >
                        {active ? (
                          <Square className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        {active ? "Stop" : "Start"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${rule.name}`}
                        onClick={() => onDeleteRule(rule.id)}
                        className="nx-pill-icon hover:!text-rose-300 hover:!bg-rose-500/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-mono bg-black/35 border border-white/[0.08] rounded-2xl px-3.5 py-2.5 text-slate-200">
                    <span>
                      {rule.bindAddress}:{rule.bindPort}
                    </span>
                    {rule.kind !== "dynamic" && (
                      <>
                        <ArrowRightLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="text-sky-300">
                          {rule.targetHost}:{rule.targetPort}
                        </span>
                      </>
                    )}
                    {rule.kind === "dynamic" && (
                      <span className="ml-auto text-emerald-300 text-[10px] font-semibold">
                        SOCKS5 Proxy
                      </span>
                    )}
                  </div>

                  {active && (
                    <div className="flex items-center gap-4 text-[11px] font-mono text-emerald-300">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <GlassCard
            surface="liquid"
            blur={12}
            tint={0.72}
            className="w-full max-w-lg rounded-[32px] p-0 overflow-visible"
          >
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
              className="text-xs"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
                <h3 className="text-sm font-semibold text-white">
                  New Port Forward Rule
                </h3>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-medium">Rule Name</label>
                  <GlassInput
                    size="md"
                    value={editing.name}
                    onValueChange={(val) => setEditing({ ...editing, name: val })}
                    placeholder="e.g. Prod PostgreSQL Tunnel"
                    className="!w-full"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <GlassSelect
                    label="Tunnel Type"
                    value={editing.kind}
                    onValueChange={(val) => {
                      if (val) setEditing({ ...editing, kind: val as TunnelKind });
                    }}
                    options={[
                      { value: "local", label: "Local (-L)" },
                      { value: "remote", label: "Remote (-R)" },
                      { value: "dynamic", label: "Dynamic SOCKS5 (-D)" },
                    ]}
                    className="!w-full"
                  />

                  <GlassSelect
                    label="SSH Host"
                    value={editing.hostId}
                    onValueChange={(val) => {
                      if (val) setEditing({ ...editing, hostId: val });
                    }}
                    options={sshHosts.map((h) => ({
                      value: h.id,
                      label: h.name,
                    }))}
                    className="!w-full"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="block text-slate-300 font-medium">
                      Bind Address
                    </label>
                    <input
                      value={editing.bindAddress}
                      onChange={(e) =>
                        setEditing({ ...editing, bindAddress: e.target.value })
                      }
                      className="w-full px-3 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-slate-300 font-medium">Bind Port</label>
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
                      className="w-full px-3 py-2.5 rounded-xl nx-field font-mono"
                    />
                  </div>
                </div>

                {editing.kind !== "dynamic" && (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2 space-y-1.5">
                      <label className="block text-slate-300 font-medium">
                        Target Host
                      </label>
                      <input
                        value={editing.targetHost}
                        onChange={(e) =>
                          setEditing({ ...editing, targetHost: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-xl nx-field font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-slate-300 font-medium">
                        Target Port
                      </label>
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
                        className="w-full px-3 py-2.5 rounded-xl nx-field font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2.5 px-6 py-4 border-t border-white/10">
                <GlassButton size="md" onClick={() => setEditing(null)}>
                  Cancel
                </GlassButton>
                <GlassButton
                  type="submit"
                  material="tinted"
                  size="md"
                  className="bg-indigo-600 text-white"
                >
                  Save Rule
                </GlassButton>
              </div>
            </form>
          </GlassCard>
        </div>
      )}
    </div>
  );
};
