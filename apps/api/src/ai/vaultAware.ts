import { GEMINI_MODEL, getGeminiClient } from "./geminiClient.js";

export interface VaultAwareContext {
  fileName?: string;
  riskLevel?: string;
  findingLabels?: string[];
  permission?: string;
  expiresAt?: string;
  hasPassword?: boolean;
}

export interface VaultAwareReply {
  reply: string;
  interactionId: string | null;
  mode: "gemini" | "offline-guide";
}

function buildOfflineGuidance(message: string, ctx?: VaultAwareContext): string {
  const q = message.toLowerCase();
  const contextLine = ctx?.fileName
    ? `\n\n**Current Context (${ctx.fileName}):** Risk is **${ctx.riskLevel ?? "UNKNOWN"}**${
        ctx.permission ? `, Permission: **${ctx.permission}**` : ""
      }${ctx.hasPassword ? ", Password Protected: **Yes**" : ""}.`
    : "";

  if (q.includes("view") || q.includes("download")) {
    return (
      "**View-Only vs. Allow Download:**\n" +
      "- Choose **View-Only** for confidential docs, credentials, IDs, or drafts: VaultShare streams inline into a watermarked in-app viewer and rejects download requests (`HTTP 403`).\n" +
      "- Only enable **Allow Download** when the recipient strictly needs a local copy (e.g., finalized deliverables)." +
      contextLine +
      "\n\n*(Tip: Add `GEMINI_API_KEY` in `.env` to unlock full conversational AI responses from VaultAware.)*"
    );
  }

  if (q.includes("expir") || q.includes("revok") || q.includes("long") || q.includes("safe")) {
    return (
      "**Recommended Expiry & Revocation Hygiene:**\n" +
      "- **High / Critical risk files:** Keep expiry between **6–24 hours**, enforce **View-Only**, and add a **share password**.\n" +
      "- **Medium risk files:** Use **72 hours** max.\n" +
      "- Always **Revoke Access** immediately in the Audit/Shares panel once the recipient confirms they are done." +
      contextLine +
      "\n\n*(Tip: Add `GEMINI_API_KEY` in `.env` to unlock full conversational AI responses from VaultAware.)*"
    );
  }

  if (q.includes("encrypt") || q.includes("scan") || q.includes("vaultscan")) {
    return (
      "**How VaultShare Protects Your Files:**\n" +
      "1. **At Rest:** Every file gets a unique 256-bit DEK encrypted with **AES-256-GCM** envelope encryption.\n" +
      "2. **Authentication:** Passwords and share passcodes are hashed with **Argon2id**, and sessions use short-lived JWTs + `HttpOnly` refresh cookies.\n" +
      "3. **VaultScan:** Scans for API keys, private keys, payment cards, and PII *before* you share." +
      contextLine +
      "\n\n*(Configure `GEMINI_API_KEY` in `.env` for live AI guidance tailored to any security question.)*"
    );
  }

  return (
    "**VaultAware Offline Security Advisor:**\n" +
    "I can still share built-in best practices while `GEMINI_API_KEY` is unconfigured:\n" +
    "- Use **View-Only + short expiry (6–24h)** for anything flagged `HIGH` or `CRITICAL` by VaultScan.\n" +
    "- Add a **Share Password** when sharing sensitive financial, legal, or credential files.\n" +
    "- Check **Audit Logs** to verify who viewed or downloaded a file and **Revoke** as soon as access is no longer needed." +
    contextLine
  );
}

/**
 * VaultAware: Contextual file-sharing security chatbot powered by Gemini 3.8 Flash
 * multi-turn interactions, with offline security-playbook fallback when no key is set.
 */
export async function askVaultAware(params: {
  message: string;
  previousInteractionId?: string;
  context?: VaultAwareContext;
}): Promise<VaultAwareReply> {
  const client = getGeminiClient();
  if (!client) {
    return {
      reply: buildOfflineGuidance(params.message, params.context),
      interactionId: null,
      mode: "offline-guide",
    };
  }

  const contextBlock = params.context
    ? `\n\nActive file/share metadata (sanitized — no raw file contents):\n${JSON.stringify(
        params.context,
        null,
        2
      )}`
    : "";

  const systemInstruction = `You are VaultAware, an expert digital security and responsible file-sharing advisor inside the VaultShare web application.
Help users understand:
- Why least-privilege permissions (View-Only vs Download), short expirations, password-protected shares, and instant revocation matter
- What VaultScan risk levels and sensitive data findings mean
- Practical digital hygiene (never sending raw secrets over permanent channels, verifying recipients, monitoring audit logs)
Keep answers concise, practical, and structured with crisp bullet points.`;

  try {
    const interaction = await client.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: systemInstruction,
      input: `${params.message}${contextBlock}`,
      ...(params.previousInteractionId
        ? { previous_interaction_id: params.previousInteractionId }
        : {}),
    });

    return {
      reply:
        interaction.output_text ||
        "I couldn't generate a response right now. Please try rephrasing your security question.",
      interactionId: interaction.id ?? null,
      mode: "gemini",
    };
  } catch (err) {
    console.warn("VaultAware Gemini fallback:", err);
    return {
      reply: buildOfflineGuidance(params.message, params.context),
      interactionId: null,
      mode: "offline-guide",
    };
  }
}
