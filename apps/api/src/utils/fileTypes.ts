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
