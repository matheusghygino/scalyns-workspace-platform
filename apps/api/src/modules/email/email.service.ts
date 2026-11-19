import { appendTrackingPixel, buildTrackingUrl, buildUnsubscribeUrl, normalizeSubject, renderTemplate, sendSmtpEmail, syncRecentInbox, testImapConnection, testSmtpConnection, type EmailRecipient, type ImapConfig, type SmtpConfig } from "@scalyns/email";
import { and, count, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { contactEmailPreferences, contacts, contactTags, emailAccounts, emailCampaignRecipients, emailCampaigns, emailDeliveryJobs, emailEvents, emailMessages, emailTemplates, emailThreads, leadTags, leads, type db } from "@scalyns/db";

import { badRequest, notFound } from "../../shared/http/errors.js";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import type { ApiEnv } from "../../shared/env.js";
import { requireExternalDelivery } from "../demo/demo.delivery.js";
import type { CampaignEstimateInput, CampaignPreviewInput, CampaignTestInput, CreateCampaignInput, CreateEmailAccountInput, CreateScalynsPostalAccountInput, SendEmailInput } from "./email.validators.js";

type Actor = { membershipId: string; permissions?: readonly string[]; userId: string; workspaceId: string };

export async function listEmailAccounts(database: typeof db, actor: { membershipId: string; permissions?: readonly string[]; workspaceId: string }) {
  const rows = await database.select().from(emailAccounts).where(and(eq(emailAccounts.workspaceId, actor.workspaceId), isNull(emailAccounts.archivedAt))).orderBy(desc(emailAccounts.createdAt));
  return rows.filter((account) => canReadAccount(account, actor)).map(publicAccount);
}

export async function createEmailAccount(database: typeof db, input: CreateEmailAccountInput, actor: Actor) {
  ensureCanManageAccountInput(input, actor);
  await ensureUniqueEmailAccount(database, input.email, actor.workspaceId);
  const [account] = await database
    .insert(emailAccounts)
    .values({ ...encryptEmailAccountSecrets(input), ownerMembershipId: input.type === "personal" ? actor.membershipId : null, provider: "smtp_imap", status: "disconnected", workspaceId: actor.workspaceId })
    .returning();
  return publicAccount(account!);
}

export async function createScalynsPostalMarketingAccount(database: typeof db, input: CreateScalynsPostalAccountInput, env: ApiEnv, actor: Actor) {
  ensureCanManageAccountInput({ type: "marketing" }, actor);
  const config = scalynsPostalMarketingConfig(env);
  if (!config.enabled) throw badRequest("scalyns_postal_not_configured");
  if (config.defaultDomain && !input.email.endsWith(`@${config.defaultDomain}`)) throw badRequest("postal_sender_domain_not_allowed");
  await ensureUniqueEmailAccount(database, input.email, actor.workspaceId);
  const [account] = await database.insert(emailAccounts).values({
    displayName: input.displayName,
    email: input.email,
    imapHost: null,
    imapPassword: null,
    imapPort: null,
    imapUsername: null,
    ownerMembershipId: null,
    provider: "postal_smtp",
    replyTo: input.replyTo,
    smtpHost: config.smtpHost,
    smtpPassword: encryptSecret(config.smtpPassword, undefined),
    smtpPort: config.smtpPort,
    smtpSecure: config.smtpSecure,
    smtpUsername: config.smtpUsername,
    status: "disconnected",
    type: "marketing",
    workspaceId: actor.workspaceId,
  }).returning();
  return publicAccount(account!);
}

export function scalynsPostalMarketingConfig(env: ApiEnv) {
  const enabled = Boolean(env.scalynsPostalSmtpHost && env.scalynsPostalSmtpPassword && env.scalynsPostalSmtpPort);
  return {
    defaultDomain: env.scalynsPostalDefaultDomain,
    enabled,
    smtpHost: env.scalynsPostalSmtpHost,
    smtpPort: env.scalynsPostalSmtpPort,
    smtpSecure: env.scalynsPostalSmtpSecure ?? false,
    smtpUsername: env.scalynsPostalSmtpUsername ?? "x",
    smtpPassword: env.scalynsPostalSmtpPassword,
  };
}

export async function updateEmailAccount(database: typeof db, accountId: string, input: Partial<CreateEmailAccountInput>, actor: Actor) {
  const existing = await getAccount(database, accountId, actor.workspaceId);
  ensureCanManageAccount(existing, actor);
  if (input.type && input.type !== existing.type) ensureCanManageAccountInput(input as CreateEmailAccountInput, actor);
  if (input.email) await ensureUniqueEmailAccount(database, input.email, actor.workspaceId, accountId);
  const ownerMembershipId = input.type === "personal" ? actor.membershipId : input.type ? null : undefined;
  const [account] = await database.update(emailAccounts).set({ ...encryptEmailAccountSecrets(input), ownerMembershipId, updatedAt: new Date() }).where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.workspaceId, actor.workspaceId))).returning();
  return publicAccount(account!);
}

async function ensureUniqueEmailAccount(database: typeof db, email: string, workspaceId: string, excludeAccountId?: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const [existing] = await database.select({ id: emailAccounts.id }).from(emailAccounts).where(and(eq(emailAccounts.workspaceId, workspaceId), eq(emailAccounts.email, normalizedEmail), isNull(emailAccounts.archivedAt))).limit(1);
  if (existing && existing.id !== excludeAccountId) throw badRequest("email_account_already_exists");
}

export async function archiveEmailAccount(database: typeof db, accountId: string, actor: Actor) {
  const account = await getAccount(database, accountId, actor.workspaceId);
  ensureCanManageAccount(account, actor);
  await database.update(emailAccounts).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.workspaceId, actor.workspaceId)));
}

export async function testEmailAccount(database: typeof db, accountId: string, actor: Actor) {
  const account = await getAccount(database, accountId, actor.workspaceId);
  ensureCanManageAccount(account, actor);
  try {
    const smtp = smtpConfig(account);
    if (smtp) await testSmtpConnection(smtp);
    const imap = imapConfig(account);
    if (imap) await testImapConnection(imap);
    if (!smtp && !imap) throw badRequest("email_account_missing_smtp_imap_config");
    const [updated] = await database.update(emailAccounts).set({ lastError: null, status: "connected", updatedAt: new Date() }).where(eq(emailAccounts.id, accountId)).returning();
    return publicAccount(updated!);
  } catch (error) {
    const message = emailErrorMessage(error, "connection_failed");
    await database.update(emailAccounts).set({ lastError: message, status: "error", updatedAt: new Date() }).where(eq(emailAccounts.id, accountId));
    throw badRequest(message);
  }
}

export async function syncEmailAccount(database: typeof db, accountId: string, input: { limit: number }, actor: Actor) {
  const account = await getAccount(database, accountId, actor.workspaceId);
  ensureCanManageAccount(account, actor);
  const config = imapConfig(account);
  if (!config) throw badRequest("email_account_missing_imap_config");
  const mailboxConfigs = [
    { folder: "inbox", mailboxes: ["INBOX"] },
    { folder: "spam", mailboxes: ["Spam", "Junk", "Junk Email"] },
  ];
  let created = 0;
  let synced = 0;
  try {
    for (const mailboxConfig of mailboxConfigs) {
      for (const mailbox of mailboxConfig.mailboxes) {
        let messages: Awaited<ReturnType<typeof syncRecentInbox>> = [];
        try {
          messages = await syncRecentInbox(config, { limit: input.limit, mailbox });
        } catch (error) {
          if (mailboxConfig.folder === "spam") continue;
          throw error;
        }
        synced += messages.length;
        for (const message of messages) {
          if (message.messageId) {
            const [existing] = await database.select({ id: emailMessages.id }).from(emailMessages).where(and(eq(emailMessages.workspaceId, actor.workspaceId), eq(emailMessages.messageIdHeader, message.messageId))).limit(1);
            if (existing) continue;
          }
          const association = await findAssociation(database, actor.workspaceId, [...message.from, ...message.to].map((item) => item.email));
          const receivedAt = message.date ?? new Date();
          const readAt = message.flags?.some((flag) => flag.toLowerCase().includes("seen")) ? receivedAt : null;
          const thread = await findOrCreateThread(database, {
            accountId,
            association,
            folder: mailboxConfig.folder,
            messageAt: receivedAt,
            participants: uniqueRecipients([...message.from, ...message.to]),
            subject: message.subject ?? "(no subject)",
            workspaceId: actor.workspaceId,
          });
          const [row] = await database.insert(emailMessages).values({
            contactId: association.contactId,
            direction: "inbound",
            emailAccountId: accountId,
            folder: mailboxConfig.folder,
            fromEmail: message.from[0]?.email ?? account.email,
            fromName: message.from[0]?.name,
            htmlBody: message.html,
            leadId: association.leadId,
            messageIdHeader: message.messageId,
            organizationId: association.organizationId,
            readAt,
            receivedAt,
            references: message.references,
            status: "received",
            subject: message.subject,
            textBody: message.text,
            threadId: thread.id,
            toRecipients: message.to,
            workspaceId: actor.workspaceId,
          }).returning();
          await recordEmailEvent(database, actor.workspaceId, "email.received", { accountId, folder: mailboxConfig.folder, messageId: row!.id });
          created += 1;
        }
        break;
      }
    }
  } catch (error) {
    const message = emailErrorMessage(error, "sync_failed");
    await database.update(emailAccounts).set({ lastError: message, status: "error", updatedAt: new Date() }).where(eq(emailAccounts.id, accountId));
    throw badRequest(message);
  }
  await database.update(emailAccounts).set({ lastSyncAt: new Date(), status: "connected", updatedAt: new Date() }).where(eq(emailAccounts.id, accountId));
  return { created, synced };
}

