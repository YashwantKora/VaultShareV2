import { useEffect, useState } from "react";
import {
  Activity,
  Ban,
  CheckCircle2,
  Clock,
  FileText,
  KeyRound,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import type { VaultFileDetail } from "../types";
import { formatBytes, formatDateTime, RiskBadge, StatusBadge } from "./Badges";

interface FileDetailDrawerProps {
  fileId: string;
  onClose: () => void;
  onOpenVaultAware: (fileId: string) => void;
  onChanged: () => void;
}

export function FileDetailDrawer({
  fileId,
  onClose,
  onOpenVaultAware,
  onChanged,
}: FileDetailDrawerProps) {
  const [detail, setDetail] = useState<VaultFileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadDetail() {
    setLoading(true);
    try {
      const data = await api.getFileDetail(fileId);
      setDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load file details");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [fileId]);

  async function handleRevoke(shareId: string) {
    try {
      await api.revokeShare(shareId);
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to revoke share");
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex justify-end">
      <div className="w-full max-w-2xl bg-[#13131A] border-l-4 border-[#E4E4E7] h-full overflow-y-auto p-6 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b-2 border-zinc-700 pb-4">
          <div>
            <div className="text-xs font-mono uppercase text-[#38BDF8] font-bold mb-1">
              VAULT FILE INSPECTOR & AUDIT LOG
            </div>
            <h2 className="text-xl font-bold break-all">
              {detail?.originalName ?? "Loading..."}
            </h2>
            {detail && (
              <p className="text-xs font-mono text-zinc-400 mt-1">
                {detail.mimeType} • {formatBytes(detail.sizeBytes)} • SHA-256:{" "}
                {detail.sha256.slice(0, 14)}...
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-[#1B1B24] brutal-btn"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && (
          <div className="p-6 border-2 border-zinc-700 font-mono text-sm text-zinc-400">
            Decrypting metadata & audit timeline...
          </div>
        )}

        {error && (
          <div className="p-3 border-2 border-[#FB7185] bg-[#FB7185]/15 text-[#FB7185] font-mono text-sm">
            {error}
          </div>
        )}

        {detail && (
          <>
            {/* VaultBrief */}
            <section className="p-4 border-2 border-[#38BDF8] bg-[#09090B]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-[#38BDF8]">
                  <FileText className="w-4 h-4" />
                  VaultBrief Summary ({detail.briefCategory ?? "File"})
                </div>
                <span className="text-[11px] font-mono uppercase px-2 py-0.5 border border-zinc-700 text-zinc-400">
                  {detail.briefMode ?? "auto"}
                </span>
              </div>
              <p className="text-sm text-zinc-200 leading-relaxed mb-3">
                {detail.briefSummary ?? "No summary generated."}
              </p>
              {Array.isArray(detail.briefKeyPoints) && detail.briefKeyPoints.length > 0 && (
                <ul className="space-y-1 text-xs text-zinc-300 font-mono list-disc list-inside">
                  {detail.briefKeyPoints.map((point, idx) => (
                    <li key={idx}>{point}</li>
                  ))}
                </ul>
              )}
            </section>

            {/* VaultScan */}
            {detail.aiScan && (
              <section className="p-4 border-2 border-[#FACC15] bg-[#09090B]">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase text-[#FACC15]">
                    <ShieldAlert className="w-4 h-4" />
                    VaultScan Findings ({detail.aiScan.scanMode})
                  </div>
                  <RiskBadge risk={detail.aiScan.riskLevel} />
                </div>
                <p className="text-sm text-zinc-300 mb-3">{detail.aiScan.summary}</p>
                {detail.aiScan.findings.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs font-mono text-[#A3E635]">
                    <CheckCircle2 className="w-4 h-4" />
                    No sensitive entities flagged.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.aiScan.findings.map((f, i) => (
                      <div
                        key={i}
                        className="p-2.5 border border-zinc-700 bg-[#13131A] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-xs font-bold text-zinc-100">
                            {f.label}{" "}
                            <span className="text-zinc-400 font-mono">
                              ({f.category} × {f.count})
                            </span>
                          </div>
                          <div className="text-xs font-mono text-zinc-400">
                            Redacted sample: {f.redactedSample}
                          </div>
                        </div>
                        <RiskBadge risk={f.severity} />
                      </div>
                    ))}
                  </div>
                )}
                <div className="mt-3 pt-3 border-t border-zinc-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenVaultAware(detail.id)}
                    className="px-3 py-1.5 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-[#38BDF8] brutal-btn flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Ask VaultAware About This File
                  </button>
                </div>
              </section>
            )}

            {/* Active & Past Shares */}
            <section>
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-zinc-300 mb-3">
                Recipient Access Controls ({detail.shares.length})
              </h3>
              {detail.shares.length === 0 ? (
                <div className="p-4 border-2 border-dashed border-zinc-700 text-xs font-mono text-zinc-400">
                  Not shared with anyone yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {detail.shares.map((s) => (
                    <div
                      key={s.id}
                      className="p-3 border-2 border-zinc-700 bg-[#09090B] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm">{s.recipient?.name}</span>
                          <span className="text-xs font-mono text-zinc-400">
                            {s.recipient?.email}
                          </span>
                          <StatusBadge status={s.status} />
                          <span className="px-2 py-0.5 text-[11px] font-mono font-bold border border-zinc-600 bg-[#1B1B24]">
                            {s.permission}
                          </span>
                          {s.hasPassword && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono border border-[#FACC15] text-[#FACC15]">
                              <KeyRound className="w-3 h-3" />
                              PIN
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-zinc-400 flex items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Expires {formatDateTime(s.expiresAt)}
                          </span>
                          <span>Views/Downloads: {s.accessCount}</span>
                        </div>
                      </div>

                      {s.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(s.id)}
                          className="px-3 py-1.5 text-xs font-mono font-bold uppercase bg-[#FB7185] text-[#09090B] border-2 border-[#09090B] brutal-btn flex items-center gap-1"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          Revoke Now
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Audit Trail */}
            <section>
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-zinc-300 mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#A3E635]" />
                Immutable Audit Trail
              </h3>
              <div className="border-2 border-zinc-700 bg-[#09090B] divide-y divide-zinc-800">
                {detail.auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                  >
                    <div>
                      <span className="font-bold text-[#A3E635]">{log.action}</span>{" "}
                      <span className="text-zinc-300">by {log.actor.email}</span>
                    </div>
                    <span className="text-zinc-500">{formatDateTime(log.createdAt)}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
