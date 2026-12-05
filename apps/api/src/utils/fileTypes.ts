import path from "node:path";
import mammoth from "mammoth";

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_EXTENSION_MIME_MAP: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".ts": "text/plain",
  ".tsx": "text/plain",
  ".js": "text/plain",
  ".jsx": "text/plain",
  ".py": "text/plain",
  ".env": "text/plain",
  ".log": "text/plain",
  ".yaml": "text/plain",
  ".yml": "text/plain",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".csv",
  ".json",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py",
  ".env",
  ".log",
  ".yaml",
  ".yml",
]);

export function resolveSupportedFile(originalName: string, uploadedMime: string) {
  const ext = path.extname(originalName).toLowerCase();
  const canonicalMime = ALLOWED_EXTENSION_MIME_MAP[ext];
  if (!canonicalMime) {
    return null;
  }

  return {
    ext,
    mimeType: canonicalMime,
    isImage: IMAGE_EXTENSIONS.has(ext),
    isPdf: ext === ".pdf",
    isDocx: ext === ".docx",
    isText: TEXT_EXTENSIONS.has(ext),
    uploadedMime,
  };
}

/**
 * Validates actual file magic bytes / UTF-8 integrity against the declared extension
 * to block disguised binaries or executables renamed with safe extensions.
 */
export function verifyMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length === 0) return false;

  if (ext === ".pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }

  if (ext === ".docx") {
    if (buffer.length < 4) return false;
    const isPkZip =
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06));
    return isPkZip;
  }

  if (ext === ".png") {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return buffer.length >= sig.length && sig.every((b, idx) => buffer[idx] === b);
  }

  if (ext === ".jpg" || ext === ".jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (ext === ".webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }

  if (TEXT_EXTENSIONS.has(ext)) {
    const sample = buffer.subarray(0, 8192);
    if (sample.includes(0x00)) {
      return false;
    }
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(sample);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

/** Builds a safe Content-Disposition header value without header injection risks. */
export function buildContentDisposition(mode: "view" | "download", originalName: string): string {
  const dispositionType = mode === "download" ? "attachment" : "inline";
  const asciiFallback = originalName
    .replace(/[\r\n"\\;/]/g, "_")
    .replace(/[^\x20-\x7e]/g, "_")
    .slice(0, 120) || "file";
  const utf8Encoded = encodeURIComponent(originalName);
  return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

/**
 * Extracts readable UTF-8 text from text, DOCX, and PDF buffers for local scanning
 * and fallback brief generation. Images return empty text (handled multimodally by Gemini).
 */
export async function extractReadableText(
  buffer: Buffer,
  ext: string
): Promise<string> {
  if (TEXT_EXTENSIONS.has(ext)) {
    return buffer.toString("utf8").slice(0, 100_000);
  }

  if (ext === ".docx") {
    try {
      const result = await mammoth.extractRawText({ buffer });
      return result.value.slice(0, 100_000);
    } catch {
      return "";
    }
  }

  if (ext === ".pdf") {
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      const pdf = await loadingTask.promise;
      const maxPages = Math.min(pdf.numPages, 25);
      const chunks: string[] = [];
      for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        chunks.push(pageText);
      }
      return chunks.join("\n").slice(0, 100_000);
    } catch {
      return "";
    }
  }

  return "";
}