export async function sendDirectEmail(database: typeof db, input: SendEmailInput, actor: Actor) {
  await requireExternalDelivery(database, actor.workspaceId);
  const account = await getAccount(database, input.accountId, actor.workspaceId);
  ensureCanSendFromAccount(account, actor);
  const config = smtpConfig(account);
  if (!config) throw badRequest("email_account_missing_smtp_config");
  const sentAt = new Date();
  const association = { contactId: input.contactId, leadId: input.leadId, organizationId: input.organizationId };
  const thread = await findOrCreateThread(database, { accountId: account.id, association, folder: "sent", messageAt: sentAt, participants: uniqueRecipients([{ email: account.email, name: account.displayName ?? undefined }, ...input.to]), subject: input.subject, workspaceId: actor.workspaceId });
  const [message] = await database.insert(emailMessages).values({
    bccRecipients: input.bcc,
    ccRecipients: input.cc,
    contactId: input.contactId,
    direction: "outbound",
    emailAccountId: account.id,
    folder: "sent",
    fromEmail: account.email,
    fromName: account.displayName,
    htmlBody: input.htmlBody,
    leadId: input.leadId,
    organizationId: input.organizationId,
    sentAt,
    status: "sending",
    subject: input.subject,
    textBody: input.textBody,
    threadId: thread.id,
    toRecipients: input.to,
    workspaceId: actor.workspaceId,
  }).returning();

  try {
    const result = await sendSmtpEmail(config, { bcc: input.bcc, cc: input.cc, from: { email: account.email, name: account.displayName ?? undefined }, html: input.htmlBody, replyTo: account.replyTo ?? undefined, subject: input.subject, text: input.textBody, to: input.to });
    const [updated] = await database.update(emailMessages).set({ providerMessageId: result.messageId, sentAt, status: "sent", updatedAt: new Date() }).where(eq(emailMessages.id, message!.id)).returning();
    await recordEmailEvent(database, actor.workspaceId, "email.sent", { accountId: account.id, messageId: message!.id, providerMessageId: result.messageId });
    return updated;
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "send_failed";
    const [updated] = await database.update(emailMessages).set({ error: messageText, failedAt: new Date(), status: "failed", updatedAt: new Date() }).where(eq(emailMessages.id, message!.id)).returning();
    await recordEmailEvent(database, actor.workspaceId, "email.failed", { accountId: account.id, error: messageText, messageId: message!.id });
    return updated;
  }
}

export async function listThreads(database: typeof db, actor: { accountId?: string; folder?: "all" | "inbox" | "sent" | "spam"; membershipId: string; permissions?: readonly string[]; workspaceId: string }) {
  const visibleIds = await visibleAccountIds(database, actor);
  const accountIds = actor.accountId ? visibleIds.filter((id) => id === actor.accountId) : visibleIds;
  if (accountIds.length === 0) return [];
  const conditions = [eq(emailThreads.workspaceId, actor.workspaceId), inArray(emailThreads.emailAccountId, accountIds)];
  if (actor.folder && actor.folder !== "all") conditions.push(eq(emailThreads.folder, actor.folder));
  const threads = await database.select().from(emailThreads).where(and(...conditions)).orderBy(desc(emailThreads.lastMessageAt)).limit(100);
  if (threads.length === 0) return [];
  const unreadRows = await database.select({ id: emailMessages.id, threadId: emailMessages.threadId }).from(emailMessages).where(and(eq(emailMessages.workspaceId, actor.workspaceId), inArray(emailMessages.threadId, threads.map((thread) => thread.id)), eq(emailMessages.direction, "inbound"), isNull(emailMessages.readAt)));
  const unreadByThread = new Map<string, number>();
  for (const row of unreadRows) {
    if (!row.threadId) continue;
    unreadByThread.set(row.threadId, (unreadByThread.get(row.threadId) ?? 0) + 1);
  }
  return threads.map((thread) => ({ ...thread, unreadCount: unreadByThread.get(thread.id) ?? 0 }));
}

export async function getThread(database: typeof db, threadId: string, actor: { membershipId: string; permissions?: readonly string[]; workspaceId: string }) {
  const [thread] = await database.select().from(emailThreads).where(and(eq(emailThreads.id, threadId), eq(emailThreads.workspaceId, actor.workspaceId))).limit(1);
  if (!thread) throw notFound("email_thread_not_found");
  const accountIds = await visibleAccountIds(database, actor);
  if (!thread.emailAccountId || !accountIds.includes(thread.emailAccountId)) throw notFound("email_thread_not_found");
  await database.update(emailMessages).set({ readAt: new Date(), updatedAt: new Date() }).where(and(eq(emailMessages.threadId, threadId), eq(emailMessages.workspaceId, actor.workspaceId), eq(emailMessages.direction, "inbound"), isNull(emailMessages.readAt)));
  const messages = await database.select().from(emailMessages).where(and(eq(emailMessages.threadId, threadId), eq(emailMessages.workspaceId, actor.workspaceId))).orderBy(emailMessages.createdAt);
  return { messages, thread };
}

export async function updateMessageReadState(database: typeof db, messageId: string, input: { read: boolean }, actor: { membershipId: string; permissions?: readonly string[]; workspaceId: string }) {
  const [message] = await database.select().from(emailMessages).where(and(eq(emailMessages.id, messageId), eq(emailMessages.workspaceId, actor.workspaceId))).limit(1);
  if (!message) throw notFound("email_message_not_found");
  const accountIds = await visibleAccountIds(database, actor);
  if (!message.emailAccountId || !accountIds.includes(message.emailAccountId)) throw notFound("email_message_not_found");
  const [updated] = await database.update(emailMessages).set({ readAt: input.read ? new Date() : null, updatedAt: new Date() }).where(eq(emailMessages.id, messageId)).returning();
  return updated!;
}

export async function listTemplates(database: typeof db, actor: { workspaceId: string }) {
  return database.select().from(emailTemplates).where(and(eq(emailTemplates.workspaceId, actor.workspaceId), isNull(emailTemplates.archivedAt))).orderBy(desc(emailTemplates.createdAt));
}

export async function createTemplate(database: typeof db, input: Omit<typeof emailTemplates.$inferInsert, "workspaceId">, actor: { workspaceId: string }) {
  const [template] = await database.insert(emailTemplates).values({ ...input, workspaceId: actor.workspaceId }).returning();
  return template!;
}

export async function updateTemplate(database: typeof db, templateId: string, input: Partial<typeof emailTemplates.$inferInsert>, actor: { workspaceId: string }) {
  const [template] = await database.update(emailTemplates).set({ ...input, updatedAt: new Date() }).where(and(eq(emailTemplates.id, templateId), eq(emailTemplates.workspaceId, actor.workspaceId))).returning();
  if (!template) throw notFound("email_template_not_found");
  return template;
}

export async function archiveTemplate(database: typeof db, templateId: string, actor: { workspaceId: string }) {
  await updateTemplate(database, templateId, { archivedAt: new Date(), status: "archived" }, actor);
}

