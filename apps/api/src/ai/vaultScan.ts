import { z } from "zod";
import { GEMINI_MODEL, getGeminiClient } from "./geminiClient.js";
import {
  highestRisk,
  recommendDefaultsForRisk,
  runDeterministicScan,
  type RiskLevel,
  type ScanFinding,
  type ScanReport,
} from "./localScanner.js";

const geminiScanSchema = z.object({
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  summary: z.string().min(1).max(600),
  findings: z
    .array(
      z.object({
        category: z.string().min(1).max(60),
        label: z.string().min(1).max(120),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
        count: z.number().int().min(1).default(1),
        redactedSample: z.string().max(120).default("[redacted]"),
      })
    )
    .max(15),
});

function buildMultimodalInput(
  prompt: string,
  buffer: Buffer,
  mimeType: string,
  extractedText: string,
  isImage: boolean,
  isPdf: boolean
) {
  if (isImage) {
    return [
      { type: "text" as const, text: prompt },
      {
        type: "image" as const,
        data: buffer.toString("base64"),
        mime_type: mimeType,
      },
    ];
  }
  if (isPdf && buffer.length <= 10 * 1024 * 1024) {
    return [
      { type: "text" as const, text: prompt },
      {
        type: "document" as const,
        data: buffer.toString("base64"),
        mime_type: "application/pdf",
      },
    ];
  }
  return `${prompt}\n\n--- FILE EXCERPT ---\n${extractedText.slice(0, 30_000)}`;
}

function extractJsonObject(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  return JSON.parse(cleaned);
}

/**
 * VaultScan: Combines local deterministic sensitive-pattern rules with Gemini 3.8 Flash
 * multimodal classification (with store: false so sensitive files are not retained).
 */
export async function runVaultScan(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  extractedText: string;
  isImage: boolean;
  isPdf: boolean;
}): Promise<ScanReport> {
  const localReport = runDeterministicScan(
    params.extractedText,
    params.fileName,
    params.isImage
  );

  const client = getGeminiClient();
  if (!client) {
    return localReport;
  }

  const prompt = `You are VaultScan, a security sensitivity classifier for file sharing.
Analyze the provided file (${params.fileName}, ${params.mimeType}) for sensitive information:
- Credentials, API keys, passwords, private keys, tokens
- PII (names tied to IDs, emails, phone numbers, home addresses, SSNs, passports, ID cards)
- Financial/Banking details (account numbers, cards, tax forms, salaries)
- Confidential legal/medical/corporate material (NDAs, contracts, medical records)

Return ONLY valid JSON matching this schema (no markdown fences):
{
  "riskLevel": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "summary": "1-2 concise sentences explaining sensitivity and sharing caution",
  "findings": [
    {
      "category": "PII | CREDENTIALS | FINANCIAL | GOVERNMENT_ID | CONFIDENTIAL",
      "label": "Short description",
      "severity": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
      "count": 1,
      "redactedSample": "Masked/redacted snippet only — NEVER output full raw secrets or IDs"
    }
  ]
}`;

  try {
    const interaction = await client.interactions.create({
      model: GEMINI_MODEL,
      input: buildMultimodalInput(
        prompt,
        params.buffer,
        params.mimeType,
        params.extractedText,
        params.isImage,
        params.isPdf
      ),
      store: false,
    });

    const rawText = interaction.output_text ?? "";
    const parsed = geminiScanSchema.parse(extractJsonObject(rawText));

    const aiFindings: ScanFinding[] = parsed.findings.map((f) => ({
      ...f,
      source: "gemini-ai",
    }));

    const combinedFindings = [...localReport.findings, ...aiFindings];
    const combinedRisk: RiskLevel = highestRisk(localReport.riskLevel, parsed.riskLevel);
    const defaults = recommendDefaultsForRisk(combinedRisk);

    return {
      riskLevel: combinedRisk,
      summary: parsed.summary,
      findings: combinedFindings,
      recommendedPermission: defaults.recommendedPermission,
      recommendedExpiryHours: defaults.recommendedExpiryHours,
      scanMode: "gemini",
    };
  } catch (err) {
    console.warn("VaultScan Gemini fallback to local-deterministic:", err);
    return localReport;
  }
}
