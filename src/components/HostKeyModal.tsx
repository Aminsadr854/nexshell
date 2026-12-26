import React from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import type { HostKeyPrompt } from "../types";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
} from "./liquid-glass/glass-dialog";

interface Props {
  prompt: HostKeyPrompt;
  onDecision: (accept: boolean) => void;
}

export const HostKeyModal: React.FC<Props> = ({ prompt, onDecision }) => {
  const isMismatch = prompt.status === "mismatch";

  return (
    <GlassDialog
      alert
      open
      onOpenChange={(open) => {
        if (!open) onDecision(false);
      }}
    >
      <GlassDialogContent className="!w-[min(30rem,calc(100%-2rem))]">
        <GlassDialogIcon
          className={
            isMismatch
              ? "!bg-rose-500/20 text-rose-300"
              : "!bg-sky-500/20 text-sky-300"
          }
        >
          {isMismatch ? <AlertTriangle /> : <ShieldCheck />}
        </GlassDialogIcon>

        <GlassDialogTitle>
          {isMismatch
            ? "Remote Host Key Has Changed!"
            : "Verify SSH Host Authenticity"}
        </GlassDialogTitle>

        <GlassDialogDescription>
          {isMismatch
            ? `The server at ${prompt.hostPort} presented a different cryptographic host key than the one stored in your vault. Confirm this is expected before trusting.`
            : `First connection to ${prompt.hostPort}. Verify the SHA-256 fingerprint below before trusting this server.`}
        </GlassDialogDescription>

        <div className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-1.5 font-mono text-xs">
          <div className="text-slate-400">Algorithm: {prompt.algorithm}</div>
          <div className="text-sky-300 break-all">
            Presented: {prompt.fingerprint}
          </div>
          {prompt.previousFingerprint && (
            <div className="text-rose-300 break-all">
              Previous: {prompt.previousFingerprint}
            </div>
          )}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose
            variant="quiet"
            onClick={() => onDecision(false)}
          >
            Reject
          </GlassDialogClose>
          <GlassDialogClose
            variant={isMismatch ? "destructive" : "solid"}
            onClick={() => onDecision(true)}
          >
            {isMismatch ? "Update Key & Connect" : "Trust & Connect"}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
};
