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
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassTabs,
} from "./liquid-glass";
import { GlassInput } from "./liquid-glass/glass-input";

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
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header Toolbar — uniform 40px (md) glass controls with ≥ 10px separation */}
      <div className="px-6 py-4 nx-header flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            Hosts & Connections
          </h1>
          <p className="text-xs text-slate-300/75 mt-0.5">
            {hosts.length} saved host{hosts.length === 1 ? "" : "s"} • SSH, SFTP & pure-Rust IronRDP
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <GlassButtonGroup size="md" aria-label="Quick tools">
            <GlassButtonGroupItem onClick={onOpenLocalTerminal}>
              <Terminal className="text-emerald-300" />
              Local Shell
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={onImportSshConfig}>
              <Import className="text-sky-300" />
              Import SSH Config
            </GlassButtonGroupItem>
          </GlassButtonGroup>

          <GlassButton
            material="tinted"
            size="md"
            icon={<Monitor />}
            iconPosition="start"
            onClick={() => onNewHost("rdp")}
            className="bg-purple-600 text-white"
          >
            New RDP
          </GlassButton>

          <GlassButton
            material="tinted"
            size="md"
            icon={<Plus />}
            iconPosition="start"
            onClick={() => onNewHost("ssh")}
            className="bg-indigo-600 text-white"
          >
            New SSH
          </GlassButton>
        </div>
      </div>

      {/* Filter Row — matched 40px (md) GlassInput + GlassTabs traveling lens */}
      <div className="px-6 py-3 border-b border-white/[0.07] bg-black/15 flex flex-wrap items-center gap-3 shrink-0">
        <div className="flex-1 min-w-[220px] max-w-md">
          <GlassInput
            size="md"
            value={search}
            onValueChange={setSearch}
            start={<Search />}
            placeholder="Search host, user, group, or tag..."
            clearLabel="Clear search"
            className="!w-full"
          />
        </div>

        <GlassTabs<"all" | "ssh" | "rdp">
          aria-label="Filter by protocol"
          size="md"
          value={protocolFilter}
          onValueChange={setProtocolFilter}
          options={[
            { value: "all", label: "All" },
            { value: "ssh", label: "SSH", icon: <Terminal /> },
            { value: "rdp", label: "RDP", icon: <Monitor /> },
          ]}
        />

        <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden text-xs py-0.5">
          <button
            onClick={() => setSelectedGroup("__all__")}
            className={`px-3 py-1.5 rounded-full border transition whitespace-nowrap cursor-pointer ${
              selectedGroup === "__all__"
                ? "bg-white/14 border-white/25 text-white font-medium"
                : "border-white/[0.06] bg-white/[0.03] text-slate-300/75 hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            All ({hosts.length})
          </button>
          <button
            onClick={() => setSelectedGroup("__favorites__")}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full border transition whitespace-nowrap cursor-pointer ${
              selectedGroup === "__favorites__"
                ? "bg-amber-400/20 border-amber-400/40 text-amber-200 font-medium"
                : "border-white/[0.06] bg-white/[0.03] text-slate-300/75 hover:bg-white/[0.08] hover:text-white"
            }`}
          >
            <Star className="w-3 h-3" /> Favorites
          </button>
          {groups.map(([g, count]) => (
            <button
              key={g}
              onClick={() => setSelectedGroup(g)}
              className={`px-3 py-1.5 rounded-full border transition whitespace-nowrap cursor-pointer ${
                selectedGroup === g
                  ? "bg-indigo-400/20 border-indigo-400/40 text-indigo-200 font-medium"
                  : "border-white/[0.06] bg-white/[0.03] text-slate-300/75 hover:bg-white/[0.08] hover:text-white"
              }`}
            >
              {g} ({count})
            </button>
          ))}
        </div>
      </div>

      {/* Host Cards Grid (extra bottom padding so cards glide behind the floating GlassTabBar dock) */}
      <div className="flex-1 overflow-y-auto p-6 pb-28">
        {filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center py-10">
            <GlassCard className="w-full max-w-lg rounded-[32px] p-8 text-center">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 mb-4">
                <Server className="w-8 h-8" />
              </div>
              <h2 className="text-base font-semibold text-white">
                {hosts.length === 0 ? "No hosts yet" : "No matching hosts"}
              </h2>
              <p className="text-xs text-slate-300/80 mt-1.5 leading-relaxed">
                {hosts.length === 0
                  ? "Create your first SSH or Windows RDP connection, import your existing ~/.ssh/config, or press ⌘K for Quick Connect."
                  : "Try clearing your search filter or switching groups."}
              </p>
              {hosts.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
                  <GlassButton
                    material="tinted"
                    size="md"
                    icon={<Plus />}
                    iconPosition="start"
                    onClick={() => onNewHost("ssh")}
                    className="bg-indigo-600 text-white"
                  >
                    Add SSH Host
                  </GlassButton>
                  <GlassButton
                    material="tinted"
                    size="md"
                    icon={<Monitor />}
                    iconPosition="start"
                    onClick={() => onNewHost("rdp")}
                    className="bg-purple-600 text-white"
                  >
                    Add RDP Host
                  </GlassButton>
                  <GlassButton
                    size="md"
                    icon={<Upload />}
                    iconPosition="start"
                    onClick={onImportSshConfig}
                  >
                    Import Config
                  </GlassButton>
                </div>
              )}
            </GlassCard>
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
                  className="group relative nx-panel nx-panel-hover rounded-[24px] p-4 flex flex-col justify-between gap-3.5 cursor-pointer shadow-lg shadow-black/20"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${accent}22`,
                          border: `1px solid ${accent}52`,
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
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0"
                            style={{
                              backgroundColor: `${accent}24`,
                              color: accent,
                              border: `1px solid ${accent}44`,
                            }}
                          >
                            {host.protocol}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-300/75 truncate mt-0.5">
                          {host.username}@{host.hostname}:{host.port}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(host);
                      }}
                      className={`p-1.5 rounded-full transition cursor-pointer ${
                        host.favorite
                          ? "text-amber-300 bg-amber-400/15"
                          : "text-slate-500 hover:text-amber-300 hover:bg-white/10"
                      }`}
                      title="Toggle favorite"
                    >
                      <Star
                        className="w-4 h-4"
                        fill={host.favorite ? "currentColor" : "none"}
                      />
                    </button>
                  </div>

                  {/* Metadata Pills */}
                  <div className="flex items-center flex-wrap gap-1.5 text-[10px]">
                    <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/[0.08] text-slate-200">
                      {host.group || "General"}
                    </span>
                    {host.protocol === "ssh" && host.sshOptions.jumpHostId && (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/25">
                        ProxyJump
                      </span>
                    )}
                    {host.protocol === "rdp" && host.rdpOptions.enableNla && (
                      <span className="px-2.5 py-0.5 rounded-full bg-purple-400/15 text-purple-200 border border-purple-400/25">
                        NLA
                      </span>
                    )}
                    {host.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-0.5 rounded-full bg-black/30 border border-white/[0.08] text-slate-300/80"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>

                  {/* Action Bar — uniform 32px (sm) glass controls */}
                  <div className="flex items-center justify-between pt-3 border-t border-white/[0.08] gap-2">
                    <div className="flex items-center gap-1 text-[10px] text-slate-400 min-w-0">
                      {host.lastConnectedAt && (
                        <>
                          <Clock className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {new Date(host.lastConnectedAt).toLocaleDateString()}
                          </span>
                        </>
                      )}
                    </div>

                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onConnect(host)}
                        className={`nx-pill-btn !border-transparent text-white ${
                          host.protocol === "rdp"
                            ? "!bg-purple-600/90 hover:!bg-purple-500"
                            : "!bg-indigo-600/90 hover:!bg-indigo-500"
                        }`}
                      >
                        Connect
                      </button>

                      {host.protocol === "ssh" && (
                        <button
                          type="button"
                          aria-label="Open Dual-Pane SFTP"
                          title="Open Dual-Pane SFTP"
                          onClick={() => onOpenSftp(host)}
                          className="nx-pill-icon !text-sky-300"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Edit host"
                        title="Edit host"
                        onClick={() => onEditHost(host)}
                        className="nx-pill-icon"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Duplicate host"
                        title="Duplicate host"
                        onClick={() => onDuplicateHost(host)}
                        className="nx-pill-icon"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete host"
                        title="Delete host"
                        onClick={() => onDeleteHost(host.id)}
                        className="nx-pill-icon hover:!text-rose-300 hover:!bg-rose-500/20"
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