export async function listCampaigns(database: typeof db, actor: { workspaceId: string }) {
  const campaigns = await database.select().from(emailCampaigns).where(and(eq(emailCampaigns.workspaceId, actor.workspaceId), isNull(emailCampaigns.archivedAt))).orderBy(desc(emailCampaigns.createdAt));
  const stats = await campaignStats(database, actor.workspaceId);
  return campaigns.map((campaign) => ({ ...campaign, stats: stats.get(campaign.id) ?? emptyCampaignStats() }));
}

export interface CampaignStats {
  bounced: number;
  clicked: number;
  delivered: number;
  failed: number;
  opened: number;
  sent: number;
  total: number;
  unsubscribed: number;
}

function emptyCampaignStats(): CampaignStats {
  return { bounced: 0, clicked: 0, delivered: 0, failed: 0, opened: 0, sent: 0, total: 0, unsubscribed: 0 };
}

async function campaignStats(database: typeof db, workspaceId: string) {
  const rows = await database
    .select({
      bounced: sql<number>`count(*) filter (where ${emailCampaignRecipients.bouncedAt} is not null or ${emailCampaignRecipients.status} = 'bounced')`,
      campaignId: emailCampaignRecipients.campaignId,
      clicked: sql<number>`count(*) filter (where ${emailCampaignRecipients.clickedAt} is not null)`,
      delivered: sql<number>`count(*) filter (where ${emailCampaignRecipients.deliveredAt} is not null)`,
      failed: sql<number>`count(*) filter (where ${emailCampaignRecipients.failedAt} is not null or ${emailCampaignRecipients.status} = 'failed')`,
      opened: sql<number>`count(*) filter (where ${emailCampaignRecipients.openedAt} is not null)`,
      sent: sql<number>`count(*) filter (where ${emailCampaignRecipients.sentAt} is not null)`,
      total: count(),
      unsubscribed: sql<number>`count(*) filter (where ${emailCampaignRecipients.status} = 'unsubscribed')`,
    })
    .from(emailCampaignRecipients)
    .where(eq(emailCampaignRecipients.workspaceId, workspaceId))
    .groupBy(emailCampaignRecipients.campaignId);
  return new Map(rows.map((row) => [row.campaignId, {
    bounced: Number(row.bounced),
    clicked: Number(row.clicked),
    delivered: Number(row.delivered),
    failed: Number(row.failed),
    opened: Number(row.opened),
    sent: Number(row.sent),
    total: Number(row.total),
    unsubscribed: Number(row.unsubscribed),
  } satisfies CampaignStats]));
}

export async function createCampaign(database: typeof db, input: CreateCampaignInput, actor: Actor) {
  const account = await getAccount(database, input.emailAccountId, actor.workspaceId);
  if (account.type !== "marketing") throw badRequest("campaign_requires_marketing_account");
  await getTemplate(database, input.templateId, actor.workspaceId);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (input.status === "scheduled" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) throw badRequest("campaign_schedule_invalid");
  const [campaign] = await database.insert(emailCampaigns).values({
    createdByMembershipId: actor.membershipId,
    emailAccountId: input.emailAccountId,
    name: input.name,
    resendUnopenedAfterHours: input.resendUnopenedAfterHours,
    scheduledAt,
    segmentConfig: input.segmentConfig,
    status: input.status,
    subject: input.subject,
    templateId: input.templateId,
    workspaceId: actor.workspaceId,
  }).returning();
  return campaign;
}

export async function estimateCampaignRecipients(database: typeof db, input: CampaignEstimateInput, actor: { workspaceId: string }) {
  const recipients = await collectCampaignRecipients(database, actor.workspaceId, input.segmentConfig as CampaignSegment);
  const emails = Array.from(new Set(recipients.map((row) => row.email)));
  const optedOut = emails.length > 0 ? await database.select().from(contactEmailPreferences).where(and(eq(contactEmailPreferences.workspaceId, actor.workspaceId), eq(contactEmailPreferences.marketingOptOut, true), inArray(contactEmailPreferences.email, emails))) : [];
  const optedOutEmails = new Set(optedOut.map((row) => row.email));
  const deliverable = recipients.filter((recipient) => !optedOutEmails.has(recipient.email));
  return {
    deliverable: deliverable.length,
    optedOut: recipients.length - deliverable.length,
    preview: deliverable.slice(0, 25),
    total: recipients.length,
  };
}

export async function getCampaign(database: typeof db, campaignId: string, actor: { workspaceId: string }) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  const recipients = await database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.workspaceId, actor.workspaceId), eq(emailCampaignRecipients.campaignId, campaignId))).orderBy(desc(emailCampaignRecipients.createdAt));
  return { campaign, recipients };
}

export async function getCampaignAnalytics(database: typeof db, campaignId: string, actor: { workspaceId: string }) {
  await requireCampaign(database, campaignId, actor.workspaceId);
  const recipients = await database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.workspaceId, actor.workspaceId), eq(emailCampaignRecipients.campaignId, campaignId)));
  const events = await database.select().from(emailEvents).where(and(eq(emailEvents.workspaceId, actor.workspaceId), inArray(emailEvents.eventType, ["campaign.recipient.sent", "campaign.recipient.delivered", "campaign.recipient.delayed", "campaign.recipient.opened", "campaign.recipient.clicked", "campaign.recipient.failed", "campaign.recipient.bounced", "campaign.recipient.held", "campaign.recipient.complained", "campaign.recipient.unsubscribed"])));
  const campaignEvents = events.filter((event) => event.payload?.campaignId === campaignId);
  const total = recipients.length;
  const sent = recipients.filter((recipient) => Boolean(recipient.sentAt)).length;
  const delivered = recipients.filter((recipient) => Boolean(recipient.deliveredAt)).length;
  const opened = recipients.filter((recipient) => Boolean(recipient.openedAt)).length;
  const clicked = recipients.filter((recipient) => Boolean(recipient.clickedAt)).length;
  const failed = recipients.filter((recipient) => recipient.status === "failed" || Boolean(recipient.failedAt)).length;
  const bounced = recipients.filter((recipient) => Boolean(recipient.bouncedAt) || recipient.status === "bounced").length;
  const delayed = recipients.filter((recipient) => Boolean(recipient.delayedAt) || recipient.status === "delayed").length;
  const held = recipients.filter((recipient) => Boolean(recipient.heldAt) || recipient.status === "held").length;
  const complained = recipients.filter((recipient) => Boolean(recipient.complainedAt) || recipient.status === "complained").length;
  const unsubscribed = recipients.filter((recipient) => recipient.status === "unsubscribed").length;
  const pending = recipients.filter((recipient) => recipient.status === "pending").length;
  const linkClicks = new Map<string, { clicks: number; recipients: Set<string> }>();
  for (const event of campaignEvents) {
    if (event.eventType !== "campaign.recipient.clicked") continue;
    const url = typeof event.payload?.url === "string" ? event.payload.url : "unknown";
    const entry = linkClicks.get(url) ?? { clicks: 0, recipients: new Set<string>() };
    entry.clicks += 1;
    if (typeof event.payload?.campaignRecipientId === "string") entry.recipients.add(event.payload.campaignRecipientId);
    linkClicks.set(url, entry);
  }
  return {
    events: campaignEvents.slice(-100),
    kpis: {
      clickRate: rate(clicked, sent),
      bounced,
      bounceRate: rate(bounced, sent),
      clicked,
      complained,
      complaintRate: rate(complained, sent),
      delayed,
      delivered,
      deliveryRate: rate(delivered, sent),
      failed,
      failureRate: rate(failed, total),
      held,
      openRate: rate(opened, sent),
      opened,
      pending,
      sent,
      total,
      unsubscribed,
      unsubscribeRate: rate(unsubscribed, sent),
    },
    links: Array.from(linkClicks.entries())
      .map(([url, entry]) => ({ clicks: entry.clicks, uniqueClicks: entry.recipients.size, url }))
      .sort((a, b) => b.clicks - a.clicks),
    series: campaignSeries(recipients),
  };
}

