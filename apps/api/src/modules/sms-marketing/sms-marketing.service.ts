import { and, count, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { communicationChannels, communicationMessages, contactPhones, contactSmsPreferences, contactTags, contacts, leadTags, leads, smsCampaignRecipients, smsCampaigns, smsDeliveryJobs, smsTemplates, type db } from "@scalyns/db";

import { ApiError, badRequest, notFound } from "../../shared/http/errors.js";
import { sendSms } from "../communications/communication.service.js";
import { QuoRequestError, safeQuoDiagnostics } from "../communications/quo-client.js";
import { isIntegrationOperationBlocked } from "../integrations/integration.policy.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { createAuditLog } from "../audit/audit.repository.js";
import type { CreateSmsCampaignInput, CreateSmsTemplateInput, SmsCampaignEstimateInput, SmsCampaignSegment, SmsCampaignTestInput } from "./sms-marketing.validators.js";

type Actor = { membershipId: string; userId: string; workspaceId: string; secretsEncryptionKey?: string };
type SmsRecipient = { contactId?: string; leadId?: string; name?: string; phone: string };

export async function listSmsTemplates(database: typeof db, actor: { workspaceId: string }) {
  return database.select().from(smsTemplates).where(and(eq(smsTemplates.workspaceId, actor.workspaceId), isNull(smsTemplates.archivedAt))).orderBy(desc(smsTemplates.createdAt));
}

export async function createSmsTemplate(database: typeof db, input: CreateSmsTemplateInput, actor: { workspaceId: string }) {
  const [template] = await database.insert(smsTemplates).values({ body: input.body, name: input.name, status: input.status, variables: input.variables, workspaceId: actor.workspaceId }).returning();
  return template;
}

export async function updateSmsTemplate(database: typeof db, templateId: string, input: Partial<CreateSmsTemplateInput>, actor: { workspaceId: string }) {
  await requireTemplate(database, templateId, actor.workspaceId);
  const [template] = await database.update(smsTemplates).set({ ...input, updatedAt: new Date() }).where(and(eq(smsTemplates.id, templateId), eq(smsTemplates.workspaceId, actor.workspaceId))).returning();
  return template;
}

export async function archiveSmsTemplate(database: typeof db, templateId: string, actor: { workspaceId: string }) {
  await requireTemplate(database, templateId, actor.workspaceId);
  await database.update(smsTemplates).set({ archivedAt: new Date(), status: "archived", updatedAt: new Date() }).where(and(eq(smsTemplates.id, templateId), eq(smsTemplates.workspaceId, actor.workspaceId)));
}

export async function listSmsCampaigns(database: typeof db, actor: { workspaceId: string }) {
  const campaigns = await database.select().from(smsCampaigns).where(and(eq(smsCampaigns.workspaceId, actor.workspaceId), isNull(smsCampaigns.archivedAt))).orderBy(desc(smsCampaigns.createdAt));
  const stats = await smsCampaignStats(database, actor.workspaceId);
  return campaigns.map((campaign) => ({ ...campaign, stats: stats.get(campaign.id) ?? { clicked: 0, delivered: 0, failed: 0, optedOut: 0, pending: 0, replied: 0, sent: 0, total: 0 } }));
}

export interface SmsCampaignStats { clicked: number; delivered: number; failed: number; optedOut: number; pending: number; replied: number; sent: number; total: number }

async function smsCampaignStats(database: typeof db, workspaceId: string) {
  const rows = await database.select({
    campaignId: smsCampaignRecipients.campaignId,
    clicked: sql<number>`count(*) filter (where ${smsCampaignRecipients.clickedAt} is not null)`,
    delivered: sql<number>`count(*) filter (where ${smsCampaignRecipients.deliveredAt} is not null)`,
    failed: sql<number>`count(*) filter (where ${smsCampaignRecipients.failedAt} is not null or ${smsCampaignRecipients.status} = 'failed')`,
    optedOut: sql<number>`count(*) filter (where ${smsCampaignRecipients.status} = 'opted_out')`,
    pending: sql<number>`count(*) filter (where ${smsCampaignRecipients.status} = 'pending')`,
    replied: sql<number>`count(*) filter (where ${smsCampaignRecipients.repliedAt} is not null)`,
    sent: sql<number>`count(*) filter (where ${smsCampaignRecipients.sentAt} is not null)`,
    total: count(),
  }).from(smsCampaignRecipients).where(eq(smsCampaignRecipients.workspaceId, workspaceId)).groupBy(smsCampaignRecipients.campaignId);
  return new Map(rows.map((row) => [row.campaignId, {
    clicked: Number(row.clicked),
    delivered: Number(row.delivered),
    failed: Number(row.failed),
    optedOut: Number(row.optedOut),
    pending: Number(row.pending),
    replied: Number(row.replied),
    sent: Number(row.sent),
    total: Number(row.total),
  } satisfies SmsCampaignStats]));
}

export async function createSmsCampaign(database: typeof db, input: CreateSmsCampaignInput, actor: Actor) {
  await requireSmsChannel(database, input.channelId, actor.workspaceId);
  if (input.templateId) await requireTemplate(database, input.templateId, actor.workspaceId);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
  if (input.status === "scheduled" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) throw badRequest("sms_campaign_schedule_invalid");
  const [campaign] = await database.insert(smsCampaigns).values({ body: input.body, channelId: input.channelId, createdByMembershipId: actor.membershipId, name: input.name, scheduledAt, segmentConfig: input.segmentConfig, status: input.status, templateId: input.templateId, workspaceId: actor.workspaceId }).returning();
  return campaign;
}

export async function updateSmsCampaign(database: typeof db, campaignId: string, input: Partial<CreateSmsCampaignInput>, actor: Actor) {
  const existing = await requireCampaign(database, campaignId, actor.workspaceId);
  if (existing.status === "completed" || existing.status === "sending") throw badRequest("sms_campaign_not_editable");
  if (input.channelId) await requireSmsChannel(database, input.channelId, actor.workspaceId);
  if (input.templateId) await requireTemplate(database, input.templateId, actor.workspaceId);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
  if (input.status === "scheduled" && (!scheduledAt || scheduledAt.getTime() <= Date.now())) throw badRequest("sms_campaign_schedule_invalid");
  const [campaign] = await database.update(smsCampaigns).set({ body: input.body, channelId: input.channelId, name: input.name, scheduledAt, segmentConfig: input.segmentConfig, status: input.status, templateId: input.templateId, updatedAt: new Date() }).where(and(eq(smsCampaigns.id, campaignId), eq(smsCampaigns.workspaceId, actor.workspaceId))).returning();
  return campaign;
}

export async function archiveSmsCampaign(database: typeof db, campaignId: string, actor: Actor) {
  await requireCampaign(database, campaignId, actor.workspaceId);
  await database.update(smsCampaigns).set({ archivedAt: new Date(), status: "archived", updatedAt: new Date() }).where(and(eq(smsCampaigns.id, campaignId), eq(smsCampaigns.workspaceId, actor.workspaceId)));
}

export async function estimateSmsCampaignRecipients(database: typeof db, input: SmsCampaignEstimateInput, actor: { workspaceId: string }) {
  const recipients = await collectSmsRecipients(database, actor.workspaceId, input.segmentConfig as SmsCampaignSegment);
  const country = input.segmentConfig.country;
  const phones = Array.from(new Set(recipients.map((recipient) => normalizePhone(recipient.phone)).filter(Boolean)));
  const optedOut = phones.length ? await database.select().from(contactSmsPreferences).where(and(eq(contactSmsPreferences.workspaceId, actor.workspaceId), eq(contactSmsPreferences.marketingOptOut, true), inArray(contactSmsPreferences.phone, phones))) : [];
  const optedOutPhones = new Set(optedOut.map((row) => normalizePhone(row.phone, country)));
  const deliverable = recipients.filter((recipient) => !optedOutPhones.has(normalizePhone(recipient.phone)));
  return { deliverable: deliverable.length, optedOut: recipients.length - deliverable.length, preview: deliverable.slice(0, 25), total: recipients.length };
}

export async function getSmsCampaign(database: typeof db, campaignId: string, actor: { workspaceId: string }) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  const recipients = await database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.workspaceId, actor.workspaceId), eq(smsCampaignRecipients.campaignId, campaignId))).orderBy(desc(smsCampaignRecipients.createdAt));
  return { campaign, recipients };
}

