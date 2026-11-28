import { z } from "zod";
import { GEMINI_MODEL, getGeminiClient } from "./geminiClient.js";

export interface BriefReport {
  summary: string;
  category: string;
  keyPoints: string[];
  mode: "gemini" | "local-fallback";
}

const briefSchema = z.object({
  summary: z.string().min(1).max(600),
  category: z.string().min(1).max(60),
  keyPoints: z.array(z.string().min(1).max(200)).max(5),
});

function buildLocalFallbackBrief(
  fileName: string,
  mimeType: string,
  extractedText: string,
  isImage: boolean
): BriefReport {
  if (isImage) {
    return {
      category: "Image Asset",
      summary: `${fileName} (${mimeType}) is stored and encrypted. Add GEMINI_API_KEY in .env to enable AI-generated visual summaries via VaultBrief.`,
      keyPoints: [
        "File encrypted at rest with AES-256-GCM",
        "AI visual summary awaiting GEMINI_API_KEY configuration",
      ],
      mode: "local-fallback",
    };
  }

  const trimmed = extractedText.replace(/\s+/g, " ").trim();
  if (!trimmed) {
    return {
      category: "Document",
      summary: `${fileName} (${mimeType}) is encrypted and ready to share. Add GEMINI_API_KEY in .env for full AI VaultBrief summarization.`,
      keyPoints: [
        "AES-256-GCM encrypted file stored privately",
        "Configure GEMINI_API_KEY to enable VaultBrief AI summaries",
      ],
      mode: "local-fallback",
    };
  }

  const preview = trimmed.slice(0, 220) + (trimmed.length > 220 ? "..." : "");
  const wordCount = trimmed.split(" ").length;
  return {
    category: mimeType.includes("pdf") ? "PDF Document" : "Text / Document",
    summary: `Preview excerpt (~${wordCount} words): "${preview}"`,
    keyPoints: [
      `Filename: ${fileName}`,
      `Extracted ~${wordCount} words for VaultScan analysis`,
      "Configure GEMINI_API_KEY for full AI VaultBrief synthesis",
    ],
    mode: "local-fallback",
  };
}

/**
 * VaultBrief: Generates a concise summary, category, and key takeaways
 * using Gemini 3.8 Flash with store: false, or returns a clean local preview fallback.
 */
export async function runVaultBrief(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  extractedText: string;
  isImage: boolean;
  isPdf: boolean;
}): Promise<BriefReport> {
  const client = getGeminiClient();
  if (!client) {
    return buildLocalFallbackBrief(
      params.fileName,
      params.mimeType,
      params.extractedText,
      params.isImage
    );
  }

  const prompt = `You are VaultBrief, a concise document and image summarizer for a secure file-sharing platform.
Summarize "${params.fileName}" (${params.mimeType}) safely without quoting raw passwords, API keys, or full government ID numbers.
Return ONLY valid JSON (no markdown fences):
{
  "summary": "2-3 sentence clear overview of what this file contains",
  "category": "Short 1-3 word category (e.g. Financial Report, Source Code, Legal NDA, Screenshot, Academic Notes)",
  "keyPoints": ["Up to 4 concise bullet points"]
}`;

  try {
    let input: unknown;
    if (params.isImage) {
      input = [
        { type: "text", text: prompt },
        {
          type: "image",
          data: params.buffer.toString("base64"),
          mime_type: params.mimeType,
        },
      ];
    } else if (params.isPdf && params.buffer.length <= 10 * 1024 * 1024) {
      input = [
        { type: "text", text: prompt },
        {
          type: "document",
          data: params.buffer.toString("base64"),
          mime_type: "application/pdf",
        },
      ];
    } else {
      input = `${prompt}\n\n--- CONTENT ---\n${params.extractedText.slice(0, 30_000)}`;
    }

    const interaction = await client.interactions.create({
      model: GEMINI_MODEL,
      input: input as Parameters<typeof client.interactions.create>[0]["input"],
      store: false,
    });

    const rawText = (interaction.output_text ?? "")
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = briefSchema.parse(JSON.parse(rawText));

    return {
      ...parsed,
      mode: "gemini",
    };
  } catch (err) {
    console.warn("VaultBrief Gemini fallback:", err);
    return buildLocalFallbackBrief(
      params.fileName,
      params.mimeType,
      params.extractedText,
      params.isImage
    );
  }
}