function campaignSeries(recipients: Array<typeof emailCampaignRecipients.$inferSelect>) {
  const days = new Map<string, { bounced: number; clicked: number; date: string; delivered: number; failed: number; opened: number; sent: number }>();
  const bucket = (date: Date) => {
    const key = date.toISOString().slice(0, 10);
    const entry = days.get(key) ?? { bounced: 0, clicked: 0, date: key, delivered: 0, failed: 0, opened: 0, sent: 0 };
    days.set(key, entry);
    return entry;
  };
  for (const recipient of recipients) {
    if (recipient.sentAt) bucket(recipient.sentAt).sent += 1;
    if (recipient.deliveredAt) bucket(recipient.deliveredAt).delivered += 1;
    if (recipient.openedAt) bucket(recipient.openedAt).opened += 1;
    if (recipient.clickedAt) bucket(recipient.clickedAt).clicked += 1;
    if (recipient.bouncedAt) bucket(recipient.bouncedAt).bounced += 1;
    if (recipient.failedAt) bucket(recipient.failedAt).failed += 1;
  }
  return Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function processPostalWebhook(database: typeof db, payload: Record<string, unknown>) {
  const message = postalMessage(payload);
  const providerMessageId = messageIdFromPostal(message);
  const recipientEmail = typeof message?.to === "string" ? message.to.toLowerCase() : undefined;
  const eventType = postalEventType(payload);
  const occurredAt = postalTimestamp(payload);
  const recipient = providerMessageId ? await findRecipientByProviderMessageId(database, providerMessageId) : null;
  if (!recipient) return { matched: false, providerMessageId, recipientEmail, type: eventType };

  const patch: Partial<typeof emailCampaignRecipients.$inferInsert> = { updatedAt: new Date() };
  if (eventType === "campaign.recipient.delivered") {
    patch.deliveredAt = recipient.deliveredAt ?? occurredAt;
    patch.status = recipient.status === "clicked" || recipient.status === "opened" ? recipient.status : "delivered";
  } else if (eventType === "campaign.recipient.delayed") {
    patch.delayedAt = occurredAt;
    patch.status = "delayed";
  } else if (eventType === "campaign.recipient.bounced") {
    patch.bouncedAt = occurredAt;
    patch.failedAt = recipient.failedAt ?? occurredAt;
    patch.status = "bounced";
    patch.error = stringFromPayload(payload, "details") ?? "bounced";
  } else if (eventType === "campaign.recipient.failed") {
    patch.failedAt = recipient.failedAt ?? occurredAt;
    patch.status = "failed";
    patch.error = stringFromPayload(payload, "details") ?? "delivery_failed";
  } else if (eventType === "campaign.recipient.held") {
    patch.heldAt = occurredAt;
    patch.status = "held";
  } else if (eventType === "campaign.recipient.complained") {
    patch.complainedAt = occurredAt;
    patch.status = "complained";
  } else if (eventType === "campaign.recipient.opened") {
    patch.openedAt = recipient.openedAt ?? occurredAt;
    patch.status = recipient.status === "clicked" ? "clicked" : "opened";
  } else if (eventType === "campaign.recipient.clicked") {
    patch.clickedAt = recipient.clickedAt ?? occurredAt;
    patch.openedAt = recipient.openedAt ?? occurredAt;
    patch.status = "clicked";
  }
  await database.update(emailCampaignRecipients).set(patch).where(eq(emailCampaignRecipients.id, recipient.id));
  await recordEmailEvent(database, recipient.workspaceId, eventType, { campaignId: recipient.campaignId, campaignRecipientId: recipient.id, provider: "postal", providerMessageId, raw: payload, url: stringFromPayload(payload, "url") });
  return { matched: true, recipientId: recipient.id, type: eventType };
}

export async function previewCampaign(database: typeof db, campaignId: string, input: CampaignPreviewInput, actor: { workspaceId: string }, baseUrl: string) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  const template = await getTemplate(database, campaign.templateId!, actor.workspaceId);
  return renderCampaignContent(campaign, template, sampleRecipient(input), actor.workspaceId, baseUrl);
}

export async function sendCampaignTest(database: typeof db, campaignId: string, input: CampaignTestInput, actor: Actor, baseUrl: string) {
  await requireExternalDelivery(database, actor.workspaceId);
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  const account = await getAccount(database, campaign.emailAccountId!, actor.workspaceId);
  if (account.type !== "marketing") throw badRequest("campaign_requires_marketing_account");
  const template = await getTemplate(database, campaign.templateId!, actor.workspaceId);
  const config = smtpConfig(account);
  if (!config) throw badRequest("email_account_missing_smtp_config");
  const rendered = renderCampaignContent(campaign, template, { email: input.email, name: input.name }, actor.workspaceId, baseUrl);
  const result = await sendSmtpEmail(config, { from: { email: account.email, name: account.displayName ?? undefined }, html: rendered.html, replyTo: account.replyTo ?? undefined, subject: `[TEST] ${rendered.subject}`, text: rendered.text, to: [{ email: input.email, name: input.name }] });
  await recordEmailEvent(database, actor.workspaceId, "campaign.test.sent", { campaignId: campaign.id, providerMessageId: result.messageId, to: input.email });
  return { messageId: result.messageId, ok: true };
}

export async function updateCampaign(database: typeof db, campaignId: string, input: Partial<CreateCampaignInput>, actor: Actor) {
  const existing = await requireCampaign(database, campaignId, actor.workspaceId);
  if (existing.status === "completed" || existing.status === "sending") throw badRequest("campaign_not_editable");
  if (input.emailAccountId) {
    const account = await getAccount(database, input.emailAccountId, actor.workspaceId);
    if (account.type !== "marketing") throw badRequest("campaign_requires_marketing_account");
  }
  if (input.templateId) await getTemplate(database, input.templateId, actor.workspaceId);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
  if (input.status === "scheduled" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) throw badRequest("campaign_schedule_invalid");
  const [campaign] = await database.update(emailCampaigns).set({
    emailAccountId: input.emailAccountId,
    name: input.name,
    resendUnopenedAfterHours: input.resendUnopenedAfterHours,
    scheduledAt,
    segmentConfig: input.segmentConfig,
    status: input.status,
    subject: input.subject,
    templateId: input.templateId,
    updatedAt: new Date(),
  }).where(and(eq(emailCampaigns.id, campaignId), eq(emailCampaigns.workspaceId, actor.workspaceId))).returning();
  return campaign;
}

export async function archiveCampaign(database: typeof db, campaignId: string, actor: Actor) {
  await requireCampaign(database, campaignId, actor.workspaceId);
  await database.update(emailCampaigns).set({ archivedAt: new Date(), status: "archived", updatedAt: new Date() }).where(and(eq(emailCampaigns.id, campaignId), eq(emailCampaigns.workspaceId, actor.workspaceId)));
}

export async function sendCampaign(database: typeof db, campaignId: string, actor: Actor, baseUrl: string, maxRecipients: number) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  if (campaign.status === "cancelled") throw badRequest("campaign_cancelled");
  if (campaign.status === "completed") throw badRequest("campaign_already_sent");
  if (campaign.status === "sending") throw badRequest("campaign_already_sending");
  const account = await getAccount(database, campaign.emailAccountId!, actor.workspaceId);
  if (account.type !== "marketing") throw badRequest("campaign_requires_marketing_account");
  await getTemplate(database, campaign.templateId!, actor.workspaceId);
  const recipients = await materializeCampaignRecipients(database, campaign, actor.workspaceId);
  if (recipients.length > maxRecipients) {
    throw badRequest(`campaign_recipient_limit_exceeded: limite de ${maxRecipients} destinatarios por envio durante o aquecimento. Reduza o publico.`);
  }
  await database.update(emailCampaigns).set({ startedAt: new Date(), status: "sending", updatedAt: new Date() }).where(eq(emailCampaigns.id, campaign.id));
  if (recipients.length > 0) {
    await database.insert(emailDeliveryJobs).values(recipients.map((recipient) => ({ payload: { baseUrl, campaignId: campaign.id, campaignRecipientId: recipient.id }, type: "send_campaign_recipient", workspaceId: actor.workspaceId }))).onConflictDoNothing();
  }
  const processed = await processEmailJobs(database, { limit: 25, workspaceId: actor.workspaceId });
  return { campaignId, processed, queued: recipients.length };
}

export async function cancelCampaign(database: typeof db, campaignId: string, actor: Actor) {
  await requireCampaign(database, campaignId, actor.workspaceId);
  const cancelled = await database.update(emailCampaignRecipients).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(emailCampaignRecipients.workspaceId, actor.workspaceId), eq(emailCampaignRecipients.campaignId, campaignId), eq(emailCampaignRecipients.status, "pending"))).returning({ id: emailCampaignRecipients.id });
  await database.update(emailDeliveryJobs).set({ status: "cancelled", updatedAt: new Date() }).where(and(
    eq(emailDeliveryJobs.workspaceId, actor.workspaceId),
    eq(emailDeliveryJobs.type, "send_campaign_recipient"),
    inArray(emailDeliveryJobs.status, ["pending", "running"]),
    sql`${emailDeliveryJobs.payload}->>'campaignId' = ${campaignId}`,
  ));
  await database.update(emailCampaigns).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(emailCampaigns.id, campaignId), eq(emailCampaigns.workspaceId, actor.workspaceId)));
  return { campaignId, cancelled: cancelled.length };
}