export async function getSmsCampaignAnalytics(database: typeof db, campaignId: string, actor: { workspaceId: string }) {
  await syncSmsCampaignReplies(database, campaignId, actor.workspaceId);
  const recipients = await database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.workspaceId, actor.workspaceId), eq(smsCampaignRecipients.campaignId, campaignId)));
  const total = recipients.length;
  const sent = recipients.filter((recipient) => Boolean(recipient.sentAt)).length;
  const delivered = recipients.filter((recipient) => Boolean(recipient.deliveredAt)).length;
  const clicked = recipients.filter((recipient) => Boolean(recipient.clickedAt)).length;
  const clicks = recipients.reduce((sum, recipient) => sum + recipient.clickCount, 0);
  const replied = recipients.filter((recipient) => Boolean(recipient.repliedAt)).length;
  const replies = recipients.reduce((sum, recipient) => sum + recipient.replyCount, 0);
  const failed = recipients.filter((recipient) => recipient.status === "failed" || Boolean(recipient.failedAt)).length;
  const optedOut = recipients.filter((recipient) => recipient.status === "opted_out").length;
  const pending = recipients.filter((recipient) => recipient.status === "pending").length;
  return { kpis: { clicked, clickRate: rate(clicked, sent), clicks, delivered, deliveryRate: rate(delivered, sent), failed, failureRate: rate(failed, total), optedOut, pending, replied, replies, replyRate: rate(replied, sent), sent, total }, series: smsCampaignSeries(recipients) };
}

