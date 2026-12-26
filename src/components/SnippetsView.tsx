import React, { useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Code2, Copy, Edit3, Play, Plus, Trash2, X } from "lucide-react";
import type { SnippetEntry } from "../types";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
} from "./liquid-glass";
import { Switch } from "./liquid-glass/controls/Switch";

interface Props {
  snippets: SnippetEntry[];
  hasActiveTerminal: boolean;
  onSave: (snippet: SnippetEntry) => void;
  onDelete: (snippetId: string) => void;
  onRun: (snippet: SnippetEntry) => void;
  onNotify: (
    type: "info" | "success" | "error" | "warning",
    title: string,
    detail?: string
  ) => void;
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
    <div className="h-full flex flex-col overflow-hidden">
      <div className="px-6 py-4 nx-header flex items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            Command Snippets
          </h1>
          <p className="text-xs text-slate-300/75 mt-0.5">
            Save reusable DevOps one-liners and execute them in one click on active terminals
          </p>
        </div>
        <GlassButton
          material="tinted"
          size="md"
          icon={<Plus />}
          iconPosition="start"
          onClick={openNew}
          className="bg-indigo-600 text-white"
        >
          New Snippet
        </GlassButton>
      </div>

      <div className="flex-1 overflow-y-auto p-6 pb-28">
        {snippets.length === 0 ? (
          <div className="h-full flex items-center justify-center py-10">
            <GlassCard className="w-full max-w-md rounded-[30px] p-8 text-center">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300 mb-4">
                <Code2 className="w-8 h-8" />
              </div>
              <h2 className="text-base font-semibold text-white">No snippets yet</h2>
              <p className="text-xs text-slate-300/80 mt-1.5 leading-relaxed">
                Store frequent Docker, systemd, or diagnostic commands and launch them directly inside any SSH or Local shell tab.
              </p>
            </GlassCard>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {snippets.map((s) => (
              <div
                key={s.id}
                className="nx-panel nx-panel-hover rounded-[24px] p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Code2 className="w-4 h-4 text-amber-300 shrink-0" />
                      <h3 className="text-sm font-semibold text-white truncate">
                        {s.name}
                      </h3>
                      {s.category && (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.08] text-[10px] text-slate-200">
                          {s.category}
                        </span>
                      )}
                    </div>
                    {s.description && (
                      <p className="text-xs text-slate-300/75 mt-1">{s.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {hasActiveTerminal && (
                      <GlassButton
                        material="tinted"
                        size="sm"
                        icon={<Play />}
                        iconPosition="start"
                        onClick={() => onRun(s)}
                        className="bg-emerald-600 text-white"
                      >
                        Run
                      </GlassButton>
                    )}
                    <GlassButtonGroup size="sm" aria-label={`Snippet ${s.name} actions`}>
                      <GlassButtonGroupItem
                        aria-label="Copy command"
                        title="Copy command"
                        onClick={() => {
                          writeText(s.command)
                            .then(() => onNotify("success", "Command copied"))
                            .catch(() => {});
                        }}
                      >
                        <Copy />
                      </GlassButtonGroupItem>
                      <GlassButtonGroupItem
                        aria-label="Edit snippet"
                        title="Edit snippet"
                        onClick={() => setEditing(structuredClone(s))}
                      >
                        <Edit3 />
                      </GlassButtonGroupItem>
                      <GlassButtonGroupSeparator />
                      <GlassButtonGroupItem
                        aria-label="Delete snippet"
                        title="Delete snippet"
                        onClick={() => onDelete(s.id)}
                        className="text-rose-300"
                      >
                        <Trash2 />
                      </GlassButtonGroupItem>
                    </GlassButtonGroup>
                  </div>
                </div>

                <pre className="p-3.5 rounded-2xl bg-black/40 border border-white/[0.08] text-xs font-mono text-sky-300 overflow-x-auto whitespace-pre-wrap">
                  {s.command}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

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
                if (!editing.name.trim() || !editing.command.trim()) return;
                onSave(editing);
                setEditing(null);
              }}
              className="text-xs"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
                <h3 className="text-sm font-semibold text-white">
                  {editing.id ? "Edit Snippet" : "New Snippet"}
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
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-slate-300 font-medium">Name *</label>
                    <input
                      required
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-slate-300 font-medium">Category</label>
                    <input
                      value={editing.category}
                      onChange={(e) =>
                        setEditing({ ...editing, category: e.target.value })
                      }
                      className="w-full px-3 py-2.5 rounded-xl nx-field"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-medium">Description</label>
                  <input
                    value={editing.description}
                    onChange={(e) =>
                      setEditing({ ...editing, description: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl nx-field"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-slate-300 font-medium">Command *</label>
                  <textarea
                    required
                    rows={4}
                    value={editing.command}
                    onChange={(e) => setEditing({ ...editing, command: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl nx-field text-sky-300 font-mono"
                  />
                </div>
                <Switch
                  size="sm"
                  color="#6366f1"
                  checked={editing.autoEnter}
                  onChange={(checked) => setEditing({ ...editing, autoEnter: checked })}
                  label="Automatically press Enter after sending command"
                />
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
                  Save Snippet
                </GlassButton>
              </div>
            </form>
          </GlassCard>
        </div>
      )}
    </div>
  );
};
