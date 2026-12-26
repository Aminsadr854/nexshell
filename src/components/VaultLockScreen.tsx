import React, { useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";

interface Props {
  onUnlock: (password: string) => Promise<void>;
}

export const VaultLockScreen: React.FC<Props> = ({ onUnlock }) => {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setLoading(true);
    setError(null);
    try {
      await onUnlock(password);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[#0b0e14] p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-[#111622] border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4 text-center"
      >
        <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
          <Lock className="w-7 h-7" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-white">NexShell Vault Locked</h1>
          <p className="text-xs text-slate-400 mt-1">
            Enter your master password to decrypt hosts, SSH keys, and RDP credentials.
          </p>
        </div>

        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Master Password"
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0e14] border border-slate-700 text-sm text-white focus:outline-none focus:border-indigo-500"
        />

        {error && (
          <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold transition"
        >
          <ShieldCheck className="w-4 h-4" />
          {loading ? "Decrypting (Argon2id)..." : "Unlock Vault"}
        </button>
      </form>
    </div>
  );
};
