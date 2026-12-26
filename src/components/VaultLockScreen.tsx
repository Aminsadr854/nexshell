import React, { useState } from "react";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import { AmbientBackdrop } from "./AmbientBackdrop";
import { GlassActionButton, GlassCard } from "./liquid-glass";
import { GlassInput } from "./liquid-glass/glass-input";

interface Props {
  onUnlock: (password: string) => Promise<void>;
}

export const VaultLockScreen: React.FC<Props> = ({ onUnlock }) => {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const attemptUnlock = async () => {
    if (!password) {
      setError("Please enter your master password.");
      throw new Error("Empty password");
    }
    setError(null);
    try {
      await onUnlock(password);
    } catch (err) {
      setError(String(err));
      throw err;
    }
  };

  return (
    <div className="relative h-screen w-screen flex items-center justify-center p-6 overflow-hidden">
      <AmbientBackdrop />

      <GlassCard
        surface="hybrid"
        className="relative z-10 w-full max-w-md rounded-[32px] p-7 text-center"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            attemptUnlock().catch(() => {});
          }}
          className="space-y-5"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-sky-400/25 via-indigo-500/25 to-purple-500/30 border border-white/20 text-indigo-300 shadow-lg">
            <Lock className="w-7 h-7" />
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              NexShell Vault Locked
            </h1>
            <p className="text-xs text-slate-300/80 mt-1.5 leading-relaxed">
              Enter your master password to decrypt hosts, SSH keys, and RDP credentials with Argon2id + AES-256-GCM.
            </p>
          </div>

          <GlassInput
            type="password"
            size="lg"
            autoFocus
            value={password}
            onValueChange={(val) => {
              setPassword(val);
              if (error) setError(null);
            }}
            start={<KeyRound />}
            placeholder="Master Password"
            clearLabel="Clear password"
            className="!w-full"
          />

          {error && (
            <div className="text-xs text-rose-200 bg-rose-500/18 border border-rose-400/35 rounded-2xl px-3.5 py-2.5 text-left">
              {error}
            </div>
          )}

          <div className="flex justify-center pt-1">
            <GlassActionButton
              material="tinted"
              size="lg"
              className="w-full bg-indigo-500 text-white"
              pendingLabel="Decrypting..."
              successLabel="Unlocked"
              errorLabel="Try Again"
              icon={<ShieldCheck />}
              onAction={attemptUnlock}
              resetAfter={1800}
            >
              Unlock Vault
            </GlassActionButton>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};