function smsCampaignSeries(recipients: Array<typeof smsCampaignRecipients.$inferSelect>) {
  const days = new Map<string, { clicked: number; date: string; delivered: number; failed: number; replied: number; sent: number }>();
  const bucket = (date: Date) => {
    const key = date.toISOString().slice(0, 10);
    const entry = days.get(key) ?? { clicked: 0, date: key, delivered: 0, failed: 0, replied: 0, sent: 0 };
    days.set(key, entry);
    return entry;
  };
  for (const recipient of recipients) {
    if (recipient.sentAt) bucket(recipient.sentAt).sent += 1;
    if (recipient.deliveredAt) bucket(recipient.deliveredAt).delivered += 1;
    if (recipient.clickedAt) bucket(recipient.clickedAt).clicked += 1;
    if (recipient.repliedAt) bucket(recipient.repliedAt).replied += 1;
    if (recipient.failedAt) bucket(recipient.failedAt).failed += 1;
  }
  return Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export async function trackSmsClick(database: typeof db, recipientId: string) {
  const [recipient] = await database.select().from(smsCampaignRecipients).where(eq(smsCampaignRecipients.id, recipientId)).limit(1);
  if (!recipient) throw notFound("sms_campaign_recipient_not_found");
  const now = new Date();
  await database.update(smsCampaignRecipients).set({ clickedAt: recipient.clickedAt ?? now, clickCount: recipient.clickCount + 1, updatedAt: now }).where(eq(smsCampaignRecipients.id, recipient.id));
}

export async function sendSmsCampaignTest(database: typeof db, campaignId: string, input: SmsCampaignTestInput, actor: Actor) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  const country = (campaign.segmentConfig as SmsCampaignSegment).country;
  const phone = normalizePhone(input.phone, country);
  if (!phone) throw badRequest("sms_phone_invalid");
  const body = renderSms(campaign.body, { name: input.name, phone }, actor.workspaceId);
  const message = await sendSms(database, { channelId: campaign.channelId!, content: `[TEST] ${body}`, to: [phone] }, actor);
  return { messageId: message.id, ok: true };
}

export async function sendSmsCampaign(database: typeof db, campaignId: string, actor: Actor, baseUrl: string) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  if (campaign.status === "cancelled") throw badRequest("sms_campaign_cancelled");
  if (campaign.status === "completed") throw badRequest("sms_campaign_already_sent");
  if (campaign.status === "sending") throw badRequest("sms_campaign_already_sending");
  const channel = await requireSmsChannel(database, campaign.channelId!, actor.workspaceId);
  if (!channel.connectorConfigId) throw badRequest("sms_channel_without_connection");
  if (channel.status !== "connected") throw badRequest("sms_channel_unavailable");
  await assertIntegrationUse(database, actor.workspaceId, channel.connectorConfigId, "sms.send");
  const sender = channel.externalId ?? channel.address;
  if (!sender || (!/^PN[\w-]+$/.test(sender) && !/^\+[1-9]\d{1,14}$/.test(sender))) throw badRequest("sms_sender_invalid");
  const recipients = await materializeSmsCampaignRecipients(database, campaign, actor.workspaceId);
  const invalid = recipients.filter((recipient) => recipient.status === "pending").flatMap((recipient) => {
    const content = rewriteSmsLinks(renderSms(campaign.body, recipient, actor.workspaceId), baseUrl, recipient.id);
    return content.trim().length >= 1 && content.length <= 1600 ? [] : [{ id: recipient.id, length: content.length }];
  });
  if (invalid.length) throw new ApiError(400, "bad_request", "sms_campaign_content_too_long", { recipients: invalid.length, maxLength: Math.max(...invalid.map((row) => row.length)) });
  await database.update(smsCampaigns).set({ startedAt: new Date(), status: "sending", updatedAt: new Date() }).where(eq(smsCampaigns.id, campaign.id));
  if (recipients.length) await database.insert(smsDeliveryJobs).values(recipients.filter((recipient) => recipient.status === "pending").map((recipient) => ({ payload: { baseUrl, campaignRecipientId: recipient.id }, type: "send_campaign_recipient", workspaceId: actor.workspaceId }))).onConflictDoNothing();
  const processed = await processSmsJobs(database, { limit: 25, secretsEncryptionKey: actor.secretsEncryptionKey, workspaceId: actor.workspaceId });
  return { campaignId, processed, queued: recipients.filter((recipient) => recipient.status === "pending").length };
}

/** Retry only recipients whose provider failure is final; successful sends are never repeated. */
export async function retrySmsCampaignFailures(database: typeof db, campaignId: string, input: { recipientIds?: string[] }, actor: Actor, baseUrl: string) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  if (campaign.status === "cancelled") throw badRequest("sms_campaign_cancelled");
  const conditions = [eq(smsCampaignRecipients.workspaceId, actor.workspaceId), eq(smsCampaignRecipients.campaignId, campaignId), eq(smsCampaignRecipients.status, "failed"), ...(input.recipientIds?.length ? [inArray(smsCampaignRecipients.id, input.recipientIds)] : [])];
  const failed = await database.select().from(smsCampaignRecipients).where(and(...conditions));
  if (!failed.length) return { queued: 0, processed: { completed: 0, deferred: 0, failed: 0, finalized: 0, picked: 0 } };
  await database.transaction(async (tx) => {
    await tx.update(smsCampaignRecipients).set({ error: null, errorDetails: null, failedAt: null, status: "pending", updatedAt: new Date() }).where(and(...conditions));
    await tx.update(smsCampaigns).set({ completedAt: null, startedAt: campaign.startedAt ?? new Date(), status: "sending", updatedAt: new Date() }).where(eq(smsCampaigns.id, campaign.id));
    await tx.insert(smsDeliveryJobs).values(failed.map((recipient) => ({ payload: { baseUrl, campaignRecipientId: recipient.id }, type: "send_campaign_recipient", workspaceId: actor.workspaceId })));
    await createAuditLog(tx as unknown as typeof db, { action: "sms.campaign.retry_failed", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { campaignId, recipients: failed.length }, resourceId: campaignId, resourceType: "sms_campaign", workspaceId: actor.workspaceId });
  });
  const processed = await processSmsJobs(database, { limit: Math.max(25, failed.length), secretsEncryptionKey: actor.secretsEncryptionKey, workspaceId: actor.workspaceId });
  return { queued: failed.length, processed };
}

