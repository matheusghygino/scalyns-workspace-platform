import { createHmac, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import {
  activities, automationFlows, automationRunSteps, automationRuns, communicationChannels, communicationConversations,
  contactSmsPreferences, contacts, emailTemplates, leadTags, organizations, workspaceApps, type db,
} from "@scalyns/db";

import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import { ApiError, badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { createActivity } from "../activities/activity.service.js";
import { enqueueAiAnalysis } from "../ai/ai.service.js";
import { sendSms } from "../communications/communication.service.js";
import { sendDirectEmail } from "../email/email.service.js";
import { createLeadNote, getLead, moveLead, updateLead } from "../pipelines/pipeline.service.js";
import { findStageById } from "../pipelines/pipeline.repository.js";
import { getSlackBotToken, listConnectedSlackInstalls, postSlackMessage } from "../slack/slack.service.js";
import { cancelLeadSequenceEnrollment, enrollLeadInSequence } from "../marketing-sequences/marketing-sequence.service.js";
import { automationDefinitionSchema, evaluateConditions, renderWorkflowText, type AutomationActionStep, type AutomationStep } from "./automation.definition.js";
import { scheduleDueAutomations, scheduleStageDwellAutomations } from "./automation.schedule.js";

export const automationLeaseMs = 120_000;
export type AutomationRunRow = typeof automationRuns.$inferSelect;
export type ClaimedAutomationRun = { run: AutomationRunRow; token: string };
type RunActor = { membershipId: string; permissions: string[]; userId: string; workspaceId: string };

async function databaseTime(database: typeof db) {
  const result = await database.execute(sql`select extract(epoch from clock_timestamp()) * 1000 as epoch_ms`) as unknown as { rows: Array<{ epoch_ms: string | number }> };
  const value = Number(result.rows[0]?.epoch_ms);
  if (!Number.isFinite(value)) throw new Error("automation_clock_unavailable");
  return new Date(value);
}

/** Expired leases are failed, never retried: an interrupted effect may already have happened. */
export async function claimAutomationRun(database: typeof db): Promise<ClaimedAutomationRun | null> {
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const expired = await tx.update(automationRuns).set({ status: "failed", error: "automation_interrupted", leaseToken: null, leaseUntil: null, completedAt: now }).where(and(eq(automationRuns.status, "running"), isNotNull(automationRuns.leaseUntil), lte(automationRuns.leaseUntil, now))).returning({ id: automationRuns.id });
    if (expired.length) await tx.update(automationRunSteps).set({ status: "failed", errorCode: "automation_interrupted", completedAt: now }).where(and(inArray(automationRunSteps.runId, expired.map((run) => run.id)), eq(automationRunSteps.status, "running")));
    const due = or(and(inArray(automationRuns.status, ["queued", "retry"]), lte(automationRuns.runAfter, now)), and(eq(automationRuns.status, "running"), lte(automationRuns.leaseUntil, now)), and(eq(automationRuns.status, "waiting"), lte(automationRuns.resumeAt, now)))!;
    const [run] = await tx.select().from(automationRuns).where(due).orderBy(asc(automationRuns.runAfter), asc(automationRuns.createdAt)).limit(1).for("update", { skipLocked: true });
    if (!run) return null;
    const token = randomUUID();
    const until = new Date(now.getTime() + automationLeaseMs);
    const [claimed] = await tx.update(automationRuns).set({ status: "running", attempts: run.attempts + 1, leaseToken: token, leaseUntil: until, resumeAt: null, startedAt: run.startedAt ?? now }).where(eq(automationRuns.id, run.id)).returning();
    return { run: claimed!, token };
  });
}

export async function extendAutomationLease(database: typeof db, claimed: ClaimedAutomationRun) {
  return database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    const [run] = await tx.select().from(automationRuns).where(and(eq(automationRuns.id, claimed.run.id), eq(automationRuns.leaseToken, claimed.token), eq(automationRuns.status, "running"), isNotNull(automationRuns.leaseUntil), lte(sql`${now}`, automationRuns.leaseUntil))).for("update");
    if (!run) throw conflict("automation_lease_lost");
    await tx.update(automationRuns).set({ leaseUntil: new Date(now.getTime() + automationLeaseMs) }).where(eq(automationRuns.id, run.id));
    return run;
  });
}

