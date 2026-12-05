import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, MailCheck, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { User } from "../types";

type AuthMode = "login" | "register" | "forgot" | "reset";

export function AuthPage({ onAuth }: { onAuth: (user: User) => void }) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setNotice(null);
    setShowPassword(false);
    setShowNewPassword(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === "register") {
        const user = await api.register({ name, email, password });
        onAuth(user);
      } else if (mode === "login") {
        const user = await api.login({ email, password });
        onAuth(user);
      } else if (mode === "forgot") {
        const res = await api.forgotPassword(email);
        setNotice(res.message);
        setOtp("");
        setNewPassword("");
        setMode("reset");
      } else {
        const res = await api.resetPassword({ email, otp, newPassword });
        setNotice(res.message);
        setPassword("");
        setOtp("");
        setNewPassword("");
        setMode("login");
      }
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
            {/* <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <Lock className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">AES-256-GCM ENVELOPE CRYPTO</div>
                <div className="text-zinc-400 text-xs">
                  Unique 256-bit DEK per file with AEAD tamper verification.
                </div>
              </div>
            </div> */}
            {/* <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <KeyRound className="w-4 h-4 text-[#FACC15] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">ARGON2ID + HTTPONLY ROTATION</div>
                <div className="text-zinc-400 text-xs">
                  Memory-hard password hashing & revocable refresh sessions.
                </div>
              </div>
            </div> */}
            {/* <div className="border-2 border-zinc-700 bg-[#09090B] p-3 flex items-start gap-3">
              <EyeOff className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-zinc-100">VAULTSCAN • VAULTBRIEF • VAULTAWARE</div>
                <div className="text-zinc-400 text-xs">
                  Sensitivity detection, concise briefs & security guidance.
                </div>
              </div>
            </div> */}
          </div>
        </div>

        <div className="brutal-card p-7 flex flex-col justify-center">
          {(mode === "login" || mode === "register") ? (
            <div className="flex gap-2 mb-6">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`flex-1 py-2.5 font-bold uppercase text-sm tracking-wider brutal-btn ${mode === "login"
                  ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                  : "bg-[#1B1B24] text-zinc-300"
                  }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={`flex-1 py-2.5 font-bold uppercase text-sm tracking-wider brutal-btn ${mode === "register"
                  ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                  : "bg-[#1B1B24] text-zinc-300"
                  }`}
              >
                Register
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="self-start mb-5 px-3 py-1.5 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-zinc-200 brutal-btn flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sign In
            </button>
          )}

          <h2 className="text-2xl font-bold mb-1">
            {mode === "login" && "Unlock Your Vault"}
            {mode === "register" && "Create Registered Account"}
            {mode === "forgot" && "Reset Password via OTP"}
            {mode === "reset" && "Verify OTP & Set Password"}
          </h2>
          <p className="text-zinc-400 text-sm mb-6">
            {mode === "login" && "Access encrypted files, manage shares, and audit activity."}
            {mode === "register" && "Only registered users can send or open VaultShare files."}
            {mode === "forgot" &&
              "Enter your account email. We'll send a single-use 6-digit verification code valid for 10 minutes."}
            {mode === "reset" &&
              "Enter the 6-digit code from your email and choose a strong new password."}
          </p>

          {notice && (
            <div className="mb-4 p-3 border-2 border-[#A3E635] bg-[#A3E635]/15 text-[#A3E635] text-sm font-mono font-semibold flex items-start gap-2">
              <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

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

            {(mode === "login" || mode === "register") && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300">
                    Password
                  </label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-xs font-mono text-[#38BDF8] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-3.5 pr-11 py-2.5 brutal-input text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-[#A3E635]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === "reset" && (
              <>
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                    6-Digit Verification Code (OTP)
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    className="w-full px-3.5 py-2.5 brutal-input text-sm font-mono tracking-[0.35em]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full pl-3.5 pr-11 py-2.5 brutal-input text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-[#A3E635]"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 mt-2 font-bold uppercase tracking-wider text-sm brutal-btn-lime disabled:opacity-50"
            >
              {loading
                ? "Processing..."
                : mode === "login"
                  ? "Enter Vault ->"
                  : mode === "register"
                    ? "Create Vault Account ->"
                    : mode === "forgot"
                      ? "Send Reset OTP ->"
                      : "Verify OTP & Reset Password ->"}
            </button>

            {mode === "reset" && (
              <button
                type="button"
                onClick={() => switchMode("forgot")}
                className="w-full py-2 text-xs font-mono text-zinc-400 hover:text-zinc-200"
              >
                Need a fresh OTP? Request another code
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