export async function cancelSmsCampaign(database: typeof db, campaignId: string, actor: Actor) {
  const campaign = await requireCampaign(database, campaignId, actor.workspaceId);
  if (campaign.status === "completed") throw badRequest("sms_campaign_not_cancellable");
  const cancelled = await database.update(smsCampaignRecipients).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(smsCampaignRecipients.workspaceId, actor.workspaceId), eq(smsCampaignRecipients.campaignId, campaignId), eq(smsCampaignRecipients.status, "pending"))).returning({ id: smsCampaignRecipients.id });
  await database.update(smsDeliveryJobs).set({ status: "cancelled", updatedAt: new Date() }).where(and(
    eq(smsDeliveryJobs.workspaceId, actor.workspaceId),
    eq(smsDeliveryJobs.type, "send_campaign_recipient"),
    inArray(smsDeliveryJobs.status, ["pending", "running"]),
    sql`${smsDeliveryJobs.payload}->>'campaignRecipientId' in (select id::text from sms_campaign_recipients where campaign_id = ${campaignId})`,
  ));
  await database.update(smsCampaigns).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(smsCampaigns.id, campaignId), eq(smsCampaigns.workspaceId, actor.workspaceId)));
  return { campaignId, cancelled: cancelled.length };
}

export async function processSmsJobs(database: typeof db, input: { limit: number; secretsEncryptionKey?: string; workspaceId?: string }) {
  const jobs = await database.select().from(smsDeliveryJobs).where(and(
    input.workspaceId ? eq(smsDeliveryJobs.workspaceId, input.workspaceId) : undefined,
    eq(smsDeliveryJobs.status, "pending"),
    lte(smsDeliveryJobs.runAfter, new Date()),
  )).orderBy(smsDeliveryJobs.runAfter).limit(input.limit);
  let completed = 0;
  let failed = 0;
  let deferred = 0;
  for (const job of jobs) {
    await database.update(smsDeliveryJobs).set({ attempts: job.attempts + 1, status: "running", updatedAt: new Date() }).where(eq(smsDeliveryJobs.id, job.id));
    try {
      if (job.type === "send_campaign_recipient") await sendSmsCampaignRecipientJob(database, job.payload, { finalAttempt: job.attempts + 1 >= job.maxAttempts, secretsEncryptionKey: input.secretsEncryptionKey, workspaceId: job.workspaceId });
      await database.update(smsDeliveryJobs).set({ status: "completed", updatedAt: new Date() }).where(eq(smsDeliveryJobs.id, job.id));
      completed += 1;
    } catch (error) {
      const lastError = error instanceof Error ? error.message : "job_failed";
      const details = smsErrorDetails(error);
      if (isIntegrationOperationBlocked(error) || smsAuthenticationFailure(error)) {
        // Administrative pause/revocation or Quo authentication is not a delivery attempt. Preserve pending recipients.
        await database.update(smsDeliveryJobs).set({ attempts: job.attempts, lastError, lastErrorDetails: details, runAfter: new Date(Date.now() + 5 * 60_000), status: "pending", updatedAt: new Date() }).where(and(eq(smsDeliveryJobs.id, job.id), eq(smsDeliveryJobs.status, "running")));
        deferred += 1;
        continue;
      }
      const permanent = smsPermanentFailure(error);
      const status = permanent || job.attempts + 1 >= job.maxAttempts ? "failed" : "pending";
      await database.update(smsDeliveryJobs).set({ lastError, lastErrorDetails: details, runAfter: new Date(Date.now() + 5 * 60 * 1000), status, updatedAt: new Date() }).where(eq(smsDeliveryJobs.id, job.id));
      failed += 1;
    }
  }
  const finalized = await finalizeSmsCampaigns(database, input.workspaceId);
  return { completed, deferred, failed, finalized, picked: jobs.length };
}

async function finalizeSmsCampaigns(database: typeof db, workspaceId?: string) {
  const sending = await database.select().from(smsCampaigns).where(and(
    workspaceId ? eq(smsCampaigns.workspaceId, workspaceId) : undefined,
    eq(smsCampaigns.status, "sending"),
    isNull(smsCampaigns.archivedAt),
  )).limit(200);
  let finalized = 0;
  for (const campaign of sending) {
    const [pending] = await database.select({ value: count() }).from(smsCampaignRecipients).where(and(
      eq(smsCampaignRecipients.workspaceId, campaign.workspaceId),
      eq(smsCampaignRecipients.campaignId, campaign.id),
      eq(smsCampaignRecipients.status, "pending"),
    ));
    if (Number(pending?.value ?? 0) === 0) {
      await database.update(smsCampaigns).set({ completedAt: new Date(), status: "completed", updatedAt: new Date() }).where(eq(smsCampaigns.id, campaign.id));
      finalized += 1;
    }
  }
  return finalized;
}

