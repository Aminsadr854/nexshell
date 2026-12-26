import React, { useMemo, useState } from "react";
import {
  Clock,
  Copy,
  Edit3,
  FolderOpen,
  Import,
  Monitor,
  Plus,
  Search,
  Server,
  Star,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import type { HostEntry, Protocol } from "../types";

interface Props {
  hosts: HostEntry[];
  onNewHost: (protocol: Protocol) => void;
  onEditHost: (host: HostEntry) => void;
  onDuplicateHost: (host: HostEntry) => void;
  onDeleteHost: (hostId: string) => void;
  onToggleFavorite: (host: HostEntry) => void;
  onConnect: (host: HostEntry) => void;
  onOpenSftp: (host: HostEntry) => void;
  onImportSshConfig: () => void;
  onOpenLocalTerminal: () => void;
}

export const HostsView: React.FC<Props> = ({
  hosts,
  onNewHost,
  onEditHost,
  onDuplicateHost,
  onDeleteHost,
  onToggleFavorite,
  onConnect,
  onOpenSftp,
  onImportSshConfig,
  onOpenLocalTerminal,
}) => {
  const [search, setSearch] = useState("");
  const [protocolFilter, setProtocolFilter] = useState<"all" | "ssh" | "rdp">("all");
  const [selectedGroup, setSelectedGroup] = useState<string>("__all__");

  const groups = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of hosts) {
      const g = h.group || "General";
      map.set(g, (map.get(g) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [hosts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hosts
      .filter((h) => {
        if (protocolFilter !== "all" && h.protocol !== protocolFilter) return false;
        if (selectedGroup === "__favorites__" && !h.favorite) return false;
        if (
          selectedGroup !== "__all__" &&
          selectedGroup !== "__favorites__" &&
          (h.group || "General") !== selectedGroup
        ) {
          return false;
        }
        if (!q) return true;
        return (
          h.name.toLowerCase().includes(q) ||
          h.hostname.toLowerCase().includes(q) ||
          h.username.toLowerCase().includes(q) ||
          h.group.toLowerCase().includes(q) ||
          h.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [hosts, search, protocolFilter, selectedGroup]);

  return (
    <div className="h-full flex flex-col bg-[#0b0e14] overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-6 py-4 border-b border-slate-800/80 bg-[#0d111a]/70 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">Hosts & Connections</h1>
          <p className="text-xs text-slate-400">
            {hosts.length} saved host{hosts.length === 1 ? "" : "s"} • SSH, SFTP & pure-Rust IronRDP
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={onOpenLocalTerminal}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            Local Shell
          </button>
          <button
            onClick={onImportSshConfig}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-medium transition"
          >
            <Import className="w-3.5 h-3.5 text-sky-400" />
            Import ~/.ssh/config
          </button>
          <button
            onClick={() => onNewHost("rdp")}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-600/90 hover:bg-purple-500 text-white text-xs font-semibold transition"
          >
            <Monitor className="w-3.5 h-3.5" />
            New RDP
          </button>
          <button
            onClick={() => onNewHost("ssh")}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            New SSH Host
          </button>
        </div>
      </div>

      {/* Filter Row */}
      <div className="px-6 py-3 border-b border-slate-800/60 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by label, host, user, group, or tag..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#111622] border border-slate-800 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="inline-flex rounded-xl bg-[#111622] p-1 border border-slate-800 text-xs">
          {(["all", "ssh", "rdp"] as const).map((p) => (
            <button
              key={p}
              onClick={() => setProtocolFilter(p)}
              className={`px-3 py-1 rounded-lg uppercase font-semibold tracking-wide transition ${
                protocolFilter === p
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
          <button
            onClick={() => setSelectedGroup("__all__")}
            className={`px-2.5 py-1 rounded-lg border transition whitespace-nowrap ${
              selectedGroup === "__all__"
                ? "bg-slate-800 border-slate-600 text-white"
                : "border-transparent text-slate-400 hover:bg-slate-800/60"
            }`}
          >
            All ({hosts.length})
          </button>
          <button
            onClick={() => setSelectedGroup("__favorites__")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition whitespace-nowrap ${
              selectedGroup === "__favorites__"
                ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                : "border-transparent text-slate-400 hover:bg-slate-800/60"
            }`}
          >
            <Star className="w-3 h-3" /> Favorites
          </button>
          {groups.map(([g, count]) => (
            <button
              key={g}
              onClick={() => setSelectedGroup(g)}
              className={`px-2.5 py-1 rounded-lg border transition whitespace-nowrap ${
                selectedGroup === g
                  ? "bg-indigo-500/15 border-indigo-500/40 text-indigo-300"
                  : "border-transparent text-slate-400 hover:bg-slate-800/60"
              }`}
            >
              {g} ({count})
            </button>
          ))}
        </div>
      </div>

      {/* Host Cards Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-16">
            <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-400 mb-4">
              <Server className="w-8 h-8" />
            </div>
            <h2 className="text-base font-semibold text-white">
              {hosts.length === 0 ? "No hosts yet" : "No matching hosts"}
            </h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              {hosts.length === 0
                ? "Create your first SSH or Windows RDP connection, import your existing ~/.ssh/config, or press Cmd/Ctrl+K for Quick Connect."
                : "Try clearing your search filter or switching groups."}
            </p>
            {hosts.length === 0 && (
              <div className="flex items-center gap-2.5 mt-5">
                <button
                  onClick={() => onNewHost("ssh")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Add SSH Host
                </button>
                <button
                  onClick={() => onNewHost("rdp")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold"
                >
                  <Monitor className="w-3.5 h-3.5" /> Add RDP Host
                </button>
                <button
                  onClick={onImportSshConfig}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" /> Import Config
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filtered.map((host) => {
              const accent =
                host.color || (host.protocol === "rdp" ? "#a855f7" : "#38bdf8");
              return (
                <div
                  key={host.id}
                  onDoubleClick={() => onConnect(host)}
                  className="group relative bg-[#111622] hover:bg-[#141a28] border border-slate-800/90 hover:border-slate-700 rounded-2xl p-4 transition flex flex-col justify-between gap-3 cursor-pointer shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${accent}1e`,
                          border: `1px solid ${accent}44`,
                          color: accent,
                        }}
                      >
                        {host.protocol === "rdp" ? (
                          <Monitor className="w-5 h-5" />
                        ) : (
                          <Terminal className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-white truncate">
                            {host.name}
                          </h3>
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0"
                            style={{
                              backgroundColor: `${accent}1a`,
                              color: accent,
                            }}
                          >
                            {host.protocol}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400 truncate mt-0.5">
                          {host.username}@{host.hostname}:{host.port}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(host);
                      }}
                      className={`p-1 rounded-lg transition ${
                        host.favorite
                          ? "text-amber-400"
                          : "text-slate-600 hover:text-amber-400"
                      }`}
                      title="Toggle favorite"
                    >
                      <Star
                        className="w-4 h-4"
                        fill={host.favorite ? "currentColor" : "none"}
                      />
                    </button>
                  </div>

                  {/* Metadata Badges */}
                  <div className="flex items-center flex-wrap gap-1.5 text-[10px]">
                    <span className="px-2 py-0.5 rounded-md bg-slate-800/80 text-slate-300">
                      {host.group || "General"}
                    </span>
                    {host.protocol === "ssh" && host.sshOptions.jumpHostId && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/20">
                        ProxyJump
                      </span>
                    )}
                    {host.protocol === "rdp" && host.rdpOptions.enableNla && (
                      <span className="px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-300 border border-purple-500/20">
                        NLA
                      </span>
                    )}
                    {host.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-400"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>

                  {/* Action Bar */}
                  <div className="flex items-center justify-between pt-2.5 border-t border-slate-800/70">
                    <div className="flex items-center gap-1 text-[10px] text-slate-500">
                      {host.lastConnectedAt && (
                        <>
                          <Clock className="w-3 h-3" />
                          <span>
                            {new Date(host.lastConnectedAt).toLocaleDateString()}
                          </span>
                        </>
                      )}
                    </div>

                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => onConnect(host)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white text-[11px] font-semibold transition"
                      >
                        Connect
                      </button>
                      {host.protocol === "ssh" && (
                        <button
                          onClick={() => onOpenSftp(host)}
                          title="Open Dual-Pane SFTP"
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-400 transition"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => onEditHost(host)}
                        title="Edit host"
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDuplicateHost(host)}
                        title="Duplicate host"
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteHost(host.id)}
                        title="Delete host"
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
