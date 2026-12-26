import React from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import type { HostKeyPrompt } from "../types";

interface Props {
  prompt: HostKeyPrompt;
  onDecision: (accept: boolean) => void;
}

export const HostKeyModal: React.FC<Props> = ({ prompt, onDecision }) => {
  const isMismatch = prompt.status === "mismatch";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden bg-[#111622] ${
          isMismatch ? "border-rose-500/70" : "border-sky-500/50"
        }`}
      >
        <div
          className={`flex items-center gap-3 px-5 py-4 border-b ${
            isMismatch
              ? "bg-rose-950/50 border-rose-500/40"
              : "bg-sky-950/30 border-slate-800"
          }`}
        >
          {isMismatch ? (
            <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-6 h-6 text-sky-400 shrink-0" />
          )}
          <div>
            <h3 className="text-sm font-bold text-white">
              {isMismatch
                ? "WARNING: Remote Host Key Has Changed!"
                : "Verify SSH Host Authenticity"}
            </h3>
            <p className="text-xs text-slate-400">{prompt.hostPort}</p>
          </div>
        </div>

        <div className="p-5 space-y-3 text-xs">
          {isMismatch ? (
            <p className="text-rose-200 leading-relaxed">
              The server presented a different cryptographic host key than the one
              stored in your vault. This could indicate a Man-in-the-Middle attack or a
              freshly reinstalled server.
            </p>
          ) : (
            <p className="text-slate-300 leading-relaxed">
              This is the first time you are connecting to{" "}
              <span className="font-mono text-white">{prompt.hostPort}</span>. Verify
              the SHA-256 fingerprint below before trusting this host.
            </p>
          )}

          <div className="p-3 rounded-xl bg-[#0b0e14] border border-slate-800 space-y-1.5 font-mono">
            <div className="text-slate-500">Algorithm: {prompt.algorithm}</div>
            <div className="text-sky-300 break-all">
              Presented: {prompt.fingerprint}
            </div>
            {prompt.previousFingerprint && (
              <div className="text-rose-400 break-all">
                Previous:  {prompt.previousFingerprint}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 bg-[#151c2c] border-t border-slate-800">
          <button
            onClick={() => onDecision(false)}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            Reject & Disconnect
          </button>
          <button
            onClick={() => onDecision(true)}
            className={`px-4 py-2 rounded-lg text-white text-xs font-semibold ${
              isMismatch
                ? "bg-rose-600 hover:bg-rose-500"
                : "bg-sky-600 hover:bg-sky-500"
            }`}
          >
            {isMismatch ? "Update Trusted Key & Connect" : "Trust & Connect"}
          </button>
        </div>
      </div>
    </div>
  );
};
