import React, { useMemo, useState } from "react";
import {
  Code2,
  FolderOpen,
  Monitor,
  Search,
  Terminal,
  Zap,
} from "lucide-react";
import type { HostEntry, SnippetEntry } from "../types";
import { GlassCard } from "./liquid-glass";

interface Props {
  hosts: HostEntry[];
  snippets: SnippetEntry[];
  onConnectHost: (host: HostEntry) => void;
  onOpenSftp: (host: HostEntry) => void;
  onOpenLocalTerminal: () => void;
  onRunSnippet: (snippet: SnippetEntry) => void;
  onQuickConnect: (spec: string) => void;
  onClose: () => void;
}

export const CommandPalette: React.FC<Props> = ({
  hosts,
  snippets,
  onConnectHost,
  onOpenSftp,
  onOpenLocalTerminal,
  onRunSnippet,
  onQuickConnect,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const filteredHosts = useMemo(
    () =>
      hosts.filter(
        (h) =>
          !q ||
          h.name.toLowerCase().includes(q) ||
          h.hostname.toLowerCase().includes(q) ||
          h.username.toLowerCase().includes(q) ||
          h.group.toLowerCase().includes(q) ||
          h.tags.some((t) => t.toLowerCase().includes(q))
      ),
    [hosts, q]
  );

  const filteredSnippets = useMemo(
    () =>
      snippets.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.command.toLowerCase().includes(q)
      ),
    [snippets, q]
  );

  const looksLikeQuickConnect =
    q.startsWith("ssh ") ||
    q.startsWith("rdp ") ||
    /^[^@\s]+@[^\s:]+(:\d+)?$/.test(q);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/55 backdrop-blur-md p-4"
    >
      <GlassCard
        surface="liquid"
        blur={14}
        tint={0.72}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-[30px] p-0 overflow-hidden"
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
          <Search className="w-4 h-4 text-sky-300 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter") {
                if (looksLikeQuickConnect) {
                  onQuickConnect(query.trim());
                  onClose();
                } else if (filteredHosts[0]) {
                  onConnectHost(filteredHosts[0]);
                  onClose();
                }
              }
            }}
            placeholder="Jump to host, run snippet, or type 'ssh user@host' / 'rdp user@host'..."
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none"
          />
          <kbd className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] text-slate-300 font-mono">
            ESC
          </kbd>
        </div>

        <div className="max-h-[56vh] overflow-y-auto p-2.5 space-y-2 text-xs">
          {looksLikeQuickConnect && (
            <button
              onClick={() => {
                onQuickConnect(query.trim());
                onClose();
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-left transition cursor-pointer"
            >
              <Zap className="w-4 h-4 text-amber-300 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-white">Quick Connect</div>
                <div className="font-mono text-indigo-200 truncate">
                  {query.trim()}
                </div>
              </div>
            </button>
          )}

          <button
            onClick={() => {
              onOpenLocalTerminal();
              onClose();
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl hover:bg-white/10 text-left transition cursor-pointer"
          >
            <Terminal className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="font-medium text-white">Open New Local Terminal</span>
          </button>

          {filteredHosts.length > 0 && (
            <div>
              <div className="px-3.5 py-1 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Hosts ({filteredHosts.length})
              </div>
              {filteredHosts.slice(0, 12).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-2xl hover:bg-white/10 group transition"
                >
                  <button
                    onClick={() => {
                      onConnectHost(h);
                      onClose();
                    }}
                    className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                  >
                    {h.protocol === "rdp" ? (
                      <Monitor className="w-4 h-4 text-purple-300 shrink-0" />
                    ) : (
                      <Terminal className="w-4 h-4 text-sky-300 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-white truncate">{h.name}</div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {h.username}@{h.hostname}:{h.port}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] uppercase text-slate-200">
                      {h.protocol}
                    </span>
                  </button>
                  {h.protocol === "ssh" && (
                    <button
                      onClick={() => {
                        onOpenSftp(h);
                        onClose();
                      }}
                      title="Open SFTP"
                      className="p-1.5 rounded-full hover:bg-white/15 text-slate-300 hover:text-sky-300 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {filteredSnippets.length > 0 && (
            <div>
              <div className="px-3.5 py-1 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                Snippets ({filteredSnippets.length})
              </div>
              {filteredSnippets.slice(0, 8).map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    onRunSnippet(s);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2 rounded-2xl hover:bg-white/10 text-left transition cursor-pointer"
                >
                  <Code2 className="w-4 h-4 text-amber-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-white truncate">{s.name}</div>
                    <div className="font-mono text-[11px] text-slate-400 truncate">
                      {s.command}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </GlassCard>
    </div>
  );
};
