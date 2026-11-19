import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
}

export interface ImapConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
}

export interface EmailRecipient {
  email: string;
  name?: string;
}

export interface SendEmailInput {
  bcc?: EmailRecipient[];
  cc?: EmailRecipient[];
  from: EmailRecipient;
  html?: string;
  headers?: Record<string, string>;
  replyTo?: string;
  subject: string;
  text?: string;
  to: EmailRecipient[];
}

export interface ParsedMailboxMessage {
  date?: Date;
  flags?: string[];
  from: EmailRecipient[];
  html?: string;
  messageId?: string;
  references?: string;
  subject?: string;
  text?: string;
  to: EmailRecipient[];
}

export async function testSmtpConnection(config: SmtpConfig): Promise<void> {
  const transporter = createTransporter(config);
  await transporter.verify();
}

export async function sendSmtpEmail(config: SmtpConfig, input: SendEmailInput) {
  const transporter = createTransporter(config);
  return transporter.sendMail({
    bcc: formatRecipients(input.bcc),
    cc: formatRecipients(input.cc),
    from: formatRecipient(input.from),
    html: input.html,
    headers: input.headers,
    replyTo: input.replyTo,
    subject: input.subject,
    text: input.text,
    to: formatRecipients(input.to),
  });
}

export async function testImapConnection(config: ImapConfig): Promise<void> {
  const client = createImapClient(config);
  await client.connect();
  await client.logout();
}

export async function syncRecentInbox(config: ImapConfig, options: { limit?: number; mailbox?: string } = {}): Promise<ParsedMailboxMessage[]> {
  const client = createImapClient(config);
  await client.connect();
  const lock = await client.getMailboxLock(options.mailbox ?? "INBOX");
  try {
    const limit = options.limit ?? 25;
    const exists = client.mailbox ? client.mailbox.exists : 0;
    if (!exists) return [];
    const start = Math.max(1, exists - limit + 1);
    const messages: ParsedMailboxMessage[] = [];
    for await (const message of client.fetch(`${start}:*`, { envelope: true, flags: true, source: true })) {
      if (!message.source) continue;
      const parsed = await simpleParser(message.source as Buffer);
      messages.push({
        date: parsed.date,
        flags: Array.from(message.flags ?? []).map((flag) => String(flag)),
        from: addressList(parsed.from?.value),
        html: typeof parsed.html === "string" ? parsed.html : undefined,
        messageId: parsed.messageId,
        references: Array.isArray(parsed.references) ? parsed.references.join(" ") : parsed.references,
        subject: parsed.subject,
        text: parsed.text,
        to: addressList(Array.isArray(parsed.to) ? parsed.to.flatMap((item) => item.value) : parsed.to?.value),
      });
    }
    return messages;
  } finally {
    lock.release();
    await client.logout();
  }
}

export function renderTemplate(input: string, variables: Record<string, unknown>): string {
  return input.replace(/{{\s*([a-zA-Z0-9_.]+)\s*}}/g, (_match, key: string) => {
    const value = key.split(".").reduce<unknown>((current, part) => {
      if (current && typeof current === "object" && part in current) return (current as Record<string, unknown>)[part];
      return undefined;
    }, variables);
    return value === undefined || value === null ? "" : String(value);
  });
}

export function appendTrackingPixel(html: string, openUrl: string): string {
  const pixel = `<img src="${escapeHtml(openUrl)}" width="1" height="1" alt="" style="display:none" />`;
  return html.includes("</body>") ? html.replace("</body>", `${pixel}</body>`) : `${html}${pixel}`;
}

export function buildTrackingUrl(baseUrl: string, eventId: string): string {
  return `${baseUrl.replace(/\/$/, "")}/email/track/open/${encodeURIComponent(eventId)}`;
}

export function buildUnsubscribeUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}/email/unsubscribe/${encodeURIComponent(token)}`;
}

export function normalizeSubject(subject?: string | null): string {
  return (subject ?? "").replace(/^(re|fw|fwd):\s*/i, "").trim().toLowerCase();
}

function createTransporter(config: SmtpConfig) {
  return nodemailer.createTransport({
    auth: { pass: config.password, user: config.username },
    host: config.host,
    port: config.port,
    secure: config.secure,
  });
}

function createImapClient(config: ImapConfig) {
  return new ImapFlow({
    auth: { pass: config.password, user: config.username },
    host: config.host,
    port: config.port,
    secure: config.secure,
  });
}

function formatRecipients(recipients?: EmailRecipient[]) {
  return recipients?.map(formatRecipient).join(", ");
}

function formatRecipient(recipient: EmailRecipient) {
  return recipient.name ? `"${recipient.name.replace(/"/g, "'")}" <${recipient.email}>` : recipient.email;
}

function addressList(addresses?: Array<{ address?: string; name?: string }>): EmailRecipient[] {
  return (addresses ?? []).flatMap((address) => address.address ? [{ email: address.address.toLowerCase(), name: address.name }] : []);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
