import { sendSmtpEmail, type SmtpConfig } from "@scalyns/email";

import type { ApiEnv } from "../env.js";
import { ApiError, badRequest } from "../http/errors.js";

export interface PlatformInvitationEmailInput {
  acceptUrl: string;
  invitedEmail: string;
  invitedByName?: string | null;
  workspaceName: string;
  appKeys: readonly string[];
  sourceApp: string;
}

export interface PlatformPasswordResetEmailInput {
  expiresInMinutes: number;
  resetUrl: string;
  toEmail: string;
  userName?: string | null;
}

function appLabels(appKeys: readonly string[]) {
  return appKeys.map((key) => key === "crm" ? "CRM" : key === "erp" ? "ERP" : key.toUpperCase()).join(", ");
}

export async function sendPlatformInvitationEmail(env: ApiEnv, input: PlatformInvitationEmailInput) {
  const config = platformSmtpConfig(env);
  if (!config) {
    if (env.nodeEnv !== "production") return;
    throw badRequest("platform_email_not_configured");
  }

  const fromEmail = env.platformEmailFrom ?? env.platformSmtpUsername ?? "support@scalyns.cloud";
  const fromName = env.platformEmailFromName ?? "Scalyns Support";
  const access = appLabels(input.appKeys);
  const subject = `You were invited to ${input.workspaceName} on Scalyns`;
  const text = [
    `You were invited to join ${input.workspaceName} on Scalyns.`,
    `Access: ${access}`,
    input.invitedByName ? `Invited by: ${input.invitedByName}` : "",
    "",
    "Accept your invitation:",
    input.acceptUrl,
    "",
    "This invitation expires in 7 days.",
    "",
    "Scalyns Support",
  ].filter(Boolean).join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 560px;">
      <h2 style="margin: 0 0 12px;">You were invited to Scalyns</h2>
      <p>You were invited to join <strong>${escapeHtml(input.workspaceName)}</strong>.</p>
      <p><strong>Access:</strong> ${escapeHtml(access)}</p>
      ${input.invitedByName ? `<p style="color:#475569;">Invited by: ${escapeHtml(input.invitedByName)}</p>` : ""}
      <p style="margin: 24px 0;"><a href="${escapeHtml(input.acceptUrl)}" style="background:#0f172a;color:#ffffff;padding:12px 18px;border-radius:10px;text-decoration:none;display:inline-block;">Accept invitation</a></p>
      <p style="color:#475569;font-size:14px;">This invitation expires in 7 days. If the button does not work, copy and paste this link into your browser:</p>
      <p style="word-break: break-all; font-size: 14px;"><a href="${escapeHtml(input.acceptUrl)}">${escapeHtml(input.acceptUrl)}</a></p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />
      <p style="color:#64748b;font-size:13px;">Scalyns Support</p>
    </div>`;

  try {
    await sendSmtpEmail(config, {
      from: { email: fromEmail, name: fromName },
      html,
      replyTo: env.platformEmailReplyTo ?? fromEmail,
      subject,
      text,
      to: [{ email: input.invitedEmail }],
    });
  } catch (error) {
    console.error("[email] platform invitation send failed", {
      error: errorMessage(error),
      host: config.host,
      port: config.port,
      secure: config.secure,
      to: input.invitedEmail,
      username: maskEmailLike(config.username),
    });
    throw new ApiError(502, "platform_email_send_failed", "platform_email_send_failed");
  }
}

export async function sendPlatformPasswordResetEmail(env: ApiEnv, input: PlatformPasswordResetEmailInput) {
  const config = platformSmtpConfig(env);
  if (!config) {
    if (env.nodeEnv !== "production") return;
    throw badRequest("platform_email_not_configured");
  }

  const fromEmail = env.platformEmailFrom ?? env.platformSmtpUsername ?? "support@scalyns.cloud";
  const fromName = env.platformEmailFromName ?? "Scalyns Support";
  const greeting = input.userName?.trim() ? `Hi ${input.userName.trim()},` : "Hello,";
  const subject = "Reset your Scalyns password";
  const text = [
    greeting,
    "",
    "We received a request to reset the password for your Scalyns account.",
    "Use the link below to choose a new password:",
    input.resetUrl,
    "",
    `This link expires in ${input.expiresInMinutes} minutes and can only be used once.`,
    "If you did not request a password reset, you can ignore this email. Your password will not change.",
    "",
    "Scalyns Support",
  ].join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 560px;">
      <h2 style="margin: 0 0 12px;">Reset your password</h2>
      <p>${escapeHtml(greeting)}</p>
      <p>We received a request to reset the password for your Scalyns account.</p>
      <p style="margin: 24px 0;"><a href="${escapeHtml(input.resetUrl)}" style="background:#0f172a;color:#ffffff;padding:12px 18px;border-radius:10px;text-decoration:none;display:inline-block;">Choose a new password</a></p>
      <p style="color:#475569;font-size:14px;">This link expires in ${input.expiresInMinutes} minutes and can only be used once. If the button does not work, copy and paste this link into your browser:</p>
      <p style="word-break: break-all; font-size: 14px;"><a href="${escapeHtml(input.resetUrl)}">${escapeHtml(input.resetUrl)}</a></p>
      <p style="color:#475569;font-size:14px;">If you did not request a password reset, you can ignore this email. Your password will not change.</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />
      <p style="color:#64748b;font-size:13px;">Scalyns Support</p>
    </div>`;

  try {
    await sendSmtpEmail(config, {
      from: { email: fromEmail, name: fromName },
      html,
      replyTo: env.platformEmailReplyTo ?? fromEmail,
      subject,
      text,
      to: [{ email: input.toEmail }],
    });
  } catch (error) {
    console.error("[email] platform password reset send failed", {
      error: errorMessage(error),
      host: config.host,
      port: config.port,
      secure: config.secure,
      to: maskEmailLike(input.toEmail),
      username: maskEmailLike(config.username),
    });
    throw new ApiError(502, "platform_email_send_failed", "platform_email_send_failed");
  }
}

export function platformAppUrl(env: ApiEnv): string {
  return env.publicAppUrl ?? env.trustedOrigins[0] ?? "http://localhost:3001";
}

function platformSmtpConfig(env: ApiEnv): SmtpConfig | null {
  if (!env.platformSmtpHost || !env.platformSmtpPort || !env.platformSmtpUsername || !env.platformSmtpPassword) return null;
  return {
    host: env.platformSmtpHost,
    password: env.platformSmtpPassword,
    port: env.platformSmtpPort,
    secure: env.platformSmtpSecure ?? env.platformSmtpPort === 465,
    username: env.platformSmtpUsername,
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function maskEmailLike(value: string): string {
  const [local, domain] = value.split("@");
  if (!domain) return "***";
  return `${(local ?? "").slice(0, 2)}***@${domain}`;
}
