import { env } from "../config/env.js";

export async function sendPasswordResetOtpEmail(params: {
  to: string;
  name: string;
  otp: string;
}): Promise<{ delivered: boolean; mode: "resend" | "dev-console" | "unconfigured" }> {
  if (!env.hasResendKey) {
    if (env.NODE_ENV !== "production") {
      console.log(
        `[VaultShare Dev Mail] Password reset OTP for ${params.to}: ${params.otp} (expires in 10 min)`
      );
      return { delivered: true, mode: "dev-console" };
    }
    console.warn(
      `[VaultShare Mail Warning] RESEND_API_KEY is not set in production; password reset OTP email could not be sent to ${params.to}.`
    );
    return { delivered: false, mode: "unconfigured" };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [params.to],
      subject: "VaultShare Password Reset OTP",
      text: [
        `Hi ${params.name},`,
        "",
        `Your VaultShare password reset code is: ${params.otp}`,
        "",
        "This code expires in 10 minutes and can only be used once.",
        "If you did not request a password reset, you can safely ignore this email.",
      ].join("\n"),
      html: `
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
      `,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error("Resend API error:", response.status, body);
    throw new Error("Failed to dispatch password reset email");
  }

  return { delivered: true, mode: "resend" };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