/** Dispatches scheduled SMS campaigns whose time has come and drains the delivery queue. */
export async function runSmsQueue(database: typeof db, input: { baseUrl: string; limit: number; secretsEncryptionKey?: string }) {
  const dispatched = await dispatchScheduledSmsCampaigns(database, input);
  const processed = await processSmsJobs(database, { limit: input.limit, secretsEncryptionKey: input.secretsEncryptionKey });
  return { ...processed, dispatched: dispatched.dispatched };
}

export async function dispatchScheduledSmsCampaigns(database: typeof db, input: { baseUrl: string; secretsEncryptionKey?: string }) {
  const due = await database.select().from(smsCampaigns).where(and(
    eq(smsCampaigns.status, "scheduled"),
    isNull(smsCampaigns.archivedAt),
    lte(smsCampaigns.scheduledAt, new Date()),
  )).limit(50);
  let dispatched = 0;
  for (const campaign of due) {
    try {
      await sendSmsCampaign(database, campaign.id, { membershipId: campaign.createdByMembershipId ?? "", secretsEncryptionKey: input.secretsEncryptionKey, userId: "system", workspaceId: campaign.workspaceId }, input.baseUrl);
      dispatched += 1;
    } catch {
      await database.update(smsCampaigns).set({ status: "failed", updatedAt: new Date() }).where(eq(smsCampaigns.id, campaign.id));
    }
  }
  return { dispatched };
}

export async function getSmsMarketingOverview(database: typeof db, workspaceId: string, range: { from: Date; to: Date }) {
  const campaigns = await listSmsCampaigns(database, { workspaceId });
  type CampaignRow = (typeof campaigns)[number];
  const anchorOf = (campaign: CampaignRow) => campaign.startedAt ?? campaign.createdAt;
  const inRange = campaigns.filter((campaign) => {
    const anchor = anchorOf(campaign);
    return anchor >= range.from && anchor <= range.to;
  });
  const rangeIds = inRange.map((campaign) => campaign.id);
  const recipients = rangeIds.length ? await database.select().from(smsCampaignRecipients).where(and(
    eq(smsCampaignRecipients.workspaceId, workspaceId),
    inArray(smsCampaignRecipients.campaignId, rangeIds),
  )) : [];

  const previousTo = new Date(range.from.getTime() - 1);
  const previousFrom = new Date(previousTo.getTime() - (range.to.getTime() - range.from.getTime()));
  const previousCampaigns = campaigns.filter((campaign) => {
    const anchor = anchorOf(campaign);
    return anchor >= previousFrom && anchor <= previousTo;
  });
  const previousIds = previousCampaigns.map((campaign) => campaign.id);
  const previousRecipients = previousIds.length ? await database.select().from(smsCampaignRecipients).where(and(
    eq(smsCampaignRecipients.workspaceId, workspaceId),
    inArray(smsCampaignRecipients.campaignId, previousIds),
  )) : [];

  const statusCounts: Record<string, number> = { cancelled: 0, completed: 0, draft: 0, failed: 0, scheduled: 0, sending: 0 };
  for (const campaign of campaigns) statusCounts[campaign.status] = (statusCounts[campaign.status] ?? 0) + 1;

  const summarize = (rows: Array<typeof smsCampaignRecipients.$inferSelect>) => {
    const sent = rows.filter((row) => Boolean(row.sentAt)).length;
    const delivered = rows.filter((row) => Boolean(row.deliveredAt)).length;
    const clicked = rows.filter((row) => Boolean(row.clickedAt)).length;
    const replied = rows.filter((row) => Boolean(row.repliedAt)).length;
    return {
      clicked,
      clickRate: rate(clicked, sent),
      delivered,
      deliveryRate: rate(delivered, sent),
      failed: rows.filter((row) => Boolean(row.failedAt) || row.status === "failed").length,
      optedOut: rows.filter((row) => row.status === "opted_out").length,
      pending: rows.filter((row) => row.status === "pending").length,
      replied,
      replyRate: rate(replied, sent),
      sent,
      total: rows.length,
    };
  };

  return {
    kpis: summarize(recipients),
    previous: summarize(previousRecipients),
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    recentCampaigns: inRange.sort((a, b) => anchorOf(b).getTime() - anchorOf(a).getTime()).slice(0, 8),
    series: smsCampaignSeries(recipients),
    statusCounts,
    totals: { campaigns: campaigns.length },
  };
}