export async function waitAutomationRun(database: typeof db, claimed: ClaimedAutomationRun, resumeAt: Date, nextStepIndex: number) {
  return database.transaction(async (tx) => {
    const [run] = await tx.select().from(automationRuns).where(and(eq(automationRuns.id, claimed.run.id), eq(automationRuns.leaseToken, claimed.token), eq(automationRuns.status, "running"))).for("update");
    if (!run) throw conflict("automation_lease_lost");
    await tx.update(automationRuns).set({ status: "waiting", resumeAt, progress: { ...run.progress, nextStepIndex }, leaseToken: null, leaseUntil: null }).where(eq(automationRuns.id, run.id));
  });
}
async function finishAutomationRun(database: typeof db, claimed: ClaimedAutomationRun, state: "succeeded" | "failed" | "skipped", input: { error?: string; output?: Record<string, unknown> } = {}) {
  await database.transaction(async (tx) => {
    const now = await databaseTime(tx as unknown as typeof db);
    await tx.update(automationRuns).set({ status: state, error: input.error ?? null, output: input.output ?? {}, leaseToken: null, leaseUntil: null, completedAt: now }).where(and(eq(automationRuns.id, claimed.run.id), eq(automationRuns.leaseToken, claimed.token), eq(automationRuns.status, "running")));
  });
}

export async function runAutomationJobs(database: typeof db, env: ApiEnv, logger: Logger, limit = 5) {
  await scheduleDueAutomations(database).catch((error) => logger.error(`Automation scheduler failed: ${safeCode(error)}`));
  await scheduleStageDwellAutomations(database).catch((error) => logger.error(`Stage dwell scheduler failed: ${safeCode(error)}`));
  let processed = 0;
  for (let index = 0; index < limit; index++) {
    const claimed = await claimAutomationRun(database);
    if (!claimed) break;
    processed += 1;
    try { await executeAutomationRun(database, env, logger, claimed); }
    catch (error) { if (error instanceof Error && error.message === "automation_lease_lost") break; logger.error(`Automation run ${claimed.run.id} failed: ${safeCode(error)}`); }
  }
  return { processed };
}