export async function resendUnopened(database: typeof db, campaignId: string, actor: Actor, baseUrl: string) {
  await requireCampaign(database, campaignId, actor.workspaceId);
  const rows = await database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.workspaceId, actor.workspaceId), eq(emailCampaignRecipients.campaignId, campaignId), eq(emailCampaignRecipients.status, "sent")));
  const recipients = rows.filter((recipient) => !recipient.openedAt && !recipient.resendOfRecipientId);
  if (recipients.length === 0) return { queued: 0 };
  const inserted = await database.insert(emailCampaignRecipients).values(recipients.map((recipient) => ({ campaignId, contactId: recipient.contactId, email: recipient.email, leadId: recipient.leadId, name: recipient.name, resendOfRecipientId: recipient.id, status: "pending", workspaceId: actor.workspaceId }))).returning();
  await database.insert(emailDeliveryJobs).values(inserted.map((recipient) => ({ payload: { baseUrl, campaignId, campaignRecipientId: recipient.id }, type: "send_campaign_recipient", workspaceId: actor.workspaceId }))).onConflictDoNothing();
  return { queued: inserted.length };
}

export async function processEmailJobs(database: typeof db, input: { limit: number; workspaceId?: string }) {
  const jobs = await database.select().from(emailDeliveryJobs).where(and(
    input.workspaceId ? eq(emailDeliveryJobs.workspaceId, input.workspaceId) : undefined,
    eq(emailDeliveryJobs.status, "pending"),
    lte(emailDeliveryJobs.runAfter, new Date()),
  )).orderBy(emailDeliveryJobs.runAfter).limit(input.limit);
  let completed = 0;
  let failed = 0;
  for (const job of jobs) {
    await database.update(emailDeliveryJobs).set({ attempts: job.attempts + 1, status: "running", updatedAt: new Date() }).where(eq(emailDeliveryJobs.id, job.id));
    try {
      if (job.type === "send_campaign_recipient") await sendCampaignRecipientJob(database, job.payload, job.workspaceId);
      await database.update(emailDeliveryJobs).set({ status: "completed", updatedAt: new Date() }).where(eq(emailDeliveryJobs.id, job.id));
      completed += 1;
    } catch (error) {
      const lastError = error instanceof Error ? error.message : "job_failed";
      const status = job.attempts + 1 >= job.maxAttempts ? "failed" : "pending";
      await database.update(emailDeliveryJobs).set({ lastError, runAfter: new Date(Date.now() + 5 * 60 * 1000), status, updatedAt: new Date() }).where(eq(emailDeliveryJobs.id, job.id));
      failed += 1;
    }
  }
  const finalized = await finalizeCampaigns(database, input.workspaceId);
  return { completed, failed, finalized, picked: jobs.length };
}

async function finalizeCampaigns(database: typeof db, workspaceId?: string) {
  const sending = await database.select().from(emailCampaigns).where(and(
    workspaceId ? eq(emailCampaigns.workspaceId, workspaceId) : undefined,
    eq(emailCampaigns.status, "sending"),
    isNull(emailCampaigns.archivedAt),
  )).limit(200);
  let finalized = 0;
  for (const campaign of sending) {
    const [pendingJobs] = await database.select({ value: count() }).from(emailDeliveryJobs).where(and(
      eq(emailDeliveryJobs.workspaceId, campaign.workspaceId),
      eq(emailDeliveryJobs.type, "send_campaign_recipient"),
      inArray(emailDeliveryJobs.status, ["pending", "running"]),
      sql`${emailDeliveryJobs.payload}->>'campaignId' = ${campaign.id}`,
    ));
    const [pendingRecipients] = await database.select({ value: count() }).from(emailCampaignRecipients).where(and(
      eq(emailCampaignRecipients.workspaceId, campaign.workspaceId),
      eq(emailCampaignRecipients.campaignId, campaign.id),
      eq(emailCampaignRecipients.status, "pending"),
    ));
    if (Number(pendingJobs?.value ?? 0) === 0 && Number(pendingRecipients?.value ?? 0) === 0) {
      await database.update(emailCampaigns).set({ completedAt: new Date(), status: "completed", updatedAt: new Date() }).where(eq(emailCampaigns.id, campaign.id));
      finalized += 1;
    }
  }
  return finalized;
}

/** Dispatches scheduled campaigns whose time has come and drains the delivery queue. */
export async function runEmailQueue(database: typeof db, input: { baseUrl: string; limit: number; maxRecipients: number }) {
  const dispatched = await dispatchScheduledCampaigns(database, input);
  const processed = await processEmailJobs(database, { limit: input.limit });
  return { ...processed, dispatched: dispatched.dispatched };
}

export async function dispatchScheduledCampaigns(database: typeof db, input: { baseUrl: string; maxRecipients: number }) {
  const due = await database.select().from(emailCampaigns).where(and(
    eq(emailCampaigns.status, "scheduled"),
    isNull(emailCampaigns.archivedAt),
    lte(emailCampaigns.scheduledAt, new Date()),
  )).limit(50);
  let dispatched = 0;
  for (const campaign of due) {
    try {
      await sendCampaign(database, campaign.id, { membershipId: campaign.createdByMembershipId ?? "", userId: "system", workspaceId: campaign.workspaceId }, input.baseUrl, input.maxRecipients);
      dispatched += 1;
      await recordCampaignEvent(database, campaign.workspaceId, "campaign.dispatched", campaign.id, { scheduledAt: campaign.scheduledAt });
    } catch (error) {
      const message = error instanceof Error ? error.message : "campaign_dispatch_failed";
      await database.update(emailCampaigns).set({ status: "failed", updatedAt: new Date() }).where(eq(emailCampaigns.id, campaign.id));
      await recordCampaignEvent(database, campaign.workspaceId, "campaign.dispatch_failed", campaign.id, { error: message });
    }
  }
  return { dispatched };
}

async function recordCampaignEvent(database: typeof db, workspaceId: string, eventType: string, campaignId: string, payload: Record<string, unknown>) {
  await database.insert(emailEvents).values({ campaignId, eventType, payload: { campaignId, ...payload }, workspaceId });
}

export interface MarketingOverviewRange { from: Date; to: Date }

