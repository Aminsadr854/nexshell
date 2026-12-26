import React, { useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Code2, Copy, Edit3, Play, Plus, Trash2, X } from "lucide-react";
import type { SnippetEntry } from "../types";

interface Props {
  snippets: SnippetEntry[];
  hasActiveTerminal: boolean;
  onSave: (snippet: SnippetEntry) => void;
  onDelete: (snippetId: string) => void;
  onRun: (snippet: SnippetEntry) => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
}

export const SnippetsView: React.FC<Props> = ({
  snippets,
  hasActiveTerminal,
  onSave,
  onDelete,
  onRun,
  onNotify,
}) => {
  const [editing, setEditing] = useState<SnippetEntry | null>(null);

  const openNew = () => {
    setEditing({
      id: "",
      name: "",
      command: "",
      description: "",
      category: "General",
      tags: [],
      autoEnter: true,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="h-full flex flex-col bg-[#0b0e14] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-800/80 bg-[#0d111a]/70 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">Command Snippets</h1>
          <p className="text-xs text-slate-400">
            Save reusable DevOps one-liners and execute them in one click on active terminals
          </p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
        >
          <Plus className="w-3.5 h-3.5" /> New Snippet
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {snippets.map((s) => (
            <div
              key={s.id}
              className="bg-[#111622] border border-slate-800 rounded-2xl p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-amber-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-white truncate">{s.name}</h3>
                    {s.category && (
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300">
                        {s.category}
                      </span>
                    )}
                  </div>
                  {s.description && (
                    <p className="text-xs text-slate-400 mt-1">{s.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {hasActiveTerminal && (
                    <button
                      onClick={() => onRun(s)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                    >
                      <Play className="w-3 h-3" /> Run
                    </button>
                  )}
                  <button
                    onClick={() => {
                      writeText(s.command)
                        .then(() => onNotify("success", "Command copied"))
                        .catch(() => {});
                    }}
                    className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
                    title="Copy command"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setEditing(structuredClone(s))}
                    className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDelete(s.id)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <pre className="p-3 rounded-xl bg-[#0b0e14] border border-slate-800/80 text-xs font-mono text-sky-300 overflow-x-auto whitespace-pre-wrap">
                {s.command}
              </pre>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editing.name.trim() || !editing.command.trim()) return;
              onSave(editing);
              setEditing(null);
            }}
            className="w-full max-w-lg bg-[#111622] border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#151c2c] border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">
                {editing.id ? "Edit Snippet" : "New Snippet"}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Name *</label>
                  <input
                    required
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Category</label>
                  <input
                    value={editing.category}
                    onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Description</label>
                <input
                  value={editing.description}
                  onChange={(e) =>
                    setEditing({ ...editing, description: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Command *</label>
                <textarea
                  required
                  rows={4}
                  value={editing.command}
                  onChange={(e) => setEditing({ ...editing, command: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-sky-300 font-mono"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={editing.autoEnter}
                  onChange={(e) =>
                    setEditing({ ...editing, autoEnter: e.target.checked })
                  }
                  className="accent-indigo-500"
                />
                Automatically press Enter after sending command
              </label>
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
                Save Snippet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