async function executeAutomationRun(database: typeof db, env: ApiEnv, logger: Logger, claimed: ClaimedAutomationRun) {
  const { run } = claimed;
  if (!run.automationId) return finishAutomationRun(database, claimed, "failed", { error: "automation_not_found" });
  const [flow] = await database.select().from(automationFlows).where(and(eq(automationFlows.id, run.automationId), eq(automationFlows.workspaceId, run.workspaceId))).limit(1);
  if (!flow || flow.archivedAt) return finishAutomationRun(database, claimed, "skipped", { error: "automation_archived" });
  if (flow.status !== "active") return finishAutomationRun(database, claimed, "skipped", { error: "automation_paused" });
  const [app] = await database.select({ id: workspaceApps.id }).from(workspaceApps).where(and(eq(workspaceApps.workspaceId, run.workspaceId), eq(workspaceApps.appKey, "crm"), eq(workspaceApps.status, "enabled"))).limit(1);
  if (!app) return finishAutomationRun(database, claimed, "skipped", { error: "automation_crm_disabled" });
  const principal = run.runAsMembershipId ? await resolveMembershipPermissions(database, run.runAsMembershipId) : null;
  if (!principal || principal.membership.workspaceId !== run.workspaceId) return finishAutomationRun(database, claimed, "failed", { error: "automation_principal_invalid" });
  const actor: RunActor = { membershipId: principal.membership.id, permissions: principal.permissions, userId: principal.membership.userId, workspaceId: run.workspaceId };
  const definition = automationDefinitionSchema.safeParse(run.definitionSnapshot);
  if (!definition.success) return finishAutomationRun(database, claimed, "failed", { error: "automation_definition_invalid" });

  const leadId = run.resourceType === "lead" ? run.resourceId : null;
  let lead: Awaited<ReturnType<typeof getLead>> | null = null;
  if (leadId) {
    try { lead = await getLead(database, { leadId, membershipId: actor.membershipId, scope: "workspace", workspaceId: run.workspaceId }); }
    catch { return finishAutomationRun(database, claimed, "skipped", { error: "lead_unavailable" }); }
    if (!lead || lead.archivedAt) return finishAutomationRun(database, claimed, "skipped", { error: "lead_unavailable" });
  }
  const contact = lead?.primaryContactId ? (await database.select().from(contacts).where(and(eq(contacts.id, lead.primaryContactId), eq(contacts.workspaceId, run.workspaceId), isNull(contacts.archivedAt))).limit(1))[0] ?? null : null;
  const organization = lead?.organizationId ? (await database.select().from(organizations).where(and(eq(organizations.id, lead.organizationId), eq(organizations.workspaceId, run.workspaceId), isNull(organizations.archivedAt))).limit(1))[0] ?? null : null;
  const activityId = typeof run.input.activityId === "string" ? run.input.activityId : null;
  const activity = activityId ? (await database.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.workspaceId, run.workspaceId))).limit(1))[0] ?? null : null;
  const context = {
    lead: lead ? { ...lead, custom: lead.customFields } : null,
    contact: contact ? { ...contact, name: contact.fullName || [contact.firstName, contact.lastName].filter(Boolean).join(" ") } : null,
    organization: organization ?? null,
    activity: activity ?? null,
    event: run.input,
  };
  const conditions = definition.data.conditions;
  if (!evaluateConditions(conditions, context)) return finishAutomationRun(database, claimed, "skipped", { error: "automation_condition_not_met", output: { conditions: false } });
  if (!leadId || !lead) return finishAutomationRun(database, claimed, "failed", { error: "automation_lead_required" });

  const outputs: Array<Record<string, unknown>> = [];
  const startIndex = Math.max(0, Math.min(definition.data.steps.length, Number(run.progress.nextStepIndex ?? 0)));
  for (let index = startIndex; index < definition.data.steps.length; index++) {
    const step = definition.data.steps[index]!;
    await extendAutomationLease(database, claimed);
    try {
      if (step.type === "wait") {
        const resumeAt = new Date(Date.now() + step.config.minutes * 60_000);
        await database.insert(automationRunSteps).values({ workspaceId: run.workspaceId, runId: run.id, stepId: step.id, stepType: "wait", status: "succeeded", output: { resumeAt: resumeAt.toISOString(), minutes: step.config.minutes }, completedAt: new Date() }).onConflictDoUpdate({ target: [automationRunSteps.runId, automationRunSteps.stepId], set: { status: "succeeded", output: { resumeAt: resumeAt.toISOString(), minutes: step.config.minutes }, completedAt: new Date() } });
        await waitAutomationRun(database, claimed, resumeAt, index + 1);
        return;
      }
      const output = await executeStep(database, env, claimed, actor, step, { lead, contact, organization, activity, context });
      outputs.push({ stepId: step.id, type: step.type, status: "succeeded", ...output });
      if (step.type === "stop" || output.stopped === true) break;
    } catch (error) {
      if (error instanceof Error && error.message === "automation_lease_lost") throw error;
      const code = safeCode(error);
      await finishAutomationRun(database, claimed, "failed", { error: code, output: { steps: outputs, failedStep: step.id } });
      logger.error(`Automation run ${run.id} step ${step.id}: ${code}`);
      return;
    }
  }
  await finishAutomationRun(database, claimed, "succeeded", { output: { steps: outputs } });
  await createAuditLog(database, { action: "automation.run.succeeded", workspaceId: run.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "automation_run", resourceId: run.id, metadata: { automationId: run.automationId, steps: outputs.length, depth: run.depth } }).catch(() => undefined);
}