export async function getMarketingOverview(database: typeof db, workspaceId: string, range: MarketingOverviewRange) {
  const campaigns = await listCampaigns(database, { workspaceId });
  type CampaignRow = (typeof campaigns)[number];
  const anchorOf = (campaign: CampaignRow) => campaign.startedAt ?? campaign.createdAt;
  const inRange = campaigns.filter((campaign) => {
    const anchor = anchorOf(campaign);
    return anchor >= range.from && anchor <= range.to;
  });
  const rangeIds = new Set(inRange.map((campaign) => campaign.id));
  const recipients = await database.select().from(emailCampaignRecipients).where(and(
    eq(emailCampaignRecipients.workspaceId, workspaceId),
    rangeIds.size > 0 ? inArray(emailCampaignRecipients.campaignId, Array.from(rangeIds)) : sql`false`,
  ));
  const rangeRecipients = recipients;

  const previousTo = new Date(range.from.getTime() - 1);
  const previousFrom = new Date(previousTo.getTime() - (range.to.getTime() - range.from.getTime()));
  const previousCampaigns = campaigns.filter((campaign) => {
    const anchor = anchorOf(campaign);
    return anchor >= previousFrom && anchor <= previousTo;
  });
  const previousIds = new Set(previousCampaigns.map((campaign) => campaign.id));
  const previousRecipients = previousIds.size > 0 ? await database.select().from(emailCampaignRecipients).where(and(
    eq(emailCampaignRecipients.workspaceId, workspaceId),
    inArray(emailCampaignRecipients.campaignId, Array.from(previousIds)),
  )) : [];

  const events = await database.select().from(emailEvents).where(and(eq(emailEvents.workspaceId, workspaceId), eq(emailEvents.eventType, "campaign.recipient.clicked")));
  const links = new Map<string, { clicks: number; recipients: Set<string> }>();
  for (const event of events) {
    const campaignId = typeof event.payload?.campaignId === "string" ? event.payload.campaignId : "";
    if (!rangeIds.has(campaignId)) continue;
    const url = typeof event.payload?.url === "string" ? event.payload.url : "unknown";
    const entry = links.get(url) ?? { clicks: 0, recipients: new Set<string>() };
    entry.clicks += 1;
    if (typeof event.payload?.campaignRecipientId === "string") entry.recipients.add(event.payload.campaignRecipientId);
    links.set(url, entry);
  }

  const statusCounts = { cancelled: 0, completed: 0, draft: 0, failed: 0, scheduled: 0, sending: 0 } as Record<string, number>;
  for (const campaign of campaigns) statusCounts[campaign.status] = (statusCounts[campaign.status] ?? 0) + 1;

  const summarize = (rows: Array<typeof emailCampaignRecipients.$inferSelect>) => {
    const sent = rows.filter((row) => Boolean(row.sentAt)).length;
    const delivered = rows.filter((row) => Boolean(row.deliveredAt)).length;
    const opened = rows.filter((row) => Boolean(row.openedAt)).length;
    const clicked = rows.filter((row) => Boolean(row.clickedAt)).length;
    return {
      bounced: rows.filter((row) => Boolean(row.bouncedAt) || row.status === "bounced").length,
      clicked,
      clickRate: rate(clicked, sent),
      complained: rows.filter((row) => Boolean(row.complainedAt) || row.status === "complained").length,
      delivered,
      deliveredRate: rate(delivered, sent),
      failed: rows.filter((row) => Boolean(row.failedAt) || row.status === "failed").length,
      opened,
      openRate: rate(opened, sent),
      pending: rows.filter((row) => row.status === "pending").length,
      sent,
      total: rows.length,
      unsubscribed: rows.filter((row) => row.status === "unsubscribed").length,
    };
  };

  return {
    kpis: summarize(rangeRecipients),
    links: Array.from(links.entries()).map(([url, entry]) => ({ clicks: entry.clicks, uniqueClicks: entry.recipients.size, url })).sort((a, b) => b.clicks - a.clicks).slice(0, 20),
    previous: summarize(previousRecipients),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    recentCampaigns: inRange.sort((a, b) => anchorOf(b).getTime() - anchorOf(a).getTime()).slice(0, 8),
    series: campaignSeries(rangeRecipients),
    statusCounts,
    totals: { campaigns: campaigns.length },
  };
}

export async function listSuppressions(database: typeof db, workspaceId: string, input: { search?: string; limit: number }) {
  const rows = await database.select().from(contactEmailPreferences).where(and(
    eq(contactEmailPreferences.workspaceId, workspaceId),
    eq(contactEmailPreferences.marketingOptOut, true),
  )).orderBy(desc(contactEmailPreferences.optedOutAt)).limit(500);
  const search = input.search?.trim().toLowerCase();
  const filtered = search ? rows.filter((row) => row.email.toLowerCase().includes(search)) : rows;
  const [totalRow] = await database.select({ value: count() }).from(contactEmailPreferences).where(and(
    eq(contactEmailPreferences.workspaceId, workspaceId),
    eq(contactEmailPreferences.marketingOptOut, true),
  ));
  return {
    rows: filtered.slice(0, input.limit).map((row) => ({ contactId: row.contactId, email: row.email, optedOutAt: row.optedOutAt, source: row.source })),
    total: Number(totalRow?.value ?? 0),
  };
}

export async function trackOpen(database: typeof db, recipientId: string) {
  const [recipient] = await database.select().from(emailCampaignRecipients).where(eq(emailCampaignRecipients.id, recipientId)).limit(1);
  if (!recipient) return;
  const now = new Date();
  await database.update(emailCampaignRecipients).set({ openedAt: recipient.openedAt ?? now, status: recipient.status === "clicked" ? "clicked" : "opened", updatedAt: now }).where(eq(emailCampaignRecipients.id, recipient.id));
  await recordEmailEvent(database, recipient.workspaceId, "campaign.recipient.opened", { campaignId: recipient.campaignId, campaignRecipientId: recipient.id });
}

export async function trackClick(database: typeof db, recipientId: string, url: string) {
  const [recipient] = await database.select().from(emailCampaignRecipients).where(eq(emailCampaignRecipients.id, recipientId)).limit(1);
  if (!recipient) throw notFound("campaign_recipient_not_found");
  const now = new Date();
  await database.update(emailCampaignRecipients).set({ clickedAt: recipient.clickedAt ?? now, openedAt: recipient.openedAt ?? now, status: "clicked", updatedAt: now }).where(eq(emailCampaignRecipients.id, recipient.id));
  await recordEmailEvent(database, recipient.workspaceId, "campaign.recipient.clicked", { campaignId: recipient.campaignId, campaignRecipientId: recipient.id, url });
}

export async function unsubscribeRecipient(database: typeof db, recipientId: string) {
  const [recipient] = await database.select().from(emailCampaignRecipients).where(eq(emailCampaignRecipients.id, recipientId)).limit(1);
  if (!recipient) throw notFound("campaign_recipient_not_found");
  const now = new Date();
  await database.insert(contactEmailPreferences).values({ contactId: recipient.contactId, email: recipient.email, marketingOptOut: true, optedOutAt: now, source: "unsubscribe", workspaceId: recipient.workspaceId });
  await database.update(emailCampaignRecipients).set({ status: "unsubscribed", updatedAt: now }).where(eq(emailCampaignRecipients.id, recipient.id));
  await recordEmailEvent(database, recipient.workspaceId, "campaign.recipient.unsubscribed", { campaignId: recipient.campaignId, campaignRecipientId: recipient.id });
}

export async function getAccount(database: typeof db, accountId: string, workspaceId: string) {
  const [account] = await database.select().from(emailAccounts).where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.workspaceId, workspaceId), isNull(emailAccounts.archivedAt))).limit(1);
  if (!account) throw notFound("email_account_not_found");
  return account;
}

export async function getTemplate(database: typeof db, templateId: string, workspaceId: string) {
  const [template] = await database.select().from(emailTemplates).where(and(eq(emailTemplates.id, templateId), eq(emailTemplates.workspaceId, workspaceId), isNull(emailTemplates.archivedAt))).limit(1);
  if (!template) throw notFound("email_template_not_found");
  return template;
}

async function requireCampaign(database: typeof db, campaignId: string, workspaceId: string) {
  const [campaign] = await database.select().from(emailCampaigns).where(and(eq(emailCampaigns.id, campaignId), eq(emailCampaigns.workspaceId, workspaceId), isNull(emailCampaigns.archivedAt))).limit(1);
  if (!campaign) throw notFound("email_campaign_not_found");
  return campaign;
}

async function findOrCreateThread(database: typeof db, input: { accountId: string; association: { contactId?: string; leadId?: string; organizationId?: string }; folder: string; messageAt?: Date; participants: EmailRecipient[]; subject: string; workspaceId: string }) {
  const normalized = normalizeSubject(input.subject);
  const conditions = [eq(emailThreads.workspaceId, input.workspaceId), eq(emailThreads.emailAccountId, input.accountId), eq(emailThreads.normalizedSubject, normalized)];
  if (input.association.contactId) conditions.push(eq(emailThreads.contactId, input.association.contactId));
  if (input.association.leadId) conditions.push(eq(emailThreads.leadId, input.association.leadId));
  const [existing] = await database.select().from(emailThreads).where(and(...conditions)).limit(1);
  if (existing) {
    const [updated] = await database.update(emailThreads).set({ folder: input.folder, lastMessageAt: input.messageAt ?? new Date(), participants: input.participants, updatedAt: new Date() }).where(eq(emailThreads.id, existing.id)).returning();
    return updated!;
  }
  const [thread] = await database.insert(emailThreads).values({ contactId: input.association.contactId, emailAccountId: input.accountId, folder: input.folder, lastMessageAt: input.messageAt ?? new Date(), leadId: input.association.leadId, normalizedSubject: normalized, organizationId: input.association.organizationId, participants: input.participants, subject: input.subject, workspaceId: input.workspaceId }).returning();
  return thread!;
}

async function findAssociation(database: typeof db, workspaceId: string, emails: string[]) {
  const cleanEmails = emails.map((email) => email.toLowerCase()).filter(Boolean);
  if (cleanEmails.length === 0) return {};
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), or(...cleanEmails.map((email) => eq(contacts.primaryEmail, email)))!)).limit(1);
  if (!contact) return {};
  const [lead] = await database.select().from(leads).where(and(eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt), eq(leads.primaryContactId, contact.id))).limit(1);
  return { contactId: contact.id, leadId: lead?.id, organizationId: contact.organizationId ?? undefined };
}

