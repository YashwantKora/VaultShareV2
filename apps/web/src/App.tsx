import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import {
  Ban,
  Bot,
  Eye,
  FileKey2,
  FolderLock,
  Inbox,
  KeyRound,
  LogOut,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { api, ApiError } from "./api/client";
import { AuthPage } from "./components/AuthPage";
import { formatBytes, formatDateTime, RiskBadge, StatusBadge } from "./components/Badges";
import { FileDetailDrawer } from "./components/FileDetailDrawer";
import { SecureViewerModal } from "./components/SecureViewerModal";
import { ShareModal } from "./components/ShareModal";
import { VaultAwareDrawer } from "./components/VaultAwareDrawer";
import type { ShareRecord, User, VaultFile } from "./types";

type Tab = "vault" | "sent" | "received";

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>("vault");
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [sentShares, setSentShares] = useState<ShareRecord[]>([]);
  const [receivedShares, setReceivedShares] = useState<ShareRecord[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);

  const [uploading, setUploading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const [shareTarget, setShareTarget] = useState<VaultFile | null>(null);
  const [detailFileId, setDetailFileId] = useState<string | null>(null);
  const [viewerShare, setViewerShare] = useState<ShareRecord | null>(null);
  const [vaultAwareOpen, setVaultAwareOpen] = useState(false);
  const [vaultAwareFileId, setVaultAwareFileId] = useState<string | undefined>(undefined);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [f, sent, rec, ai] = await Promise.all([
        api.listFiles(),
        api.listSentShares(),
        api.listReceivedShares(),
        api.getAiStatus(),
      ]);
      setFiles(f);
      setSentShares(sent);
      setReceivedShares(rec);
      setGeminiConfigured(ai.geminiConfigured);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : "Failed to load vault data");
    }
  }, []);

  useEffect(() => {
    api
      .refreshSession()
      .then((u) => {
        setUser(u);
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (user) {
      void loadWorkspaceData();
    }
  }, [user, loadWorkspaceData]);

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    e.target.value = "";
    if (!selected) return;

    setUploading(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const uploaded = await api.uploadFile(selected);
      setBannerNotice(
        `Encrypted "${uploaded.originalName}" (AES-256-GCM) & completed VaultScan (${uploaded.aiScan?.riskLevel ?? "LOW"}).`
      );
      await loadWorkspaceData();
      setShareTarget(uploaded);
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteFile(fileId: string) {
    try {
      await api.deleteFile(fileId);
      await loadWorkspaceData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : "Failed to delete file");
    }
  }

  async function handleRevoke(shareId: string) {
    try {
      await api.revokeShare(shareId);
      setBannerNotice("Share access immediately revoked.");
      await loadWorkspaceData();
    } catch (err) {
      setBannerError(err instanceof ApiError ? err.message : "Failed to revoke share");
    }
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setFiles([]);
    setSentShares([]);
    setReceivedShares([]);
  }

  async function handleLogoutAll() {
    await api.logoutAll();
    setUser(null);
    setFiles([]);
    setSentShares([]);
    setReceivedShares([]);
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center font-mono text-sm text-[#A3E635]">
        INITIALIZING VAULTSHARE...
      </div>
    );
  }

  if (!user) {
    return <AuthPage onAuth={(u) => setUser(u)} />;
  }

  const activeOutCount = sentShares.filter((s) => s.status === "ACTIVE").length;
  const highRiskCount = files.filter(
    (f) => f.aiScan?.riskLevel === "HIGH" || f.aiScan?.riskLevel === "CRITICAL"
  ).length;
  const activeInCount = receivedShares.filter((s) => s.status === "ACTIVE").length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="border-b-2 border-[#E4E4E7] bg-[#13131A] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#A3E635] text-[#09090B] border-2 border-[#09090B]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight leading-none">
                VAULT<span className="text-[#A3E635]">SHARE</span>
              </div>
              <div className="text-[11px] font-mono text-zinc-400">
                AES-256-GCM • {geminiConfigured ? "GEMINI 3.8 FLASH ACTIVE" : "LOCAL SCANNER MODE"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setVaultAwareFileId(undefined);
                setVaultAwareOpen(true);
              }}
              className="px-3.5 py-2 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-[#38BDF8] border-2 border-[#38BDF8] brutal-btn flex items-center gap-1.5"
            >
              <Bot className="w-4 h-4" />
              VaultAware AI
            </button>

            <div className="px-3 py-1.5 border-2 border-zinc-700 bg-[#09090B] text-xs font-mono">
              <span className="text-zinc-400">USER:</span>{" "}
              <span className="font-bold text-zinc-100">{user.email}</span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-2 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-zinc-200 brutal-btn flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>

            <button
              type="button"
              onClick={handleLogoutAll}
              title="Revoke all active sessions on all devices"
              className="px-3 py-2 text-xs font-mono font-bold uppercase bg-[#1B1B24] text-[#FB7185] border-2 border-[#FB7185] brutal-btn"
            >
              Sign Out All
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="brutal-card-lime p-4">
            <div className="text-[11px] font-mono uppercase text-zinc-400">Vaulted Files</div>
            <div className="text-3xl font-bold mt-1">{files.length}</div>
          </div>
          <div className="brutal-card p-4">
            <div className="text-[11px] font-mono uppercase text-zinc-400">Active Outbound Shares</div>
            <div className="text-3xl font-bold mt-1 text-[#A3E635]">{activeOutCount}</div>
          </div>
          <div className="brutal-card-yellow p-4">
            <div className="text-[11px] font-mono uppercase text-zinc-400">High/Critical Scans</div>
            <div className="text-3xl font-bold mt-1 text-[#FACC15]">{highRiskCount}</div>
          </div>
          <div className="brutal-card-cyan p-4">
            <div className="text-[11px] font-mono uppercase text-zinc-400">Shared With Me (Active)</div>
            <div className="text-3xl font-bold mt-1 text-[#38BDF8]">{activeInCount}</div>
          </div>
        </section>

        {/* Upload Bar */}
        <section className="brutal-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold flex items-center gap-2">
              <FileKey2 className="w-5 h-5 text-[#A3E635]" />
              Encrypt & Scan New File
            </h2>
            <p className="text-xs font-mono text-zinc-400 mt-1">
              Supports PDF, DOCX, TXT/MD/CSV/JSON/Code, PNG/JPG/WEBP (max 20 MB). Auto-runs
              VaultScan + VaultBrief on upload.
            </p>
          </div>

          <label className="cursor-pointer px-5 py-3 text-xs font-mono font-bold uppercase brutal-btn-lime flex items-center gap-2">
            <Upload className="w-4 h-4" />
            {uploading ? "Encrypting & Scanning..." : "Upload to Vault"}
            <input
              type="file"
              disabled={uploading}
              onChange={handleUpload}
              className="hidden"
              accept=".pdf,.docx,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.env,.log,.yaml,.yml,.png,.jpg,.jpeg,.webp"
            />
          </label>
        </section>

        {bannerError && (
          <div className="p-3.5 border-2 border-[#FB7185] bg-[#FB7185]/15 text-[#FB7185] font-mono text-sm font-semibold">
            {bannerError}
          </div>
        )}
        {bannerNotice && (
          <div className="p-3.5 border-2 border-[#A3E635] bg-[#A3E635]/15 text-[#A3E635] font-mono text-sm font-semibold">
            {bannerNotice}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("vault")}
            className={`px-4 py-2.5 text-xs font-mono font-bold uppercase brutal-btn flex items-center gap-2 ${
              tab === "vault"
                ? "bg-[#A3E635] text-[#09090B] border-[#09090B]"
                : "bg-[#13131A] text-zinc-300"
            }`}
          >
            <FolderLock className="w-4 h-4" />
            My Vault ({files.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("sent")}
            className={`px-4 py-2.5 text-xs font-mono font-bold uppercase brutal-btn flex items-center gap-2 ${
              tab === "sent"
                ? "bg-[#FACC15] text-[#09090B] border-[#09090B]"
                : "bg-[#13131A] text-zinc-300"
            }`}
          >
            <Send className="w-4 h-4" />
            Sent Shares ({sentShares.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("received")}
            className={`px-4 py-2.5 text-xs font-mono font-bold uppercase brutal-btn flex items-center gap-2 ${
              tab === "received"
                ? "bg-[#38BDF8] text-[#09090B] border-[#09090B]"
                : "bg-[#13131A] text-zinc-300"
            }`}
          >
            <Inbox className="w-4 h-4" />
            Shared With Me ({receivedShares.length})
          </button>
        </div>

        {/* Tab 1: My Vault */}
        {tab === "vault" && (
          <section className="space-y-3">
            {files.length === 0 ? (
              <div className="brutal-card p-10 text-center font-mono text-sm text-zinc-400">
                Your encrypted vault is empty. Upload a file above to run VaultScan & VaultBrief.
              </div>
            ) : (
              files.map((file) => (
                <div
                  key={file.id}
                  className="brutal-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-base truncate">{file.originalName}</span>
                      {file.aiScan && <RiskBadge risk={file.aiScan.riskLevel} />}
                      {file.briefCategory && (
                        <span className="px-2 py-0.5 text-[11px] font-mono border border-zinc-600 bg-[#09090B] text-[#38BDF8]">
                          {file.briefCategory}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-300 line-clamp-2">
                      {file.briefSummary ?? "Encrypted file ready to share."}
                    </p>
                    <div className="text-[11px] font-mono text-zinc-400 flex flex-wrap gap-3">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span>Uploaded {formatDateTime(file.createdAt)}</span>
                      <span>Active shares: {file.activeShareCount ?? 0}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDetailFileId(file.id)}
                      className="px-3 py-2 text-xs font-mono font-bold uppercase bg-[#1B1B24] brutal-btn flex items-center gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-[#FACC15]" />
                      Scan & Audit
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareTarget(file)}
                      className="px-3.5 py-2 text-xs font-mono font-bold uppercase brutal-btn-lime flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Share
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFile(file.id)}
                      className="p-2 bg-[#1B1B24] text-[#FB7185] brutal-btn"
                      aria-label="Delete file"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* Tab 2: Sent Shares */}
        {tab === "sent" && (
          <section className="space-y-3">
            {sentShares.length === 0 ? (
              <div className="brutal-card p-10 text-center font-mono text-sm text-zinc-400">
                No outbound shares yet. Share a file from My Vault.
              </div>
            ) : (
              sentShares.map((s) => (
                <div
                  key={s.id}
                  className="brutal-card p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-base">{s.file?.originalName}</span>
                      <StatusBadge status={s.status} />
                      <span className="px-2 py-0.5 text-[11px] font-mono border border-zinc-600 bg-[#09090B]">
                        {s.permission}
                      </span>
                      {s.hasPassword && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono border border-[#FACC15] text-[#FACC15]">
                          <KeyRound className="w-3 h-3" />
                          PIN
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-zinc-400">
                      Recipient: <span className="text-zinc-200">{s.recipient?.email}</span> •
                      Expires {formatDateTime(s.expiresAt)} • Accessed {s.accessCount}x
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailFileId(s.fileId)}
                      className="px-3 py-2 text-xs font-mono font-bold uppercase bg-[#1B1B24] brutal-btn"
                    >
                      Audit Log
                    </button>
                    {s.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => handleRevoke(s.id)}
                        className="px-3 py-2 text-xs font-mono font-bold uppercase bg-[#FB7185] text-[#09090B] border-2 border-[#09090B] brutal-btn flex items-center gap-1.5"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* Tab 3: Shared With Me */}
        {tab === "received" && (
          <section className="space-y-3">
            {receivedShares.length === 0 ? (
              <div className="brutal-card p-10 text-center font-mono text-sm text-zinc-400">
                No files have been shared with your account yet.
              </div>
            ) : (
              receivedShares.map((s) => (
                <div
                  key={s.id}
                  className="brutal-card p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-base">{s.file?.originalName}</span>
                      <StatusBadge status={s.status} />
                      <span className="px-2 py-0.5 text-[11px] font-mono border border-zinc-600 bg-[#09090B]">
                        {s.permission === "VIEW" ? "VIEW ONLY" : "DOWNLOAD ALLOWED"}
                      </span>
                      {s.hasPassword && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono border border-[#FACC15] text-[#FACC15]">
                          <KeyRound className="w-3 h-3" />
                          PASSWORD
                        </span>
                      )}
                    </div>
                    {s.file?.briefSummary && (
                      <p className="text-xs text-zinc-300">
                        <strong className="font-mono text-[#38BDF8]">VaultBrief:</strong>{" "}
                        {s.file.briefSummary}
                      </p>
                    )}
                    <div className="text-xs font-mono text-zinc-400">
                      From: <span className="text-zinc-200">{s.owner?.email}</span> • Expires{" "}
                      {formatDateTime(s.expiresAt)}
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      disabled={s.status !== "ACTIVE"}
                      onClick={() => setViewerShare(s)}
                      className="px-4 py-2 text-xs font-mono font-bold uppercase brutal-btn-lime flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Eye className="w-4 h-4" />
                      {s.status === "ACTIVE" ? "Open Secure Viewer" : s.status}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        )}
      </main>

      {shareTarget && (
        <ShareModal
          file={shareTarget}
          onClose={() => setShareTarget(null)}
          onShared={() => {
            setShareTarget(null);
            setBannerNotice("Share created with controlled permissions & expiry.");
            void loadWorkspaceData();
          }}
        />
      )}

      {detailFileId && (
        <FileDetailDrawer
          fileId={detailFileId}
          onClose={() => setDetailFileId(null)}
          onOpenVaultAware={(fId) => {
            setVaultAwareFileId(fId);
            setVaultAwareOpen(true);
          }}
          onChanged={() => void loadWorkspaceData()}
        />
      )}

      {viewerShare && (
        <SecureViewerModal
          share={viewerShare}
          viewerEmail={user.email}
          onClose={() => setViewerShare(null)}
          onAccessed={() => void loadWorkspaceData()}
        />
      )}

      <VaultAwareDrawer
        open={vaultAwareOpen}
        contextFileId={vaultAwareFileId}
        onClose={() => setVaultAwareOpen(false)}
      />
    </div>
  );
}

export default App;