export async function listSmsSuppressions(database: typeof db, workspaceId: string, input: { search?: string; limit: number }) {
  const rows = await database.select().from(contactSmsPreferences).where(and(
    eq(contactSmsPreferences.workspaceId, workspaceId),
    eq(contactSmsPreferences.marketingOptOut, true),
  )).orderBy(desc(contactSmsPreferences.optedOutAt)).limit(500);
  const search = input.search?.trim().toLowerCase();
  const filtered = search ? rows.filter((row) => row.phone.toLowerCase().includes(search)) : rows;
  const [totalRow] = await database.select({ value: count() }).from(contactSmsPreferences).where(and(
    eq(contactSmsPreferences.workspaceId, workspaceId),
    eq(contactSmsPreferences.marketingOptOut, true),
  ));
  return {
    rows: filtered.slice(0, input.limit).map((row) => ({ contactId: row.contactId, optedOutAt: row.optedOutAt, phone: row.phone, source: row.source })),
    total: Number(totalRow?.value ?? 0),
  };
}

async function materializeSmsCampaignRecipients(database: typeof db, campaign: typeof smsCampaigns.$inferSelect, workspaceId: string) {
  const existing = await database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.workspaceId, workspaceId), eq(smsCampaignRecipients.campaignId, campaign.id))).limit(1);
  if (existing.length > 0) return database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.workspaceId, workspaceId), eq(smsCampaignRecipients.campaignId, campaign.id), eq(smsCampaignRecipients.status, "pending")));
  const recipients = await collectSmsRecipients(database, workspaceId, campaign.segmentConfig as SmsCampaignSegment);
  const country = (campaign.segmentConfig as SmsCampaignSegment).country;
  const phones = Array.from(new Set(recipients.map((recipient) => normalizePhone(recipient.phone)).filter(Boolean)));
  const optedOut = phones.length ? await database.select().from(contactSmsPreferences).where(and(eq(contactSmsPreferences.workspaceId, workspaceId), eq(contactSmsPreferences.marketingOptOut, true), inArray(contactSmsPreferences.phone, phones))) : [];
  const optedOutPhones = new Set(optedOut.map((row) => normalizePhone(row.phone, country)));
  const values = recipients.map((recipient) => {
    const body = renderSms(campaign.body, recipient, workspaceId);
    const phone = normalizePhone(recipient.phone);
    return { campaignId: campaign.id, characterCount: body.length, contactId: recipient.contactId, leadId: recipient.leadId, name: recipient.name, phone, segmentCount: smsSegmentCount(body), status: optedOutPhones.has(phone) ? "opted_out" : "pending", workspaceId };
  }).filter((row) => row.phone);
  if (!values.length) return [];
  return database.insert(smsCampaignRecipients).values(values).returning();
}

async function sendSmsCampaignRecipientJob(database: typeof db, payload: Record<string, unknown>, actor: { finalAttempt: boolean; secretsEncryptionKey?: string; workspaceId: string }) {
  const recipientId = typeof payload.campaignRecipientId === "string" ? payload.campaignRecipientId : undefined;
  if (!recipientId) throw new Error("campaign_recipient_id_required");
  const [recipient] = await database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.id, recipientId), eq(smsCampaignRecipients.workspaceId, actor.workspaceId))).limit(1);
  if (!recipient) throw new Error("sms_campaign_recipient_not_found");
  if (recipient.status === "opted_out") return;
  const [preference] = await database.select().from(contactSmsPreferences).where(and(eq(contactSmsPreferences.workspaceId, actor.workspaceId), eq(contactSmsPreferences.phone, recipient.phone), eq(contactSmsPreferences.marketingOptOut, true))).limit(1);
  if (preference) {
    await database.update(smsCampaignRecipients).set({ status: "opted_out", updatedAt: new Date() }).where(eq(smsCampaignRecipients.id, recipient.id));
    return;
  }
  const campaign = await requireCampaign(database, recipient.campaignId, actor.workspaceId);
  const baseUrl = typeof payload.baseUrl === "string" ? payload.baseUrl : "http://localhost:4000/api";
  const body = rewriteSmsLinks(renderSms(campaign.body, recipient, actor.workspaceId), baseUrl, recipient.id);
  try {
    const message = await sendSms(database, { channelId: campaign.channelId!, content: body, to: [recipient.phone] }, { membershipId: campaign.createdByMembershipId ?? "", secretsEncryptionKey: actor.secretsEncryptionKey, userId: "system", workspaceId: actor.workspaceId });
    await database.update(smsCampaignRecipients).set({ error: null, errorDetails: null, failedAt: null, messageId: message.id, providerMessageId: message.externalId, sentAt: new Date(), status: "sent", updatedAt: new Date() }).where(eq(smsCampaignRecipients.id, recipient.id));
  } catch (error) {
    if (isIntegrationOperationBlocked(error) || smsAuthenticationFailure(error)) {
      await database.update(smsCampaignRecipients).set({ error: error instanceof Error ? error.message : "send_failed", errorDetails: smsErrorDetails(error), failedAt: null, status: "pending", updatedAt: new Date() }).where(eq(smsCampaignRecipients.id, recipient.id));
      throw error;
    }
    const message = error instanceof Error ? error.message : "send_failed";
    const final = actor.finalAttempt || smsPermanentFailure(error);
    await database.update(smsCampaignRecipients).set({ error: message, errorDetails: smsErrorDetails(error), failedAt: final ? new Date() : null, status: final ? "failed" : "pending", updatedAt: new Date() }).where(eq(smsCampaignRecipients.id, recipient.id));
    throw error;
  }
}

