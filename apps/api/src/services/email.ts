import { env } from "../config/env.js";

export async function sendPasswordResetOtpEmail(params: {
  to: string;
  name: string;
  otp: string;
}): Promise<{ delivered: boolean; mode: "brevo" | "resend" | "dev-console" | "unconfigured" }> {
  const subject = "VaultShare Password Reset OTP";
  const textContent = [
    `Hi ${params.name},`,
    "",
    `Your VaultShare password reset code is: ${params.otp}`,
    "",
    "This code expires in 10 minutes and can only be used once.",
    "If you did not request a password reset, you can safely ignore this email.",
  ].join("\n");

  const htmlContent = `
    <div style="font-family: ui-monospace, SFMono-Regular, monospace; background: #09090B; color: #F4F4F5; padding: 24px; border: 2px solid #A3E635;">
      <h2 style="margin: 0 0 12px 0; color: #A3E635;">VAULTSHARE // PASSWORD RESET</h2>
      <p style="margin: 0 0 16px 0;">Hi ${escapeHtml(params.name)},</p>
      <p style="margin: 0 0 12px 0;">Use this one-time verification code to reset your VaultShare password:</p>
      <div style="display: inline-block; padding: 12px 20px; background: #13131A; border: 2px solid #A3E635; font-size: 24px; font-weight: bold; letter-spacing: 6px; color: #A3E635;">
        ${params.otp}
      </div>
      <p style="margin: 16px 0 0 0; font-size: 12px; color: #A1A1AA;">
        Expires in 10 minutes • Single-use only • All existing sessions will be signed out after reset.
      </p>
    </div>
  `;

  if (env.hasBrevoKey) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY.trim(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: env.BREVO_SENDER_NAME.trim() || "VaultShare Security",
          email: env.BREVO_SENDER_EMAIL.trim(),
        },
        to: [{ email: params.to, name: params.name }],
        subject,
        textContent,
        htmlContent,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      console.error("Brevo API error:", response.status, body);
      throw new Error("Failed to dispatch password reset email via Brevo");
    }

    return { delivered: true, mode: "brevo" };
  }

  if (env.BREVO_API_KEY.trim().length > 0 && !env.BREVO_SENDER_EMAIL.trim()) {
    console.warn(
      "[VaultShare Mail Warning] BREVO_API_KEY is set, but BREVO_SENDER_EMAIL is empty."
    );
  }

  if (env.hasResendKey) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: [params.to],
        subject,
        text: textContent,
        html: htmlContent,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      console.error("Resend API error:", response.status, body);
      throw new Error("Failed to dispatch password reset email via Resend");
    }

    return { delivered: true, mode: "resend" };
  }

  if (env.NODE_ENV !== "production") {
    console.log(
      `[VaultShare Dev Mail] Password reset OTP for ${params.to}: ${params.otp} (expires in 10 min)`
    );
    return { delivered: true, mode: "dev-console" };
  }

  console.warn(
    `[VaultShare Mail Warning] Neither BREVO_API_KEY+BREVO_SENDER_EMAIL nor RESEND_API_KEY is configured; password reset OTP email could not be sent to ${params.to}.`
  );
  return { delivered: false, mode: "unconfigured" };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