async function recordEmailEvent(database: typeof db, workspaceId: string, eventType: string, payload: Record<string, unknown>) {
  await database.insert(emailEvents).values({ eventType, payload, workspaceId });
}

async function materializeCampaignRecipients(database: typeof db, campaign: typeof emailCampaigns.$inferSelect, workspaceId: string) {
  const existing = await database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.workspaceId, workspaceId), eq(emailCampaignRecipients.campaignId, campaign.id))).limit(1);
  if (existing.length > 0) return database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.workspaceId, workspaceId), eq(emailCampaignRecipients.campaignId, campaign.id), eq(emailCampaignRecipients.status, "pending")));
  const segment = campaign.segmentConfig as CampaignSegment;
  const recipients = await collectCampaignRecipients(database, workspaceId, segment);
  const emails = Array.from(new Set(recipients.map((row) => row.email)));
  const optedOut = emails.length > 0 ? await database.select().from(contactEmailPreferences).where(and(eq(contactEmailPreferences.workspaceId, workspaceId), eq(contactEmailPreferences.marketingOptOut, true), inArray(contactEmailPreferences.email, emails))) : [];
  const optedOutEmails = new Set(optedOut.map((row) => row.email));
  const values = recipients.map((row) => ({ campaignId: campaign.id, contactId: row.contactId, email: row.email, leadId: row.leadId, name: row.name, status: optedOutEmails.has(row.email) ? "unsubscribed" : "pending", workspaceId }));
  if (values.length === 0) return [];
  return database.insert(emailCampaignRecipients).values(values).returning();
}

async function collectCampaignRecipients(database: typeof db, workspaceId: string, segment: CampaignSegment) {
  const recipients = new Map<string, { contactId?: string; email: string; leadId?: string; name?: string }>();
  for (const row of segment.manualRecipients ?? []) recipients.set(row.email.toLowerCase(), { email: row.email.toLowerCase(), name: row.name });
  for (const row of await findContactRecipients(database, workspaceId, segment)) recipients.set(row.email, row);
  for (const row of await findLeadRecipients(database, workspaceId, segment)) recipients.set(`${row.email}:${row.leadId ?? ""}`, row);
  return Array.from(recipients.values());
}

async function findContactRecipients(database: typeof db, workspaceId: string, segment: CampaignSegment) {
  const allContacts = segment.allContacts ? await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))) : [];
  const byId = segment.contactIds?.length ? await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), inArray(contacts.id, segment.contactIds))) : [];
  const byTag = segment.contactTags?.length ? await database.select({ contact: contacts }).from(contactTags).innerJoin(contacts, eq(contactTags.contactId, contacts.id)).where(and(eq(contactTags.workspaceId, workspaceId), inArray(contactTags.tag, segment.contactTags), isNull(contacts.archivedAt))) : [];
  const rows = [...allContacts, ...byId, ...byTag.map((row) => row.contact)];
  return rows.flatMap((contact) => contact.primaryEmail ? [{ contactId: contact.id, email: contact.primaryEmail.toLowerCase(), name: contact.fullName ?? contact.firstName ?? undefined }] : []);
}

async function findLeadRecipients(database: typeof db, workspaceId: string, segment: CampaignSegment) {
  const hasLeadScope = Boolean(segment.allLeads || segment.leadIds?.length || segment.leadTags?.length || segment.pipelineId || segment.stageId || segment.ownerMembershipId);
  if (!hasLeadScope) return [];
  const conditions = [eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt)];
  if (segment.leadIds?.length) conditions.push(inArray(leads.id, segment.leadIds));
  if (segment.pipelineId) conditions.push(eq(leads.pipelineId, segment.pipelineId));
  if (segment.stageId) conditions.push(eq(leads.stageId, segment.stageId));
  if (segment.ownerMembershipId) conditions.push(eq(leads.ownerMembershipId, segment.ownerMembershipId));
  const base = await database.select({ contact: contacts, lead: leads }).from(leads).innerJoin(contacts, eq(leads.primaryContactId, contacts.id)).where(and(...conditions));
  const tagged = segment.leadTags?.length ? await database.select({ contact: contacts, lead: leads }).from(leadTags).innerJoin(leads, eq(leadTags.leadId, leads.id)).innerJoin(contacts, eq(leads.primaryContactId, contacts.id)).where(and(eq(leadTags.workspaceId, workspaceId), inArray(leadTags.tag, segment.leadTags), isNull(leads.archivedAt))) : [];
  return [...base, ...tagged].flatMap((row) => row.contact.primaryEmail ? [{ contactId: row.contact.id, email: row.contact.primaryEmail.toLowerCase(), leadId: row.lead.id, name: row.contact.fullName ?? row.lead.title }] : []);
}

async function sendCampaignRecipientJob(database: typeof db, payload: Record<string, unknown>, workspaceId: string) {
  await requireExternalDelivery(database, workspaceId);
  const recipientId = stringPayload(payload, "campaignRecipientId");
  const baseUrl = stringPayload(payload, "baseUrl") ?? "http://localhost:4000";
  if (!recipientId) throw new Error("campaign_recipient_id_required");
  const [recipient] = await database.select().from(emailCampaignRecipients).where(and(eq(emailCampaignRecipients.id, recipientId), eq(emailCampaignRecipients.workspaceId, workspaceId))).limit(1);
  if (!recipient) throw new Error("campaign_recipient_not_found");
  if (recipient.status === "unsubscribed" || recipient.status === "cancelled") return;
  const [preference] = await database.select().from(contactEmailPreferences).where(and(eq(contactEmailPreferences.workspaceId, workspaceId), eq(contactEmailPreferences.email, recipient.email), eq(contactEmailPreferences.marketingOptOut, true))).limit(1);
  if (preference) {
    await database.update(emailCampaignRecipients).set({ status: "unsubscribed", updatedAt: new Date() }).where(eq(emailCampaignRecipients.id, recipient.id));
    return;
  }
  const campaign = await requireCampaign(database, recipient.campaignId, workspaceId);
  const account = await getAccount(database, campaign.emailAccountId!, workspaceId);
  const template = await getTemplate(database, campaign.templateId!, workspaceId);
  const config = smtpConfig(account);
  if (!config) throw new Error("email_account_missing_smtp_config");
  const { html, subject, text } = renderCampaignContent(campaign, template, recipient, workspaceId, baseUrl);
  const sentAt = new Date();
  const thread = await findOrCreateThread(database, { accountId: account.id, association: { contactId: recipient.contactId ?? undefined, leadId: recipient.leadId ?? undefined }, folder: "sent", messageAt: sentAt, participants: uniqueRecipients([{ email: account.email, name: account.displayName ?? undefined }, { email: recipient.email, name: recipient.name ?? undefined }]), subject, workspaceId });
  const [message] = await database.insert(emailMessages).values({ contactId: recipient.contactId, direction: "outbound", emailAccountId: account.id, folder: "sent", fromEmail: account.email, fromName: account.displayName, htmlBody: html, leadId: recipient.leadId, sentAt, status: "sending", subject, textBody: text, threadId: thread.id, toRecipients: [{ email: recipient.email, name: recipient.name ?? undefined }], workspaceId }).returning();
  try {
    const result = await sendSmtpEmail(config, { from: { email: account.email, name: account.displayName ?? undefined }, headers: { "X-Scalyns-Campaign-Recipient-Id": recipient.id }, html, replyTo: account.replyTo ?? undefined, subject, text, to: [{ email: recipient.email, name: recipient.name ?? undefined }] });
    await database.update(emailMessages).set({ providerMessageId: result.messageId, status: "sent", updatedAt: new Date() }).where(eq(emailMessages.id, message!.id));
    await database.update(emailCampaignRecipients).set({ providerMessageId: normalizeProviderMessageId(result.messageId), sentAt, status: "sent", updatedAt: new Date() }).where(eq(emailCampaignRecipients.id, recipient.id));
    await recordEmailEvent(database, workspaceId, "campaign.recipient.sent", { campaignId: campaign.id, campaignRecipientId: recipient.id, messageId: message!.id, providerMessageId: normalizeProviderMessageId(result.messageId) });
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "send_failed";
    await database.update(emailMessages).set({ error: messageText, failedAt: new Date(), status: "failed", updatedAt: new Date() }).where(eq(emailMessages.id, message!.id));
    await database.update(emailCampaignRecipients).set({ error: messageText, failedAt: new Date(), status: "failed", updatedAt: new Date() }).where(eq(emailCampaignRecipients.id, recipient.id));
    await recordEmailEvent(database, workspaceId, "campaign.recipient.failed", { campaignId: campaign.id, campaignRecipientId: recipient.id, error: messageText, messageId: message!.id });
    throw error;
  }
}