async function syncSmsCampaignReplies(database: typeof db, campaignId: string, workspaceId: string) {
  const campaign = await requireCampaign(database, campaignId, workspaceId);
  const recipients = await database.select().from(smsCampaignRecipients).where(and(eq(smsCampaignRecipients.workspaceId, workspaceId), eq(smsCampaignRecipients.campaignId, campaignId)));
  if (!recipients.length) return;
  const since = campaign.startedAt ?? recipients.map((recipient) => recipient.sentAt).filter((date): date is Date => Boolean(date)).sort((a, b) => a.getTime() - b.getTime())[0] ?? campaign.createdAt;
  const inboundMessages = await database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, workspaceId), eq(communicationMessages.direction, "inbound"), gt(communicationMessages.createdAt, since)));
  for (const recipient of recipients) {
    const phone = normalizePhone(recipient.phone);
    const matches = inboundMessages.filter((message) => {
      const addresses = [message.fromAddress, ...message.toAddresses].map((address) => normalizePhone(address)).filter(Boolean);
      return addresses.includes(phone);
    });
    if (!matches.length) continue;
    const firstReply = matches.map((message) => message.receivedAt ?? message.createdAt).sort((a, b) => a.getTime() - b.getTime())[0]!;
    const optedOut = matches.some((message) => isSmsOptOutKeyword(message.body));
    await database.update(smsCampaignRecipients).set({
      repliedAt: recipient.repliedAt ?? firstReply,
      replyCount: matches.length,
      status: optedOut ? "opted_out" : recipient.status,
      updatedAt: new Date(),
    }).where(eq(smsCampaignRecipients.id, recipient.id));
    if (optedOut) {
      const [existing] = await database.select().from(contactSmsPreferences).where(and(
        eq(contactSmsPreferences.workspaceId, workspaceId),
        eq(contactSmsPreferences.phone, phone),
        eq(contactSmsPreferences.marketingOptOut, true),
      )).limit(1);
      if (!existing) {
        await database.insert(contactSmsPreferences).values({ contactId: recipient.contactId, marketingOptOut: true, optedOutAt: recipient.repliedAt ?? firstReply, phone, source: "sms_reply", workspaceId });
      }
    }
  }
}

const SMS_OPT_OUT_KEYWORDS = new Set(["stop", "sair", "parar", "cancelar", "unsubscribe", "pare", "remove"]);

function isSmsOptOutKeyword(body: string | null | undefined) {
  const normalized = (body ?? "").trim().toLowerCase().replace(/[.!]+$/, "");
  return SMS_OPT_OUT_KEYWORDS.has(normalized);
}

async function collectSmsRecipients(database: typeof db, workspaceId: string, segment: SmsCampaignSegment) {
  const recipients = new Map<string, SmsRecipient>();
  for (const row of segment.manualRecipients ?? []) addRecipient(recipients, { name: row.name, phone: row.phone }, segment.country);
  for (const row of await findContactSmsRecipients(database, workspaceId, segment)) addRecipient(recipients, row, segment.country);
  for (const row of await findLeadSmsRecipients(database, workspaceId, segment)) addRecipient(recipients, row, segment.country);
  return Array.from(recipients.values());
}

async function findContactSmsRecipients(database: typeof db, workspaceId: string, segment: SmsCampaignSegment) {
  const allContacts = segment.allContacts ? await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt))) : [];
  const byId = segment.contactIds?.length ? await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), inArray(contacts.id, segment.contactIds))) : [];
  const byTag = segment.contactTags?.length ? await database.select({ contact: contacts }).from(contactTags).innerJoin(contacts, eq(contactTags.contactId, contacts.id)).where(and(eq(contactTags.workspaceId, workspaceId), inArray(contactTags.tag, segment.contactTags), isNull(contacts.archivedAt))) : [];
  const rows = [...allContacts, ...byId, ...byTag.map((row) => row.contact)];
  const extraPhones = rows.length ? await database.select().from(contactPhones).where(inArray(contactPhones.contactId, rows.map((row) => row.id))) : [];
  return rows.flatMap((contact) => {
    const phones = [contact.primaryPhone, ...extraPhones.filter((phone) => phone.contactId === contact.id).map((phone) => phone.phone)];
    return phones.filter(Boolean).map((phone) => ({ contactId: contact.id, name: contact.fullName ?? contact.firstName ?? undefined, phone: phone! }));
  });
}

