import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  Edit3,
  Eye,
  EyeOff,
  File,
  FileCode,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  RefreshCw,
  Save,
  Server,
  Shield,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, formatBytes } from "../api";
import type {
  SftpFileEntry,
  TransferProgressEvent,
  WorkspaceTab,
} from "../types";

interface Props {
  tab: WorkspaceTab;
  existingSshSessionId?: string;
  onSessionBound: (
    tabId: string,
    sessionId: string | undefined,
    status: WorkspaceTab["status"],
    errorMessage?: string
  ) => void;
  onNotify: (type: "info" | "success" | "error" | "warning", title: string, detail?: string) => void;
}

export const SftpTab: React.FC<Props> = ({
  tab,
  existingSshSessionId,
  onSessionBound,
  onNotify,
}) => {
  const sftpIdRef = useRef<string | undefined>(tab.sessionId);

  const [localPath, setLocalPath] = useState("");
  const [localEntries, setLocalEntries] = useState<SftpFileEntry[]>([]);
  const [localSelected, setLocalSelected] = useState<SftpFileEntry | null>(null);

  const [remotePath, setRemotePath] = useState(".");
  const [remoteEntries, setRemoteEntries] = useState<SftpFileEntry[]>([]);
  const [remoteSelected, setRemoteSelected] = useState<SftpFileEntry | null>(null);

  const [showHidden, setShowHidden] = useState(false);
  const [loadingRemote, setLoadingRemote] = useState(true);
  const [transfer, setTransfer] = useState<TransferProgressEvent | null>(null);

  // Inline Remote Text Editor modal state
  const [editorFile, setEditorFile] = useState<{ path: string; content: string } | null>(null);
  const [savingEditor, setSavingEditor] = useState(false);

  // Quick action prompt (mkdir / rename / chmod)
  const [promptModal, setPromptModal] = useState<{
    mode: "mkdir" | "rename" | "chmod";
    title: string;
    initialValue: string;
    target?: SftpFileEntry;
  } | null>(null);
  const [promptInput, setPromptInput] = useState("");

  const loadLocal = async (path?: string) => {
    try {
      const [canon, entries] = await api.sftpListLocal(path);
      setLocalPath(canon);
      setLocalEntries(entries);
      setLocalSelected(null);
    } catch (e) {
      onNotify("error", "Local browse failed", String(e));
    }
  };

  const loadRemote = async (path: string, idOverride?: string) => {
    const id = idOverride || sftpIdRef.current;
    if (!id) return;
    setLoadingRemote(true);
    try {
      const [canon, entries] = await api.sftpListRemote(id, path);
      setRemotePath(canon);
      setRemoteEntries(entries);
      setRemoteSelected(null);
    } catch (e) {
      onNotify("error", "Remote SFTP read failed", String(e));
    } finally {
      setLoadingRemote(false);
    }
  };

  useEffect(() => {
    let disposed = false;
    let unlistenProgress: (() => void) | null = null;

    const init = async () => {
      loadLocal();
      unlistenProgress = await listen<TransferProgressEvent>("sftp://progress", (e) => {
        setTransfer(e.payload);
        if (e.payload.done) {
          setTimeout(() => setTransfer(null), 2200);
        }
      });

      if (!tab.host) return;
      try {
        const [sid, initDir] = await api.sftpOpen(tab.host, existingSshSessionId);
        if (disposed) {
          api.sftpClose(sid).catch(() => {});
          return;
        }
        sftpIdRef.current = sid;
        onSessionBound(tab.id, sid, "connected");
        await loadRemote(initDir, sid);
      } catch (e) {
        const msg = String(e);
        onSessionBound(tab.id, undefined, "error", msg);
        setLoadingRemote(false);
      }
    };

    init();

    return () => {
      disposed = true;
      unlistenProgress?.();
      if (sftpIdRef.current) {
        api.sftpClose(sftpIdRef.current).catch(() => {});
        sftpIdRef.current = undefined;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parentDir = (p: string) => {
    if (!p || p === "/") return "/";
    const normalized = p.replace(/[/\\]+$/, "");
    const idx = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
    if (idx <= 0) return "/";
    return normalized.slice(0, idx);
  };

  const joinRemote = (dir: string, name: string) =>
    dir === "/" ? `/${name}` : `${dir.replace(/\/+$/, "")}/${name}`;

  const joinLocal = (dir: string, name: string) => {
    const sep = dir.includes("\\") ? "\\" : "/";
    return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
  };

  const handleUploadSelected = async (entry?: SftpFileEntry) => {
    const sid = sftpIdRef.current;
    if (!sid) return;
    let localFile = entry?.path;
    let fileName = entry?.name;

    if (!localFile) {
      const picked = await open({ multiple: false });
      if (!picked || typeof picked !== "string") return;
      localFile = picked;
      fileName = picked.split(/[/\\]/).pop() || "upload";
    }
    if (!fileName) return;

    try {
      await api.sftpUpload(sid, localFile, joinRemote(remotePath, fileName));
      onNotify("success", "Uploaded", fileName);
      loadRemote(remotePath);
    } catch (e) {
      onNotify("error", "Upload failed", String(e));
    }
  };

  const handleDownloadSelected = async (entry: SftpFileEntry, toCurrentLocal: boolean) => {
    const sid = sftpIdRef.current;
    if (!sid || entry.isDir) return;
    let destPath: string | null = null;
    if (toCurrentLocal && localPath) {
      destPath = joinLocal(localPath, entry.name);
    } else {
      destPath = await save({ defaultPath: entry.name });
    }
    if (!destPath) return;

    try {
      await api.sftpDownload(sid, entry.path, destPath);
      onNotify("success", "Downloaded", entry.name);
      loadLocal(localPath);
    } catch (e) {
      onNotify("error", "Download failed", String(e));
    }
  };

  const handleEditRemote = async (entry: SftpFileEntry) => {
    const sid = sftpIdRef.current;
    if (!sid || entry.isDir) return;
    try {
      const content = await api.sftpReadText(sid, entry.path);
      setEditorFile({ path: entry.path, content });
    } catch (e) {
      onNotify("error", "Cannot open file in editor", String(e));
    }
  };

  const handleSaveEditor = async () => {
    const sid = sftpIdRef.current;
    if (!sid || !editorFile) return;
    setSavingEditor(true);
    try {
      await api.sftpWriteText(sid, editorFile.path, editorFile.content);
      onNotify("success", "Remote file saved", editorFile.path);
      setEditorFile(null);
      loadRemote(remotePath);
    } catch (e) {
      onNotify("error", "Save failed", String(e));
    } finally {
      setSavingEditor(false);
    }
  };

  const handleDeleteRemote = async (entry: SftpFileEntry) => {
    const sid = sftpIdRef.current;
    if (!sid) return;
    try {
      await api.sftpRemove(sid, entry.path, entry.isDir);
      onNotify("success", "Deleted", entry.name);
      loadRemote(remotePath);
    } catch (e) {
      onNotify("error", "Delete failed", String(e));
    }
  };

  const submitPrompt = async () => {
    const sid = sftpIdRef.current;
    if (!sid || !promptModal) return;
    const val = promptInput.trim();
    if (!val) return;

    try {
      if (promptModal.mode === "mkdir") {
        await api.sftpMkdir(sid, joinRemote(remotePath, val));
        onNotify("success", "Folder created", val);
      } else if (promptModal.mode === "rename" && promptModal.target) {
        const newFull = joinRemote(parentDir(promptModal.target.path), val);
        await api.sftpRename(sid, promptModal.target.path, newFull);
        onNotify("success", "Renamed", val);
      } else if (promptModal.mode === "chmod" && promptModal.target) {
        const mode = parseInt(val, 8);
        if (Number.isNaN(mode)) {
          onNotify("error", "Invalid octal mode (e.g. 755 or 644)");
          return;
        }
        await api.sftpChmod(sid, promptModal.target.path, mode);
        onNotify("success", "Permissions updated", `chmod ${val}`);
      }
      setPromptModal(null);
      loadRemote(remotePath);
    } catch (e) {
      onNotify("error", "SFTP action failed", String(e));
    }
  };

  const filterHidden = (list: SftpFileEntry[]) =>
    showHidden ? list : list.filter((e) => !e.name.startsWith("."));

  return (
    <div className="flex flex-col h-full w-full bg-[#0b0e14] text-xs">
      {/* SFTP Top Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#111622] border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              tab.status === "connected" ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span className="font-semibold text-slate-200">
            Dual-Pane SFTP — {tab.title}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowHidden((h) => !h)}
            className={`flex items-center gap-1 px-2 py-1 rounded transition ${
              showHidden
                ? "bg-indigo-500/20 text-indigo-300"
                : "bg-slate-800/70 text-slate-400 hover:text-slate-200"
            }`}
          >
            {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Hidden Files
          </button>
          <button
            onClick={() => handleUploadSelected(undefined)}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600/90 hover:bg-sky-500 text-white font-medium transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload File...
          </button>
        </div>
      </div>

      {/* Live Transfer Bar */}
      {transfer && (
        <div className="flex items-center gap-3 px-4 py-1.5 bg-indigo-950/60 border-b border-indigo-500/30">
          <span className="font-medium text-indigo-200">
            {transfer.direction === "upload" ? "Uploading" : "Downloading"} {transfer.fileName}
          </span>
          <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all"
              style={{
                width: `${
                  transfer.totalBytes > 0
                    ? Math.min(100, (transfer.bytesTransferred / transfer.totalBytes) * 100)
                    : 100
                }%`,
              }}
            />
          </div>
          <span className="font-mono text-indigo-300">
            {formatBytes(transfer.bytesTransferred)} / {formatBytes(transfer.totalBytes)}
          </span>
        </div>
      )}

      {/* Dual Pane Split */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        {/* LEFT PANE: LOCAL FILESYSTEM */}
        <div className="flex flex-col min-h-0">
          <div className="flex items-center gap-1.5 px-3 py-2 bg-[#0f141f] border-b border-slate-800/70">
            <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-semibold text-slate-300 shrink-0">Local</span>
            <button
              onClick={() => loadLocal(parentDir(localPath))}
              className="p-1 rounded hover:bg-slate-800 text-slate-400"
              title="Parent folder"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => loadLocal(undefined)}
              className="p-1 rounded hover:bg-slate-800 text-slate-400"
              title="Home directory"
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            <input
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadLocal(localPath)}
              className="flex-1 min-w-0 bg-slate-900/90 border border-slate-800 rounded px-2 py-1 font-mono text-[11px] text-slate-300 focus:outline-none focus:border-indigo-500"
            />
            <button
              onClick={() => loadLocal(localPath)}
              className="p-1 rounded hover:bg-slate-800 text-slate-400"
              title="Refresh"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            {localSelected && !localSelected.isDir && (
              <button
                onClick={() => handleUploadSelected(localSelected)}
                className="flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30 transition"
                title="Upload selected local file to remote folder"
              >
                <span>Send</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#0d111a] text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-800/80">
                <tr>
                  <th className="py-1.5 px-3">Name</th>
                  <th className="py-1.5 px-2 text-right">Size</th>
                  <th className="py-1.5 px-2 hidden sm:table-cell">Perms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {filterHidden(localEntries).map((item) => (
                  <tr
                    key={item.path}
                    onClick={() => setLocalSelected(item)}
                    onDoubleClick={() => {
                      if (item.isDir) loadLocal(item.path);
                      else handleUploadSelected(item);
                    }}
                    className={`cursor-pointer transition ${
                      localSelected?.path === item.path
                        ? "bg-indigo-500/20 text-white"
                        : "hover:bg-slate-800/40 text-slate-300"
                    }`}
                  >
                    <td className="py-1.5 px-3 flex items-center gap-2 truncate max-w-[260px]">
                      {item.isDir ? (
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <File className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="truncate">{item.name}</span>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono text-[11px] text-slate-500">
                      {item.isDir ? "—" : formatBytes(item.size)}
                    </td>
                    <td className="py-1.5 px-2 font-mono text-[11px] text-slate-500 hidden sm:table-cell">
                      {item.permissionsText}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* RIGHT PANE: REMOTE SFTP SERVER */}
        <div className="flex flex-col min-h-0">
          <div className="flex items-center gap-1.5 px-3 py-2 bg-[#0f141f] border-b border-slate-800/70">
            <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="font-semibold text-sky-300 shrink-0">Remote</span>
            <button
              onClick={() => loadRemote(parentDir(remotePath))}
              className="p-1 rounded hover:bg-slate-800 text-slate-400"
              title="Parent folder"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <input
              value={remotePath}
              onChange={(e) => setRemotePath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadRemote(remotePath)}
              className="flex-1 min-w-0 bg-slate-900/90 border border-slate-800 rounded px-2 py-1 font-mono text-[11px] text-slate-200 focus:outline-none focus:border-sky-500"
            />
            <button
              onClick={() => {
                setPromptInput("");
                setPromptModal({
                  mode: "mkdir",
                  title: "Create Remote Directory",
                  initialValue: "",
                });
              }}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400"
              title="New remote directory"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => loadRemote(remotePath)}
              className="p-1 rounded hover:bg-slate-800 text-slate-400"
              title="Refresh remote directory"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRemote ? "animate-spin" : ""}`} />
            </button>
          </div>

          {/* Remote Selection Action Bar */}
          {remoteSelected && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121928] border-b border-slate-800/70">
              <span className="text-slate-400 truncate max-w-[160px] font-medium">
                {remoteSelected.name}
              </span>
              <div className="flex-1" />
              {!remoteSelected.isDir && (
                <>
                  <button
                    onClick={() => handleDownloadSelected(remoteSelected, true)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30"
                    title="Download to current Local pane"
                  >
                    <ArrowLeft className="w-3 h-3" /> Pull
                  </button>
                  <button
                    onClick={() => handleDownloadSelected(remoteSelected, false)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-300"
                    title="Save As..."
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleEditRemote(remoteSelected)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30"
                    title="Edit text file inline"
                  >
                    <FileCode className="w-3 h-3" /> Edit
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setPromptInput(remoteSelected.name);
                  setPromptModal({
                    mode: "rename",
                    title: `Rename ${remoteSelected.name}`,
                    initialValue: remoteSelected.name,
                    target: remoteSelected,
                  });
                }}
                className="p-1 rounded hover:bg-slate-800 text-slate-300"
                title="Rename"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  const oct = remoteSelected.permissions.toString(8).padStart(3, "0");
                  setPromptInput(oct);
                  setPromptModal({
                    mode: "chmod",
                    title: `Change Permissions (${remoteSelected.name})`,
                    initialValue: oct,
                    target: remoteSelected,
                  });
                }}
                className="p-1 rounded hover:bg-slate-800 text-slate-300"
                title="chmod permissions"
              >
                <Shield className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => handleDeleteRemote(remoteSelected)}
                className="p-1 rounded hover:bg-rose-500/20 text-rose-400"
                title="Delete"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex-1 overflow-auto">
            {tab.status === "error" ? (
              <div className="p-6 text-center text-rose-400 font-mono">{tab.errorMessage}</div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-[#0d111a] text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-800/80">
                  <tr>
                    <th className="py-1.5 px-3">Name</th>
                    <th className="py-1.5 px-2 text-right">Size</th>
                    <th className="py-1.5 px-2 hidden sm:table-cell">Perms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {filterHidden(remoteEntries).map((item) => (
                    <tr
                      key={item.path}
                      onClick={() => setRemoteSelected(item)}
                      onDoubleClick={() => {
                        if (item.isDir) loadRemote(item.path);
                        else handleEditRemote(item);
                      }}
                      className={`cursor-pointer transition ${
                        remoteSelected?.path === item.path
                          ? "bg-sky-500/20 text-white"
                          : "hover:bg-slate-800/40 text-slate-300"
                      }`}
                    >
                      <td className="py-1.5 px-3 flex items-center gap-2 truncate max-w-[260px]">
                        {item.isDir ? (
                          <Folder className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        ) : (
                          <File className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">{item.name}</span>
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-[11px] text-slate-500">
                        {item.isDir ? "—" : formatBytes(item.size)}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-500 hidden sm:table-cell">
                        {item.permissionsText}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Inline Remote Text File Editor Modal */}
      {editorFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-6">
          <div className="flex flex-col w-full max-w-4xl h-[80vh] bg-[#111622] border border-slate-700/80 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#151c2c] border-b border-slate-800">
              <div className="flex items-center gap-2 font-mono text-xs text-sky-300 truncate">
                <FileCode className="w-4 h-4 shrink-0" />
                {editorFile.path}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveEditor}
                  disabled={savingEditor}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingEditor ? "Saving..." : "Save to Server"}
                </button>
                <button
                  onClick={() => setEditorFile(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <textarea
              value={editorFile.content}
              onChange={(e) => setEditorFile({ ...editorFile, content: e.target.value })}
              spellCheck={false}
              className="flex-1 w-full p-4 bg-[#0b0e14] text-slate-200 font-mono text-xs leading-relaxed focus:outline-none resize-none"
            />
          </div>
        </div>
      )}

      {/* Quick Prompt Modal (mkdir / rename / chmod) */}
      {promptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-[#121826] border border-slate-700 rounded-xl p-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-100 mb-3">{promptModal.title}</h3>
            <input
              autoFocus
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitPrompt()}
              placeholder={promptModal.mode === "chmod" ? "e.g. 755" : "Enter name..."}
              className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-slate-100 font-mono text-xs focus:outline-none focus:border-indigo-500"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setPromptModal(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={submitPrompt}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
