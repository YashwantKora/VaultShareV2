import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api, ApiError } from "../api/client";
import type { ShareRecord } from "../types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SecureViewerModalProps {
  share: ShareRecord;
  viewerEmail: string;
  onClose: () => void;
  onAccessed: () => void;
}

export function SecureViewerModal({
  share,
  viewerEmail,
  onClose,
  onAccessed,
}: SecureViewerModalProps) {
  const [unlockToken, setUnlockToken] = useState<string | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(share.hasPassword);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pdfPages, setPdfPages] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);

  const mime = share.file?.mimeType ?? "application/octet-stream";
  const fileName = share.file?.originalName ?? "Secured File";

  async function loadContent(token?: string) {
    setLoading(true);
    setError(null);
    try {
      const fetched = await api.fetchShareBlob(share.id, "view", token);
      setBlob(fetched);
      setNeedsPassword(false);
      onAccessed();

      if (mime.startsWith("image/")) {
        const url = URL.createObjectURL(fetched);
        setImageUrl(url);
      } else if (mime === "application/pdf") {
        const bytes = new Uint8Array(await fetched.arrayBuffer());
        const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
        setPdfPages(pdf.numPages);

        setTimeout(async () => {
          const container = pdfContainerRef.current;
          if (!container) return;
          container.innerHTML = "";
          for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
            const page = await pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale: 1.35 });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            canvas.className = "mx-auto mb-4 border-2 border-zinc-700 bg-white max-w-full h-auto";
            const ctx = canvas.getContext("2d");
            if (ctx) {
              await page.render({ canvasContext: ctx, viewport, canvas }).promise;
              container.appendChild(canvas);
            }
          }
        }, 40);
      } else if (
        mime.startsWith("text/") ||
        mime === "application/json" ||
        fileName.endsWith(".csv")
      ) {
        setTextPreview(await fetched.text());
      } else {
        setTextPreview(
          `Preview rendered securely for ${fileName} (${mime}). ${
            share.permission === "DOWNLOAD"
              ? "Click Download File above to save a local copy."
              : "View-only mode is enforced for this binary document."
          }`
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setNeedsPassword(true);
      } else {
        setError(err instanceof ApiError ? err.message : "Failed to load shared file");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!share.hasPassword) {
      void loadContent();
    }
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [share.id]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const token = await api.unlockShare(share.id, password);
      setUnlockToken(token);
      await loadContent(token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Incorrect password");
      setLoading(false);
    }
  }

  async function handleDownload() {
    try {
      const dlBlob = await api.fetchShareBlob(share.id, "download", unlockToken);
      const url = URL.createObjectURL(dlBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      onAccessed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Download blocked");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onContextMenu={(e) => {
        if (share.permission === "VIEW") e.preventDefault();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col brutal-card-cyan">
        <div className="p-4 border-b-2 border-zinc-700 flex flex-wrap items-center justify-between gap-3 bg-[#13131A]">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase text-[#38BDF8] font-bold">
              <ShieldCheck className="w-4 h-4" />
              SECURE DECRYPTED VIEWER •{" "}
              {share.permission === "VIEW" ? "VIEW-ONLY LOCKED" : "DOWNLOAD ENABLED"}
            </div>
            <h3 className="text-lg font-bold break-all">{fileName}</h3>
          </div>

          <div className="flex items-center gap-2">
            {share.permission === "DOWNLOAD" ? (
              <button
                type="button"
                onClick={handleDownload}
                disabled={needsPassword || !blob}
                className="px-3.5 py-2 text-xs font-mono font-bold uppercase brutal-btn-lime flex items-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Download
              </button>
            ) : (
              <span className="px-3 py-2 text-xs font-mono font-bold uppercase border-2 border-[#FB7185] text-[#FB7185] bg-[#FB7185]/10 flex items-center gap-1.5">
                <EyeOff className="w-4 h-4" />
                Downloads Blocked
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 bg-[#1B1B24] brutal-btn"
              aria-label="Close viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 overflow-auto p-6 bg-[#09090B]">
          {error && (
            <div className="mb-4 p-3 border-2 border-[#FB7185] bg-[#FB7185]/15 text-[#FB7185] font-mono text-sm">
              {error}
            </div>
          )}

          {needsPassword ? (
            <form
              onSubmit={handleUnlock}
              className="max-w-md mx-auto my-10 p-6 brutal-card-yellow space-y-4"
            >
              <div className="flex items-center gap-2 text-[#FACC15] font-mono text-xs font-bold uppercase">
                <Lock className="w-4 h-4" />
                Password-Protected Share
              </div>
              <p className="text-sm text-zinc-300">
                The sender protected this file with a share password. Enter it to decrypt
                and view the contents.
              </p>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter share password"
                  className="w-full pl-9 pr-11 py-2.5 brutal-input text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide share password" : "Show share password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-[#A3E635]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-xs font-mono font-bold uppercase brutal-btn-lime"
              >
                {loading ? "Verifying..." : "Unlock Share ->"}
              </button>
            </form>
          ) : loading ? (
            <div className="py-16 text-center font-mono text-sm text-zinc-400">
              Verifying permissions & decrypting AES-256-GCM payload...
            </div>
          ) : (
            <div className="relative min-h-[280px]">
              {/* Dynamic recipient watermark overlay on View-Only shares */}
              {share.permission === "VIEW" && (
                <div className="pointer-events-none select-none fixed-watermark absolute inset-0 overflow-hidden opacity-20 z-10 flex flex-wrap items-center justify-around gap-12">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="-rotate-24 font-mono text-xs uppercase tracking-widest text-zinc-300 border border-zinc-500 px-2 py-1"
                    >
                      VIEW ONLY • {viewerEmail}
                    </div>
                  ))}
                </div>
              )}

              {imageUrl && (
                <img
                  src={imageUrl}
                  alt={fileName}
                  draggable={share.permission === "DOWNLOAD"}
                  className="mx-auto max-h-[68vh] border-2 border-zinc-700 select-none"
                />
              )}

              {mime === "application/pdf" && (
                <div>
                  <div className="text-xs font-mono text-zinc-400 mb-3">
                    Rendered {pdfPages} page(s) in sandboxed canvas
                  </div>
                  <div ref={pdfContainerRef} className="select-none" />
                </div>
              )}

              {textPreview !== null && (
                <pre className="p-4 border-2 border-zinc-700 bg-[#13131A] text-xs font-mono text-zinc-200 whitespace-pre-wrap break-words select-none">
                  {textPreview}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