function rewriteLinks(html: string, baseUrl: string, recipientId: string) {
  return html.replace(/href="(https?:\/\/[^"]+)"/g, (_match, url: string) => `href="${baseUrl.replace(/\/$/, "")}/email/track/click/${encodeURIComponent(recipientId)}?url=${encodeURIComponent(url)}"`);
}

function renderCampaignContent(campaign: typeof emailCampaigns.$inferSelect, template: typeof emailTemplates.$inferSelect, recipient: { email: string; id?: string; leadId?: string | null; name?: string | null }, workspaceId: string, baseUrl: string) {
  const recipientId = recipient.id ?? "preview";
  const variables = { contact: { email: recipient.email, fullName: recipient.name, firstName: recipient.name?.split(" ")[0] }, lead: { id: recipient.leadId }, unsubscribeUrl: buildUnsubscribeUrl(baseUrl, recipientId), workspace: { id: workspaceId } };
  const subject = renderTemplate(campaign.subject || template.subject, variables);
  const text = renderTemplate(template.textBody ?? "", variables) || undefined;
  const rawHtml = renderTemplate(template.htmlBody ?? template.textBody ?? "", variables);
  const clickTrackedHtml = recipient.id ? rewriteLinks(rawHtml, baseUrl, recipient.id) : rawHtml;
  const html = recipient.id ? appendTrackingPixel(clickTrackedHtml, buildTrackingUrl(baseUrl, recipient.id)) : clickTrackedHtml;
  return { html, subject, text };
}

function sampleRecipient(input: CampaignPreviewInput) {
  return { email: input.email ?? "customer@example.com", name: input.name ?? "Jane Customer" };
}

function rate(numerator: number, denominator: number) {
  return denominator > 0 ? Number(((numerator / denominator) * 100).toFixed(2)) : 0;
}

function stringPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

async function findRecipientByProviderMessageId(database: typeof db, providerMessageId: string) {
  const [recipient] = await database.select().from(emailCampaignRecipients).where(eq(emailCampaignRecipients.providerMessageId, normalizeProviderMessageId(providerMessageId))).limit(1);
  return recipient ?? null;
}

export function postalMessage(payload: Record<string, unknown>) {
  const original = payload.original_message;
  if (original && typeof original === "object") return original as Record<string, unknown>;
  const message = payload.message;
  return message && typeof message === "object" ? message as Record<string, unknown> : null;
}

export function messageIdFromPostal(message: Record<string, unknown> | null) {
  const value = message?.message_id;
  return typeof value === "string" ? normalizeProviderMessageId(value) : undefined;
}

export function postalEventType(payload: Record<string, unknown>) {
  if (payload.bounce) return "campaign.recipient.bounced";
  if (typeof payload.url === "string") return "campaign.recipient.clicked";
  if (payload.ip_address && payload.user_agent) return "campaign.recipient.opened";
  const status = typeof payload.status === "string" ? payload.status.toLowerCase() : "";
  if (status.includes("sent")) return "campaign.recipient.delivered";
  if (status.includes("delay")) return "campaign.recipient.delayed";
  if (status.includes("fail")) return "campaign.recipient.failed";
  if (status.includes("held")) return "campaign.recipient.held";
  if (status.includes("complaint") || status.includes("spam")) return "campaign.recipient.complained";
  return "campaign.recipient.event";
}

export function postalTimestamp(payload: Record<string, unknown>) {
  const value = payload.timestamp;
  return typeof value === "number" ? new Date(value * 1000) : new Date();
}

function stringFromPayload(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function normalizeProviderMessageId(value?: string | null) {
  return (value ?? "").trim().replace(/^<|>$/g, "");
}

interface CampaignSegment { allContacts?: boolean; allLeads?: boolean; contactIds?: string[]; contactTags?: string[]; leadIds?: string[]; leadTags?: string[]; manualRecipients?: EmailRecipient[]; ownerMembershipId?: string; pipelineId?: string; stageId?: string }

export function smtpConfig(account: typeof emailAccounts.$inferSelect): SmtpConfig | null {
  if (!account.smtpHost || !account.smtpPort || !account.smtpUsername || !account.smtpPassword) return null;
  return { host: account.smtpHost, password: decryptSecret(account.smtpPassword, undefined)!, port: account.smtpPort, secure: account.smtpSecure, username: account.smtpUsername };
}

function imapConfig(account: typeof emailAccounts.$inferSelect): ImapConfig | null {
  if (!account.imapHost || !account.imapPort || !account.imapUsername || !account.imapPassword) return null;
  return { host: account.imapHost, password: decryptSecret(account.imapPassword, undefined)!, port: account.imapPort, secure: account.imapSecure, username: account.imapUsername };
}

function emailErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const responseText = (error as { responseText?: unknown }).responseText;
    if (typeof responseText === "string" && responseText.trim()) return responseText;
    const response = (error as { response?: unknown }).response;
    if (typeof response === "string" && response.trim()) return response;
  }
  return fallback;
}

function encryptEmailAccountSecrets<T extends Partial<CreateEmailAccountInput>>(input: T): T {
  return { ...input, imapPassword: encryptSecret(input.imapPassword, undefined), smtpPassword: encryptSecret(input.smtpPassword, undefined) };
}

function publicAccount(account: typeof emailAccounts.$inferSelect) {
  const safe: Partial<typeof account> = { ...account };
  if (isSharedAccount(account)) safe.type = "shared";
  delete safe.imapPassword;
  delete safe.smtpPassword;
  return safe;
}

function canManageWorkspaceAccounts(actor: { permissions?: readonly string[] }) {
  return actor.permissions?.includes("email.accounts.manage.workspace") ?? false;
}

function canManageOwnAccounts(actor: { permissions?: readonly string[] }) {
  return actor.permissions?.includes("email.accounts.manage.self") ?? false;
}

function isOwnedPersonalAccount(account: typeof emailAccounts.$inferSelect, actor: { membershipId: string }) {
  return account.type === "personal" && account.ownerMembershipId === actor.membershipId;
}

function isSharedAccount(account: typeof emailAccounts.$inferSelect) {
  return account.type === "shared" || (account.type === "personal" && !account.ownerMembershipId);
}

function canReadAccount(account: typeof emailAccounts.$inferSelect, actor: { membershipId: string; permissions?: readonly string[] }) {
  if (isOwnedPersonalAccount(account, actor)) return true;
  if (isSharedAccount(account)) return true;
  return canManageWorkspaceAccounts(actor);
}

async function visibleAccountIds(database: typeof db, actor: { membershipId: string; permissions?: readonly string[]; workspaceId: string }) {
  const accounts = await database.select().from(emailAccounts).where(and(eq(emailAccounts.workspaceId, actor.workspaceId), isNull(emailAccounts.archivedAt)));
  return accounts.filter((account) => canReadAccount(account, actor)).map((account) => account.id);
}

function ensureCanManageAccountInput(input: Pick<CreateEmailAccountInput, "type">, actor: Actor) {
  if (input.type === "personal") {
    if (canManageOwnAccounts(actor)) return;
    throw badRequest("email_account_self_manage_required");
  }
  if (!canManageWorkspaceAccounts(actor)) throw badRequest("email_account_workspace_manage_required");
}

function ensureCanManageAccount(account: typeof emailAccounts.$inferSelect, actor: Actor) {
  if (isOwnedPersonalAccount(account, actor) && canManageOwnAccounts(actor)) return;
  if (canManageWorkspaceAccounts(actor)) return;
  throw badRequest("email_account_access_denied");
}

function ensureCanSendFromAccount(account: typeof emailAccounts.$inferSelect, actor: Actor) {
  if (isOwnedPersonalAccount(account, actor)) return;
  if (isSharedAccount(account)) return;
  if (canManageWorkspaceAccounts(actor)) return;
  throw badRequest("email_account_access_denied");
}

function uniqueRecipients(recipients: EmailRecipient[]) {
  const seen = new Set<string>();
  return recipients.filter((recipient) => {
    const email = recipient.email.toLowerCase();
    if (seen.has(email)) return false;
    seen.add(email);
    return true;
  });
}