async function executeStep(database: typeof db, env: ApiEnv, claimed: ClaimedAutomationRun, actor: RunActor, step: AutomationStep, state: { activity: typeof activities.$inferSelect | null; contact: typeof contacts.$inferSelect | null; context: Record<string, unknown>; lead: Awaited<ReturnType<typeof getLead>>; organization: typeof organizations.$inferSelect | null }) {
  if (step.type === "branch") return executeBranch(database, env, claimed, actor, step, state);
  if (step.type === "wait") throw badRequest("automation_wait_nested");
  const stepId = step.id;
  await database.insert(automationRunSteps).values({ workspaceId: claimed.run.workspaceId, runId: claimed.run.id, stepId, stepType: step.type, status: "running", input: { type: step.type } }).onConflictDoUpdate({ target: [automationRunSteps.runId, automationRunSteps.stepId], set: { status: "running", attempt: sql`${automationRunSteps.attempt} + 1`, startedAt: new Date(), completedAt: null, errorCode: null } });
  const effectful = ["send_email", "send_sms", "notify_slack", "http_request", "enroll_in_sequence", "cancel_sequence_enrollment"].includes(step.type);
  try {
    if (effectful) await database.update(automationRunSteps).set({ effectStarted: true }).where(and(eq(automationRunSteps.runId, claimed.run.id), eq(automationRunSteps.stepId, stepId)));
    const output = await runAction(database, env, claimed, actor, step, state);
    await database.update(automationRunSteps).set({ status: "succeeded", output: safeOutput(output), completedAt: new Date() }).where(and(eq(automationRunSteps.runId, claimed.run.id), eq(automationRunSteps.stepId, stepId)));
    return output;
  } catch (error) {
    await database.update(automationRunSteps).set({ status: "failed", errorCode: safeCode(error), completedAt: new Date() }).where(and(eq(automationRunSteps.runId, claimed.run.id), eq(automationRunSteps.stepId, stepId)));
    throw error;
  }
}

