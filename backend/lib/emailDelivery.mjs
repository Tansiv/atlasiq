import { CONFIG } from "../config.mjs";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]);
}

export async function sendPasswordRecoveryEmail(to, resetUrl) {
  if (!CONFIG.PASSWORD_RECOVERY_ENABLED) {
    throw new Error("Password recovery email is not configured.");
  }

  const action = resetUrl
    ? `If you have an AtlasIQ account, use this one-time link within 30 minutes: ${resetUrl}`
    : "If you have an AtlasIQ account, you can ignore this message if you did not request a password reset.";
  const htmlAction = resetUrl
    ? `<p><a href="${escapeHtml(resetUrl)}">Reset your password</a></p><p>This one-time link expires in 30 minutes.</p>`
    : "<p>If you have an AtlasIQ account, you can ignore this message if you did not request a password reset.</p>";
  const response = await fetch(CONFIG.RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${CONFIG.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: CONFIG.RESEND_FROM,
      to: [to],
      subject: "Reset your AtlasIQ password",
      text: `A password reset was requested for this email address.\n\n${action}\n\nIf you did not request this, no action is needed.`,
      html: `<div><p>A password reset was requested for this email address.</p>${htmlAction}<p>If you did not request this, no action is needed.</p></div>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Password recovery email delivery failed with HTTP ${response.status}.`);
  }
  await response.body?.cancel();
}