async function findLeadSmsRecipients(database: typeof db, workspaceId: string, segment: SmsCampaignSegment) {
  const hasLeadScope = Boolean(segment.allLeads || segment.leadIds?.length || segment.leadTags?.length || segment.pipelineId || segment.stageId || segment.ownerMembershipId);
  if (!hasLeadScope) return [];
  const conditions = [eq(leads.workspaceId, workspaceId), isNull(leads.archivedAt)];
  if (segment.leadIds?.length) conditions.push(inArray(leads.id, segment.leadIds));
  if (segment.pipelineId) conditions.push(eq(leads.pipelineId, segment.pipelineId));
  if (segment.stageId) conditions.push(eq(leads.stageId, segment.stageId));
  if (segment.ownerMembershipId) conditions.push(eq(leads.ownerMembershipId, segment.ownerMembershipId));
  const base = await database.select({ contact: contacts, lead: leads }).from(leads).innerJoin(contacts, eq(leads.primaryContactId, contacts.id)).where(and(...conditions));
  const tagged = segment.leadTags?.length ? await database.select({ contact: contacts, lead: leads }).from(leadTags).innerJoin(leads, eq(leadTags.leadId, leads.id)).innerJoin(contacts, eq(leads.primaryContactId, contacts.id)).where(and(eq(leadTags.workspaceId, workspaceId), inArray(leadTags.tag, segment.leadTags), isNull(leads.archivedAt))) : [];
  return [...base, ...tagged].flatMap((row) => row.contact.primaryPhone ? [{ contactId: row.contact.id, leadId: row.lead.id, name: row.contact.fullName ?? row.lead.title, phone: row.contact.primaryPhone }] : []);
}

async function requireTemplate(database: typeof db, templateId: string, workspaceId: string) {
  const [template] = await database.select().from(smsTemplates).where(and(eq(smsTemplates.id, templateId), eq(smsTemplates.workspaceId, workspaceId), isNull(smsTemplates.archivedAt))).limit(1);
  if (!template) throw notFound("sms_template_not_found");
  return template;
}

async function requireCampaign(database: typeof db, campaignId: string, workspaceId: string) {
  const [campaign] = await database.select().from(smsCampaigns).where(and(eq(smsCampaigns.id, campaignId), eq(smsCampaigns.workspaceId, workspaceId), isNull(smsCampaigns.archivedAt))).limit(1);
  if (!campaign) throw notFound("sms_campaign_not_found");
  return campaign;
}

async function requireSmsChannel(database: typeof db, channelId: string, workspaceId: string) {
  const [channel] = await database.select().from(communicationChannels).where(and(eq(communicationChannels.id, channelId), eq(communicationChannels.workspaceId, workspaceId), isNull(communicationChannels.archivedAt))).limit(1);
  if (!channel) throw notFound("sms_channel_not_found");
  if (channel.type !== "phone") throw badRequest("sms_channel_required");
  return channel;
}

function addRecipient(recipients: Map<string, SmsRecipient>, recipient: SmsRecipient, country: SmsCampaignSegment["country"]) {
  const phone = normalizePhone(recipient.phone, country);
  if (phone) recipients.set(`${phone}:${recipient.leadId ?? recipient.contactId ?? ""}`, { ...recipient, phone });
}

function normalizePhone(value: string | null | undefined, country: SmsCampaignSegment["country"] = "US") {
  const raw = (value ?? "").trim();
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (country === "BR" && (digits.length === 10 || digits.length === 11)) return `+55${digits}`;
  if (country === "US" && digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return "";
}

function renderSms(body: string, recipient: { leadId?: string | null; name?: string | null; phone: string }, workspaceId: string) {
  const firstName = recipient.name?.split(" ")[0] ?? "";
  return body.replace(/{{\s*contact\.firstName\s*}}/g, firstName).replace(/{{\s*contact\.fullName\s*}}/g, recipient.name ?? "").replace(/{{\s*contact\.phone\s*}}/g, recipient.phone).replace(/{{\s*lead\.id\s*}}/g, recipient.leadId ?? "").replace(/{{\s*workspace\.id\s*}}/g, workspaceId);
}

function rewriteSmsLinks(body: string, baseUrl: string, recipientId: string) {
  return body.replace(/https?:\/\/[^\s)\]]+/g, (url) => `${baseUrl.replace(/\/$/, "")}/sms/track/click/${encodeURIComponent(recipientId)}?url=${encodeURIComponent(url)}`);
}

function smsSegmentCount(body: string) {
  if (body.length <= 160) return 1;
  return Math.ceil(body.length / 153);
}

function smsErrorDetails(error: unknown): Record<string, unknown> | null {
  if (error instanceof QuoRequestError) return {
    code: error.message,
    retryable: error.diagnostic.retryable || error.retryAfterMs > 0,
    upstreamStatus: error.diagnostic.upstreamStatus,
    diagnostics: safeQuoDiagnostics([error.diagnostic]),
  };
  if (error instanceof ApiError) {
    const diagnostics = safeQuoDiagnostics((error.details as { diagnostics?: unknown } | undefined)?.diagnostics);
    return { code: error.message, retryable: false, upstreamStatus: null, ...(diagnostics.length ? { diagnostics } : {}) };
  }
  return null;
}
function smsAuthenticationFailure(error: unknown) {
  return error instanceof QuoRequestError && [401, 403].includes(error.diagnostic.upstreamStatus ?? 0);
}
function smsPermanentFailure(error: unknown) {
  if (error instanceof QuoRequestError) return !error.diagnostic.retryable && error.retryAfterMs <= 0 && ![401, 403].includes(error.diagnostic.upstreamStatus ?? 0);
  if (error instanceof ApiError) return error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status);
  return false;
}

function rate(value: number, total: number) {
  return total > 0 ? Math.round((value / total) * 10000) / 100 : 0;
}