async function executeBranch(database: typeof db, env: ApiEnv, claimed: ClaimedAutomationRun, actor: RunActor, step: Extract<AutomationStep, { type: "branch" }>, state: { activity: typeof activities.$inferSelect | null; contact: typeof contacts.$inferSelect | null; context: Record<string, unknown>; lead: Awaited<ReturnType<typeof getLead>>; organization: typeof organizations.$inferSelect | null }) {
  await database.insert(automationRunSteps).values({ workspaceId: claimed.run.workspaceId, runId: claimed.run.id, stepId: step.id, stepType: "branch", status: "running", input: { type: "branch" } }).onConflictDoUpdate({ target: [automationRunSteps.runId, automationRunSteps.stepId], set: { status: "running", startedAt: new Date(), completedAt: null, errorCode: null } });
  try {
    const matched = evaluateConditions(step.config.conditions, state.context);
    const children: AutomationActionStep[] = matched ? step.config.then : step.config.else;
    let stopped = false;
    for (const child of children) {
      const output = await executeStep(database, env, claimed, actor, { ...child, id: `${step.id}/${child.id}` }, state);
      if (output.stopped === true) { stopped = true; break; }
    }
    const output = { matched, steps: children.length, ...(stopped ? { stopped: true } : {}) };
    await database.update(automationRunSteps).set({ status: "succeeded", output, completedAt: new Date() }).where(and(eq(automationRunSteps.runId, claimed.run.id), eq(automationRunSteps.stepId, step.id)));
    return output;
  } catch (error) {
    await database.update(automationRunSteps).set({ status: "failed", errorCode: safeCode(error), completedAt: new Date() }).where(and(eq(automationRunSteps.runId, claimed.run.id), eq(automationRunSteps.stepId, step.id)));
    throw error;
  }
}
async function runAction(database: typeof db, env: ApiEnv, claimed: ClaimedAutomationRun, actor: RunActor, step: AutomationStep, state: { activity: typeof activities.$inferSelect | null; contact: typeof contacts.$inferSelect | null; context: Record<string, unknown>; lead: Awaited<ReturnType<typeof getLead>>; organization: typeof organizations.$inferSelect | null }): Promise<Record<string, unknown>> {
  const lead = state.lead;
  const text = (value: string) => renderWorkflowText(value, state.context);
  switch (step.type) {
    case "update_lead": {
      const currentTags = (await database.select({ tag: leadTags.tag }).from(leadTags).where(eq(leadTags.leadId, lead.id))).map((row) => row.tag);
      const tags = [...new Set([...currentTags.filter((tag) => !step.config.removeTags.includes(tag)), ...step.config.addTags])];
      const tagsChanged = step.config.addTags.length > 0 || step.config.removeTags.length > 0;
      const customFields = { ...lead.customFields };
      for (const [key, value] of Object.entries(step.config.customFields)) {
        if (!/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(key) || ["__proto__", "constructor", "prototype"].includes(key)) throw badRequest("automation_custom_field_invalid");
        customFields[key] = value;
      }
      await updateLead(database, lead.id, {
        customFields,
        ...(tagsChanged ? { tags } : {}),
        ...(step.config.ownerMembershipId ? { ownerMembershipId: step.config.ownerMembershipId } : {}),
        ...(step.config.description !== undefined ? { description: text(step.config.description) } : {}),
        ...(step.config.source !== undefined ? { source: text(step.config.source) } : {}),
      }, { ...actor, scope: "workspace" }, { automationContext: { depth: claimed.run.depth, runId: claimed.run.id } });
      return { leadId: lead.id, fields: Object.keys(step.config.customFields).length, tags: tags.length };
    }
    case "move_stage": {
      const stage = await findStageById(database, actor.workspaceId, step.config.stageId);
      if (!stage) throw notFound("stage_not_found");
      await moveLead(database, lead.id, { pipelineId: step.config.pipelineId ?? stage.pipelineId, stageId: step.config.stageId }, { ...actor, scope: "workspace" }, { runPostMoveEffects: false, automationContext: { depth: claimed.run.depth, runId: claimed.run.id }, auditMetadata: { automation: true, automationRunId: claimed.run.id } });
      return { leadId: lead.id, stageId: step.config.stageId };
    }
    case "create_activity": {
      const created = await createActivity(database, {
        title: text(step.config.title), type: step.config.activityType, priority: step.config.priority, dueAt: new Date(Date.now() + step.config.dueInMinutes * 60_000).toISOString(),
        description: step.config.description ? text(step.config.description) : undefined, leadId: lead.id, contactId: lead.primaryContactId ?? undefined,
        organizationId: lead.organizationId ?? undefined, visibility: "workspace", tags: [], reminderMinutes: [], reminderChannel: "none", calendarSyncEnabled: false, allDay: false, timezone: "UTC",
        ownerMembershipId: step.config.assignToOwner ? lead.ownerMembershipId ?? undefined : undefined,
      }, actor);
      return { activityId: created.id };
    }
    case "create_note": {
      const note = await createLeadNote(database, lead.id, { body: text(step.config.body) }, { ...actor, scope: "workspace" });
      return { noteId: note.id };
    }
    case "send_email": {
      if (!state.contact?.primaryEmail) throw badRequest("automation_email_recipient_required");
      const template = step.config.templateId ? (await database.select().from(emailTemplates).where(and(eq(emailTemplates.id, step.config.templateId), eq(emailTemplates.workspaceId, actor.workspaceId), isNull(emailTemplates.archivedAt))).limit(1))[0] : null;
      if (step.config.templateId && !template) throw badRequest("automation_email_template_not_found");
      const subject = text(step.config.subject ?? template?.subject ?? "");
      const textBody = text(step.config.textBody ?? template?.textBody ?? template?.htmlBody ?? "");
      if (!subject || !textBody) throw badRequest("automation_email_content_required");
      const message = await sendDirectEmail(database, { accountId: step.config.accountId, bcc: [], cc: [], contactId: state.contact.id, htmlBody: template?.htmlBody ? text(template.htmlBody) : undefined, leadId: lead.id, organizationId: lead.organizationId ?? undefined, subject, textBody, to: [{ email: state.contact.primaryEmail, name: state.contact.fullName ?? undefined }] }, actor);
      if (!message || message.status === "failed") throw badRequest("automation_email_failed");
      return { messageId: message.id, status: message.status };
    }
    case "send_sms": {
      const [channel] = await database.select().from(communicationChannels).where(and(eq(communicationChannels.id, step.config.channelId), eq(communicationChannels.workspaceId, actor.workspaceId), eq(communicationChannels.provider, "quo"), isNull(communicationChannels.archivedAt))).limit(1);
      if (!channel) throw notFound("automation_sms_channel_not_found");
      const phone = state.contact?.primaryPhone;
      if (!phone) throw badRequest("automation_sms_recipient_required");
      const [optedOut] = state.contact ? await database.select({ id: contactSmsPreferences.id }).from(contactSmsPreferences).where(and(
        eq(contactSmsPreferences.workspaceId, actor.workspaceId),
        eq(contactSmsPreferences.contactId, state.contact.id),
        eq(contactSmsPreferences.marketingOptOut, true),
      )).limit(1) : [];
      if (optedOut) return { skipped: "sms_marketing_opted_out" };
      const message = await sendSms(database, { channelId: channel.id, content: text(step.config.content), to: [phone] }, { ...actor, secretsEncryptionKey: env.secretsEncryptionKey });
      return { messageId: message.id, channelId: channel.id };
    }
    case "notify_slack": {
      const installs = await listConnectedSlackInstalls(database, actor.workspaceId);
      const install = step.config.connectionId ? installs.find((entry) => entry.config.id === step.config.connectionId) : installs[0];
      if (!install) throw badRequest("automation_slack_connection_required");
      const token = await getSlackBotToken(database, install.config.id, env.secretsEncryptionKey);
      const posted = await postSlackMessage({ channelId: step.config.channelId, text: text(step.config.text), token });
      return { channelId: step.config.channelId, ts: posted.ts ?? null };
    }
    case "http_request": {
      const url = await assertSafeWebhookUrl(text(step.config.url));
      const body = step.config.body ? text(step.config.body) : undefined;
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (step.config.secret) headers["x-scalyns-signature"] = `sha256=${createHmac("sha256", step.config.secret).update(body ?? "").digest("hex")}`;
      const response = await fetch(url.toString(), { method: step.config.method, headers, body: step.config.method === "GET" ? undefined : body, redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => { throw badRequest("automation_webhook_failed"); });
      if (!response.ok) throw badRequest("automation_webhook_failed");
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status };
    }
    case "run_ai_analysis": {
      const [conversation] = await database.select().from(communicationConversations).where(and(eq(communicationConversations.workspaceId, actor.workspaceId), eq(communicationConversations.leadId, lead.id), eq(communicationConversations.leadLinkSource, "manual"), isNull(communicationConversations.archivedAt))).orderBy(desc(communicationConversations.lastActivityAt)).limit(1);
      if (!conversation) throw badRequest("automation_ai_conversation_required");
      const queued = await enqueueAiAnalysis(database, { ruleId: step.config.ruleId, leadId: lead.id, conversationId: conversation.id, requestId: randomUUID(), trigger: "manual" }, actor);
      return { analysisId: queued.analysisId, jobId: queued.jobId };
    }
    case "enroll_in_sequence": {
      const enrollment = await enrollLeadInSequence(database, step.config.sequenceId, { leadId: lead.id }, actor);
      return { enrollmentId: enrollment.id };
    }
    case "cancel_sequence_enrollment": {
      const enrollment = await cancelLeadSequenceEnrollment(database, step.config.sequenceId, lead.id, actor);
      return { enrollmentId: enrollment?.id ?? null, cancelled: Boolean(enrollment) };
    }
    case "stop":
      return { stopped: true };
    default:
      throw badRequest("automation_step_unsupported");
  }
}

