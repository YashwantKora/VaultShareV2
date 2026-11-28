import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  KeyRound,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import type { SharePermission, User, VaultFile } from "../types";
import { RiskBadge } from "./Badges";

interface ShareModalProps {
  file: VaultFile;
  onClose: () => void;
  onShared: () => void;
}

export function ShareModal({ file, onClose, onShared }: ShareModalProps) {
  const scan = file.aiScan;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [permission, setPermission] = useState<SharePermission>(
    scan?.recommendedPermission ?? "VIEW"
  );
  const [expiryPreset, setExpiryPreset] = useState<string>(
    String(scan?.recommendedExpiryHours ?? 24)
  );
  const [customDateTime, setCustomDateTime] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const users = await api.searchUsers(query);
        if (active) setResults(users);
      } catch {
        if (active) setResults([]);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  async function handleShare(e: FormEvent) {
    e.preventDefault();
    if (!selectedUser) {
      setError("Please select a registered recipient.");
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await api.createShare({
        fileId: file.id,
        recipientId: selectedUser.id,
        permission,
        ...(expiryPreset === "custom"
          ? { expiresAt: new Date(customDateTime).toISOString() }
          : { expiresInHours: Number(expiryPreset) }),
        ...(password.trim() ? { password: password.trim() } : {}),
      });
      onShared();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create share");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl brutal-card-lime p-6 my-8">
        <div className="flex items-start justify-between gap-4 border-b-2 border-zinc-700 pb-4 mb-5">
          <div>
            <div className="text-xs font-mono uppercase text-[#A3E635] font-bold mb-1">
              CONFIGURE CONTROLLED SHARE
            </div>
            <h3 className="text-xl font-bold break-all">{file.originalName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 bg-[#1B1B24] brutal-btn text-zinc-200"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {scan && (
          <div className="mb-5 p-4 border-2 border-zinc-600 bg-[#09090B]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-[#38BDF8]">
                <AlertTriangle className="w-4 h-4" />
                VaultScan Assessment ({scan.scanMode})
              </div>
              <RiskBadge risk={scan.riskLevel} />
            </div>
            <p className="text-sm text-zinc-300 mb-3">{scan.summary}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800">
              <span className="text-xs font-mono text-zinc-400">
                Recommended:{" "}
                <strong className="text-[#A3E635]">{scan.recommendedPermission}</strong> •{" "}
                <strong className="text-[#FACC15]">{scan.recommendedExpiryHours}h</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setPermission(scan.recommendedPermission);
                  setExpiryPreset(String(scan.recommendedExpiryHours));
                }}
                className="px-2.5 py-1 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-[#A3E635] brutal-btn flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Apply Safe Defaults
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 border-2 border-[#FB7185] bg-[#FB7185]/15 text-[#FB7185] text-sm font-mono font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleShare} className="space-y-5">
          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
              1. Registered Recipient
            </label>
            {selectedUser ? (
              <div className="flex items-center justify-between p-3 border-2 border-[#A3E635] bg-[#A3E635]/10">
                <div>
                  <div className="font-bold text-sm flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#A3E635]" />
                    {selectedUser.name}
                  </div>
                  <div className="text-xs font-mono text-zinc-400">{selectedUser.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="px-2.5 py-1 text-xs font-mono uppercase bg-[#1B1B24] brutal-btn"
                >
                  Change
                </button>
              </div>
            ) : (
              <div>
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search registered user by name or email..."
                    className="w-full pl-9 pr-3 py-2.5 brutal-input text-sm"
                  />
                </div>
                <div className="mt-2 max-h-36 overflow-y-auto border-2 border-zinc-700 bg-[#09090B] divide-y divide-zinc-800">
                  {results.length === 0 ? (
                    <div className="p-3 text-xs font-mono text-zinc-500">
                      No other registered users matched. Register a second account to test sharing.
                    </div>
                  ) : (
                    results.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setSelectedUser(u)}
                        className="w-full text-left px-3 py-2 hover:bg-[#1B1B24] flex items-center justify-between"
                      >
                        <span className="text-sm font-semibold">{u.name}</span>
                        <span className="text-xs font-mono text-zinc-400">{u.email}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                2. Permission Level
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPermission("VIEW")}
                  className={`p-2.5 text-xs font-mono font-bold uppercase brutal-btn flex items-center justify-center gap-1.5 ${
                    permission === "VIEW"
                      ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                      : "bg-[#1B1B24] text-zinc-300"
                  }`}
                >
                  <Eye className="w-4 h-4" />
                  View Only
                </button>
                <button
                  type="button"
                  onClick={() => setPermission("DOWNLOAD")}
                  className={`p-2.5 text-xs font-mono font-bold uppercase brutal-btn flex items-center justify-center gap-1.5 ${
                    permission === "DOWNLOAD"
                      ? "bg-[#FACC15] text-[#09090B] border-[#09090B]"
                      : "bg-[#1B1B24] text-zinc-300"
                  }`}
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                3. Expiry Window
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                <select
                  value={expiryPreset}
                  onChange={(e) => setExpiryPreset(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 brutal-input text-sm font-mono"
                >
                  <option value="1">1 Hour</option>
                  <option value="6">6 Hours</option>
                  <option value="24">24 Hours</option>
                  <option value="72">3 Days (72h)</option>
                  <option value="168">7 Days (168h)</option>
                  <option value="custom">Custom Date & Time</option>
                </select>
              </div>
            </div>
          </div>

          {expiryPreset === "custom" && (
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
                Custom Expiry Timestamp
              </label>
              <input
                type="datetime-local"
                required
                value={customDateTime}
                onChange={(e) => setCustomDateTime(e.target.value)}
                className="w-full px-3 py-2.5 brutal-input text-sm font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-zinc-300 mb-1.5">
              4. Optional Share Password (Argon2id Protected)
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
              <input
                type="password"
                minLength={4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank for registered-user check only (min 4 chars if set)"
                className="w-full pl-9 pr-3 py-2.5 brutal-input text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-mono font-bold uppercase bg-[#1B1B24] brutal-btn"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 text-xs font-mono font-bold uppercase brutal-btn-lime flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {loading ? "Encrypting Share..." : "Grant Controlled Access"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
