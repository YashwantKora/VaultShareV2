import { useState, type FormEvent } from "react";
import { Lock, ShieldCheck, KeyRound, EyeOff } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { User } from "../types";

export function AuthPage({ onAuth }: { onAuth: (user: User) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user =
        mode === "register"
          ? await api.register({ name, email, password })
          : await api.login({ email, password });
      onAuth(user);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : "Authentication failed"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid md:grid-cols-2 gap-6 items-stretch">
        <div className="brutal-card-lime p-7 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 bg-[#A3E635] text-[#09090B] px-3 py-1 border-2 border-[#09090B] font-mono text-xs font-bold uppercase tracking-widest mb-6">
              <ShieldCheck className="w-4 h-4" />
              ZERO-TRUST VAULT
            </div>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-none mb-4">
              VAULT<span className="text-[#A3E635]">SHARE</span>
            </h1>
            <p className="text-zinc-300 text-base leading-relaxed mb-6">
              AI-powered secure file sharing built for controlled access, verifiable expiry,
              and responsible handling of sensitive digital information.
            </p>
          </div>

          <div className="space-y-3 text-sm font-mono">
            <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <Lock className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">AES-256-GCM ENVELOPE CRYPTO</div>
                <div className="text-zinc-400 text-xs">
                  Unique 256-bit DEK per file with AEAD tamper verification.
                </div>
              </div>
            </div>
            <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <KeyRound className="w-4 h-4 text-[#FACC15] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">ARGON2ID + HTTPONLY ROTATION</div>
                <div className="text-zinc-400 text-xs">
                  Memory-hard password hashing & revocable refresh sessions.
                </div>
              </div>
            </div>
            <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <EyeOff className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">VAULTSCAN • VAULTBRIEF • VAULTAWARE</div>
                <div className="text-zinc-400 text-xs">
                  Sensitivity detection, concise briefs & security guidance.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="brutal-card p-7 flex flex-col justify-center">
          <div className="flex gap-2 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 py-2.5 font-bold uppercase text-sm tracking-wider brutal-btn ${
                mode === "login"
                  ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                  : "bg-[#1B1B24] text-zinc-300"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`flex-1 py-2.5 font-bold uppercase text-sm tracking-wider brutal-btn ${
                mode === "register"
                  ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                  : "bg-[#1B1B24] text-zinc-300"
              }`}
            >
              Register
            </button>
          </div>

          <h2 className="text-2xl font-bold mb-1">
            {mode === "login" ? "Unlock Your Vault" : "Create Registered Account"}
          </h2>
          <p className="text-zinc-400 text-sm mb-6">
            {mode === "login"
              ? "Access encrypted files, manage shares, and audit activity."
              : "Only registered users can send or open VaultShare files."}
          </p>

          {error && (
            <div className="mb-4 p-3 border-2 border-[#FB7185] bg-[#FB7185]/15 text-[#FB7185] text-sm font-mono font-semibold">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alice Morgan"
                  className="w-full px-3.5 py-2.5 brutal-input text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alice@university.edu"
                className="w-full px-3.5 py-2.5 brutal-input text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full px-3.5 py-2.5 brutal-input text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 mt-2 font-bold uppercase tracking-wider text-sm brutal-btn-lime disabled:opacity-50"
            >
              {loading
                ? "Processing..."
                : mode === "login"
                ? "Enter Vault ->"
                : "Create Vault Account ->"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