function safeOutput(output: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(output).filter(([key, value]) => !["secret", "body", "content"].includes(key) && (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null)));
}

function safeCode(error: unknown) {
  if (error instanceof ApiError && /^(automation_|integration_|lead_|activity_|permission_|forbidden|not_found|conflict)/.test(error.message)) return error.message;
  return "automation_step_failed";
}

export async function assertSafeWebhookUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw badRequest("automation_webhook_url_invalid"); }
  if (url.protocol !== "https:" || url.username || url.password) throw badRequest("automation_webhook_url_invalid");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) throw badRequest("automation_webhook_url_private");
  const testHost = process.env.NODE_ENV === "test" && (host.endsWith(".test") || host.endsWith(".example"));
  if (testHost) return url;
  if (isIP(host)) { if (isPrivateAddress(host)) throw badRequest("automation_webhook_url_private"); return url; }
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) throw badRequest("automation_webhook_url_private");
  return url;
}

function isPrivateAddress(address: string) {
  if (address === "0.0.0.0" || address === "::" || address === "::1") return true;
  if (address.startsWith("::ffff:")) return isPrivateAddress(address.slice(7));
  if (address.startsWith("fc") || address.startsWith("fd") || address.startsWith("fe80")) return true;
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  return parts[0] === 10 || parts[0] === 127 || (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) || (parts[0] === 192 && parts[1] === 168);
}









