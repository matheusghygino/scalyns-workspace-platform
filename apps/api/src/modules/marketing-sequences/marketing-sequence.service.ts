import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  communicationMessages,
  contactEmailPreferences,
  contacts,
  crmServices,
  emailMessages,
  erpCustomers,
  erpInvoices,
  leads,
  marketingSequenceDeliveries,
  pipelineStages,
  pipelines,
  type db,
} from "@scalyns/db";
import { appendTrackingPixel, renderTemplate, sendSmtpEmail } from "@scalyns/email";

import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { requireExternalDelivery } from "../demo/demo.delivery.js";
import { emailTemplateHasUnsubscribe, sanitizeEmailHtml } from "../email/email.sanitize.js";
import {
  getAccount,
  getTemplate,
  messageIdFromPostal,
  postalEventType,
  postalMessage,
  postalTimestamp,
  smtpConfig,
} from "../email/email.service.js";
import { getLead, moveLead } from "../pipelines/pipeline.service.js";
import { findStageById } from "../pipelines/pipeline.repository.js";
import * as repo from "./marketing-sequence.repository.js";
import type { SequenceRow, SequenceStepRow } from "./marketing-sequence.repository.js";
import { addCalendarDaysAt, dayKey, localDaysBetween, nextLocalDayAt } from "./marketing-sequence.time.js";

type Actor = { membershipId: string; permissions?: readonly string[]; userId: string; workspaceId: string };
type SequenceStepInput = { dayOffset: number; enabled?: boolean; stepNo: number; templateId: string; utmCampaign?: string | null; utmContent?: string | null };
export type SequenceDraft = {
  dailyLimit: number;
  description?: string | null;
  eligibilityPipelineId: string;
  eligibilityStageId: string;
  emailAccountId: string;
  entryWaitDays: number;
  initialDailyLimit: number;
  landingUrl?: string | null;
  name: string;
  rampUpDays: number;
  sendHour: number;
  sendMinute: number;
  steps: SequenceStepInput[];
  timezone: string;
};
type SequenceWithSteps = SequenceRow & { steps: SequenceStepRow[] };
type Evaluation = { eligible: boolean; reason?: string };

const leaseMs = 120_000;

function isUniqueViolation(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "23505");
}

function normalizeEmail(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!));
}

function singleLine(value: string | null | undefined) {
  return (value ?? "").replace(/[\r\n]+/g, " ").slice(0, 500);
}

function sequenceBudgetLimit(sequence: SequenceRow, at: Date) {
  const start = sequence.operationStartedAt ?? sequence.createdAt;
  const elapsed = localDaysBetween(start, at, sequence.timezone);
  return elapsed < sequence.rampUpDays ? sequence.initialDailyLimit : sequence.dailyLimit;
}

async function sequenceWithSteps(database: typeof db, workspaceId: string, sequenceId: string): Promise<SequenceWithSteps | undefined> {
  const sequence = await repo.getSequence(database, workspaceId, sequenceId);
  if (!sequence) return undefined;
  const steps = await repo.getSequenceSteps(database, workspaceId, sequenceId);
  return { ...sequence, steps };
}

export async function validateMarketingSequenceDraft(database: typeof db, workspaceId: string, draft: SequenceDraft) {
  await validateSequence(database, workspaceId, draft);
}

async function validateSequence(database: typeof db, workspaceId: string, draft: SequenceDraft) {
  const account = await getAccount(database, draft.emailAccountId, workspaceId);
  if (account.type !== "marketing") throw badRequest("sequence_requires_marketing_account");
  if (!smtpConfig(account)) throw badRequest("sequence_email_account_missing_smtp_config");
  const [pipeline] = await database.select().from(pipelines).where(and(eq(pipelines.id, draft.eligibilityPipelineId), eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt))).limit(1);
  if (!pipeline) throw notFound("pipeline_not_found");
  const [stage] = await database.select().from(pipelineStages).where(and(eq(pipelineStages.id, draft.eligibilityStageId), eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipeline.id), isNull(pipelineStages.archivedAt))).limit(1);
  if (!stage) throw badRequest("sequence_stage_pipeline_mismatch");
  if (!draft.steps.length) throw badRequest("sequence_steps_required");
  if (new Set(draft.steps.map((step) => step.stepNo)).size !== draft.steps.length) throw badRequest("sequence_duplicate_step");
  for (const step of draft.steps) {
    const template = await getTemplate(database, step.templateId, workspaceId);
    if (!template.htmlBody?.trim() && !template.textBody?.trim()) throw badRequest("sequence_template_content_required");
    if (!emailTemplateHasUnsubscribe(template.htmlBody ?? template.textBody)) throw badRequest("sequence_template_unsubscribe_required");
  }
}

async function validateSequenceById(database: typeof db, sequence: SequenceWithSteps) {
  await validateSequence(database, sequence.workspaceId, {
    dailyLimit: sequence.dailyLimit,
    description: sequence.description,
    eligibilityPipelineId: sequence.eligibilityPipelineId!,
    eligibilityStageId: sequence.eligibilityStageId!,
    emailAccountId: sequence.emailAccountId!,
    entryWaitDays: sequence.entryWaitDays,
    initialDailyLimit: sequence.initialDailyLimit,
    landingUrl: sequence.landingUrl,
    name: sequence.name,
    rampUpDays: sequence.rampUpDays,
    sendHour: sequence.sendHour,
    sendMinute: sequence.sendMinute,
    steps: sequence.steps,
    timezone: sequence.timezone,
  });
}

async function audit(database: typeof db, actor: Actor | undefined, action: string, sequence: SequenceRow, metadata?: Record<string, unknown>) {
  if (!actor) return;
  await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata, resourceId: sequence.id, resourceType: "marketing_sequence", workspaceId: sequence.workspaceId });
}

async function event(database: typeof db, input: { deliveryId?: string; enrollmentId?: string; payload?: Record<string, unknown>; type: string; workspaceId: string }) {
  await repo.insertEvent(database, { deliveryId: input.deliveryId, enrollmentId: input.enrollmentId, payload: input.payload ?? {}, type: input.type, workspaceId: input.workspaceId });
}

export async function listMarketingSequences(database: typeof db, workspaceId: string, input: { limit: number; status?: string }) {
  return repo.listSequences(database, workspaceId, input);
}

export async function getMarketingSequence(database: typeof db, workspaceId: string, sequenceId: string) {
  const sequence = await sequenceWithSteps(database, workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  const [metrics, enrollments, events] = await Promise.all([
    repo.sequenceMetrics(database, workspaceId, sequenceId),
    repo.listSequenceEnrollments(database, workspaceId, sequenceId, 50),
    repo.recentSequenceEvents(database, workspaceId, sequenceId, 50),
  ]);
  return { ...sequence, enrollments, events, metrics };
}

export async function createMarketingSequence(database: typeof db, input: SequenceDraft, actor: Actor) {
  await validateSequence(database, actor.workspaceId, input);
  const sequence = await database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const created = await repo.insertSequence(d, {
      createdByMembershipId: actor.membershipId,
      dailyLimit: input.dailyLimit,
      description: input.description ?? null,
      eligibilityPipelineId: input.eligibilityPipelineId,
      eligibilityStageId: input.eligibilityStageId,
      emailAccountId: input.emailAccountId,
      entryWaitDays: input.entryWaitDays,
      initialDailyLimit: input.initialDailyLimit,
      landingUrl: input.landingUrl ?? null,
      name: input.name,
      rampUpDays: input.rampUpDays,
      sendHour: input.sendHour,
      sendMinute: input.sendMinute,
      status: "draft",
      timezone: input.timezone,
      workspaceId: actor.workspaceId,
    });
    await repo.insertSequenceSteps(d, input.steps.map((step) => ({
      dayOffset: step.dayOffset,
      enabled: step.enabled ?? true,
      sequenceId: created.id,
      stepNo: step.stepNo,
      templateId: step.templateId,
      utmCampaign: step.utmCampaign,
      utmContent: step.utmContent,
      workspaceId: actor.workspaceId,
    })));
    return created;
  });
  await audit(database, actor, "marketing_sequence.create", sequence);
  return (await sequenceWithSteps(database, actor.workspaceId, sequence.id))!;
}

export async function updateMarketingSequence(database: typeof db, sequenceId: string, input: Partial<SequenceDraft> & { expectedVersion?: number }, actor: Actor) {
  const existing = await sequenceWithSteps(database, actor.workspaceId, sequenceId);
  if (!existing) throw notFound("marketing_sequence_not_found");
  if (existing.status === "active") throw conflict("marketing_sequence_active");
  const candidate: SequenceDraft = {
    dailyLimit: input.dailyLimit ?? existing.dailyLimit,
    description: input.description ?? existing.description,
    eligibilityPipelineId: input.eligibilityPipelineId ?? existing.eligibilityPipelineId!,
    eligibilityStageId: input.eligibilityStageId ?? existing.eligibilityStageId!,
    emailAccountId: input.emailAccountId ?? existing.emailAccountId!,
    entryWaitDays: input.entryWaitDays ?? existing.entryWaitDays,
    initialDailyLimit: input.initialDailyLimit ?? existing.initialDailyLimit,
    landingUrl: input.landingUrl === undefined ? existing.landingUrl : input.landingUrl,
    name: input.name ?? existing.name,
    rampUpDays: input.rampUpDays ?? existing.rampUpDays,
    sendHour: input.sendHour ?? existing.sendHour,
    sendMinute: input.sendMinute ?? existing.sendMinute,
    steps: input.steps ?? existing.steps,
    timezone: input.timezone ?? existing.timezone,
  };
  await validateSequence(database, actor.workspaceId, candidate);
  const expectedVersion = input.expectedVersion ?? existing.version;
  if (expectedVersion !== existing.version) throw conflict("marketing_sequence_changed");
  const updated = await database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const row = await repo.updateSequenceRow(d, actor.workspaceId, sequenceId, existing.version, {
      dailyLimit: candidate.dailyLimit,
      description: candidate.description ?? null,
      eligibilityPipelineId: candidate.eligibilityPipelineId,
      eligibilityStageId: candidate.eligibilityStageId,
      emailAccountId: candidate.emailAccountId,
      entryWaitDays: candidate.entryWaitDays,
      initialDailyLimit: candidate.initialDailyLimit,
      landingUrl: candidate.landingUrl ?? null,
      name: candidate.name,
      rampUpDays: candidate.rampUpDays,
      sendHour: candidate.sendHour,
      sendMinute: candidate.sendMinute,
      timezone: candidate.timezone,
    });
    if (!row) throw conflict("marketing_sequence_changed");
    if (input.steps) await repo.replaceSequenceSteps(d, actor.workspaceId, sequenceId, input.steps.map((step) => ({
      dayOffset: step.dayOffset,
      enabled: step.enabled ?? true,
      sequenceId,
      stepNo: step.stepNo,
      templateId: step.templateId,
      utmCampaign: step.utmCampaign,
      utmContent: step.utmContent,
      workspaceId: actor.workspaceId,
    })));
    return row;
  });
  await audit(database, actor, "marketing_sequence.update", updated);
  return (await sequenceWithSteps(database, actor.workspaceId, sequenceId))!;
}

export async function activateMarketingSequence(database: typeof db, sequenceId: string, actor: Actor, expectedVersion?: number) {
  const sequence = await sequenceWithSteps(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.version !== (expectedVersion ?? sequence.version)) throw conflict("marketing_sequence_changed");
  await validateSequenceById(database, sequence);
  if (sequence.status === "active") return sequence;
  const updated = await repo.updateSequenceRow(database, actor.workspaceId, sequenceId, sequence.version, { operationStartedAt: sequence.operationStartedAt ?? new Date(), status: "active" });
  if (!updated) throw conflict("marketing_sequence_changed");
  await audit(database, actor, "marketing_sequence.activate", updated);
  return (await sequenceWithSteps(database, actor.workspaceId, sequenceId))!;
}

export async function pauseMarketingSequence(database: typeof db, sequenceId: string, actor: Actor, expectedVersion?: number) {
  const sequence = await repo.getSequence(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
  const updated = await repo.updateSequenceRow(database, actor.workspaceId, sequenceId, expectedVersion ?? sequence.version, { status: "paused" });
  if (!updated) throw conflict("marketing_sequence_changed");
  await audit(database, actor, "marketing_sequence.pause", updated);
  return (await sequenceWithSteps(database, actor.workspaceId, sequenceId))!;
}

export async function archiveMarketingSequence(database: typeof db, sequenceId: string, actor: Actor, expectedVersion?: number) {
  const sequence = await repo.getSequence(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  const updated = await repo.updateSequenceRow(database, actor.workspaceId, sequenceId, expectedVersion ?? sequence.version, { archivedAt: new Date(), status: "archived" });
  if (!updated) throw conflict("marketing_sequence_changed");
  await repo.cancelSequenceEnrollments(database, actor.workspaceId, sequenceId, "archived");
  await repo.cancelSequenceDeliveries(database, actor.workspaceId, sequenceId);
  await audit(database, actor, "marketing_sequence.archive", updated);
  return updated;
}

async function evaluationSignals(database: typeof db, sequence: SequenceRow, enrollment: { contactId: string; enteredAt: Date; leadId: string }): Promise<Evaluation> {
  const [lead] = await database.select().from(leads).where(and(eq(leads.id, enrollment.leadId), eq(leads.workspaceId, sequence.workspaceId), isNull(leads.archivedAt))).limit(1);
  if (!lead) return { eligible: false, reason: "stage_changed" };
  if (sequence.eligibilityPipelineId && lead.pipelineId !== sequence.eligibilityPipelineId) return { eligible: false, reason: "stage_changed" };
  if (sequence.eligibilityStageId && lead.stageId !== sequence.eligibilityStageId) return { eligible: false, reason: "stage_changed" };
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, enrollment.contactId), eq(contacts.workspaceId, sequence.workspaceId), isNull(contacts.archivedAt))).limit(1);
  const email = normalizeEmail(contact?.primaryEmail);
  if (!contact || !email) return { eligible: false, reason: "invalid" };
  if (await repo.findSuppression(database, sequence.workspaceId, "email", email)) return { eligible: false, reason: "suppressed" };
  const [preference] = await database.select().from(contactEmailPreferences).where(and(eq(contactEmailPreferences.workspaceId, sequence.workspaceId), eq(contactEmailPreferences.email, email), eq(contactEmailPreferences.marketingOptOut, true))).limit(1);
  if (preference) return { eligible: false, reason: "suppressed" };
  if (lead.lastServiceAt && lead.lastServiceAt >= enrollment.enteredAt) return { eligible: false, reason: "purchased" };
  const [completed] = await database.select({ id: crmServices.id }).from(crmServices).where(and(
    eq(crmServices.workspaceId, sequence.workspaceId),
    or(eq(crmServices.contactId, enrollment.contactId), eq(crmServices.leadId, enrollment.leadId)),
    eq(crmServices.status, "completed"),
    or(gte(crmServices.completedAt, enrollment.enteredAt), gte(crmServices.occurredAt, enrollment.enteredAt)),
  )).limit(1);
  if (completed) return { eligible: false, reason: "purchased" };
  const [paidInvoice] = await database.select({ id: erpInvoices.id }).from(erpInvoices).innerJoin(erpCustomers, eq(erpCustomers.id, erpInvoices.customerId)).where(and(
    eq(erpInvoices.workspaceId, sequence.workspaceId),
    isNull(erpInvoices.archivedAt),
    eq(erpInvoices.status, "paid"),
    or(
      gte(erpInvoices.paidAt, enrollment.enteredAt),
      and(isNull(erpInvoices.paidAt), gte(erpInvoices.updatedAt, enrollment.enteredAt)),
    ),
    or(
      eq(erpCustomers.crmContactId, enrollment.contactId),
      eq(sql`lower(${erpCustomers.primaryEmail})`, email),
      eq(sql`lower(${erpInvoices.billingEmail})`, email),
    ),
  )).limit(1);
  if (paidInvoice) return { eligible: false, reason: "purchased" };
  const [scheduled] = await database.select({ id: crmServices.id }).from(crmServices).where(and(
    eq(crmServices.workspaceId, sequence.workspaceId),
    or(eq(crmServices.contactId, enrollment.contactId), eq(crmServices.leadId, enrollment.leadId)),
    eq(crmServices.status, "scheduled"),
    gte(crmServices.scheduledAt, new Date()),
  )).limit(1);
  if (scheduled || (lead.nextServiceAt && lead.nextServiceAt > new Date())) return { eligible: false, reason: "scheduled" };
  const [emailReply] = await database.select({ id: emailMessages.id }).from(emailMessages).where(and(
    eq(emailMessages.workspaceId, sequence.workspaceId),
    eq(emailMessages.direction, "inbound"),
    or(eq(emailMessages.contactId, enrollment.contactId), eq(emailMessages.leadId, enrollment.leadId)),
    or(gte(emailMessages.receivedAt, enrollment.enteredAt), gte(emailMessages.createdAt, enrollment.enteredAt)),
  )).limit(1);
  if (emailReply) return { eligible: false, reason: "replied" };
  const [smsReply] = await database.select({ id: communicationMessages.id }).from(communicationMessages).where(and(
    eq(communicationMessages.workspaceId, sequence.workspaceId),
    eq(communicationMessages.direction, "inbound"),
    or(eq(communicationMessages.contactId, enrollment.contactId), eq(communicationMessages.leadId, enrollment.leadId)),
    or(gte(communicationMessages.receivedAt, enrollment.enteredAt), gte(communicationMessages.createdAt, enrollment.enteredAt)),
  )).limit(1);
  if (smsReply) return { eligible: false, reason: "replied" };
  return { eligible: true };
}

export async function enrollLeadInSequence(database: typeof db, sequenceId: string, input: { enteredAt?: string; idempotencyKey?: string; leadId: string }, actor: Actor) {
  if (actor.permissions && !actor.permissions.includes("email.sequences.send.workspace")) throw forbidden("permission_denied");
  const sequence = await sequenceWithSteps(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
  if (!sequence.emailAccountId || !sequence.eligibilityPipelineId || !sequence.eligibilityStageId) throw badRequest("marketing_sequence_incomplete");
  if (input.idempotencyKey) {
    const existing = await repo.findEnrollmentByIdempotencyKey(database, actor.workspaceId, input.idempotencyKey);
    if (existing) return existing;
  }
  const lead = await getLead(database, { leadId: input.leadId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId }, { includeHistory: false });
  if (lead.pipelineId !== sequence.eligibilityPipelineId || lead.stageId !== sequence.eligibilityStageId) throw badRequest("lead_not_eligible_for_sequence");
  const contact = lead.primaryContact;
  const email = normalizeEmail(contact?.email);
  if (!contact || !email) throw badRequest("sequence_contact_email_required");
  const enteredAt = input.enteredAt ? new Date(input.enteredAt) : new Date();
  if (Number.isNaN(enteredAt.getTime()) || enteredAt.getTime() > Date.now() + 5 * 60_000) throw badRequest("sequence_entered_at_invalid");
  const active = await repo.getActiveEnrollment(database, actor.workspaceId, sequenceId, contact.id, "default");
  if (active) throw conflict("marketing_sequence_already_enrolled");
  const [preference] = await database.select().from(contactEmailPreferences).where(and(eq(contactEmailPreferences.workspaceId, actor.workspaceId), eq(contactEmailPreferences.email, email), eq(contactEmailPreferences.marketingOptOut, true))).limit(1);
  if (preference || await repo.findSuppression(database, actor.workspaceId, "email", email)) throw badRequest("sequence_contact_suppressed");
  const [scheduledService] = await database.select({ id: crmServices.id }).from(crmServices).where(and(
    eq(crmServices.workspaceId, actor.workspaceId),
    or(eq(crmServices.contactId, contact.id), eq(crmServices.leadId, lead.id)),
    eq(crmServices.status, "scheduled"),
    gte(crmServices.scheduledAt, new Date()),
  )).limit(1);
  if (scheduledService || (lead.nextServiceAt && lead.nextServiceAt > new Date())) throw badRequest("sequence_contact_scheduled");
  const eligibleAt = addCalendarDaysAt(enteredAt, sequence.entryWaitDays, sequence.timezone, sequence.sendHour, sequence.sendMinute);
  const snapshots = await Promise.all(sequence.steps.filter((step) => step.enabled).map(async (step) => {
    const template = await getTemplate(database, step.templateId, actor.workspaceId);
    return { step, template };
  }));
  if (!snapshots.length) throw badRequest("marketing_sequence_steps_required");
  try {
    const result = await database.transaction(async (tx) => {
      const d = tx as unknown as typeof db;
      const enrollment = await repo.insertEnrollment(d, {
        contactId: contact.id,
        cycleKey: "default",
        eligibleAt,
        enteredAt,
        idempotencyKey: input.idempotencyKey,
        leadId: lead.id,
        originOpportunityId: lead.originOpportunityId,
        sequenceId,
        state: "active",
        workspaceId: actor.workspaceId,
      });
      const deliveries = await repo.insertDeliveries(d, snapshots.map(({ step, template }) => ({
        enrollmentId: enrollment.id,
        scheduledAt: addCalendarDaysAt(eligibleAt, step.dayOffset, sequence.timezone, sequence.sendHour, sequence.sendMinute),
        status: "scheduled",
        stepId: step.id,
        stepNo: step.stepNo,
        templateSnapshot: {
          htmlBody: sanitizeEmailHtml(template.htmlBody) ?? null,
          subject: template.subject,
          templateId: template.id,
          textBody: template.textBody ?? null,
        },
        unsubscribeToken: randomUUID(),
        workspaceId: actor.workspaceId,
      })));
      await event(d, { enrollmentId: enrollment.id, payload: { sequenceId, eligibleAt: eligibleAt.toISOString(), steps: deliveries.length }, type: "enrolled", workspaceId: actor.workspaceId });
      return { deliveries, enrollment };
    });
    await audit(database, actor, "marketing_enrollment.create", sequence, { enrollmentId: result.enrollment.id, leadId: lead.id });
    return result.enrollment;
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("marketing_sequence_already_enrolled");
    throw error;
  }
}

export async function cancelMarketingEnrollment(database: typeof db, enrollmentId: string, actor: Actor, reason = "manual") {
  if (actor.permissions && !actor.permissions.includes("email.sequences.send.workspace")) throw forbidden("permission_denied");
  const enrollment = await repo.getEnrollment(database, actor.workspaceId, enrollmentId);
  if (!enrollment) throw notFound("marketing_enrollment_not_found");
  if (enrollment.state !== "active") return enrollment;
  const updated = await repo.updateEnrollment(database, actor.workspaceId, enrollmentId, { exitReason: reason, state: reason === "suppressed" ? "suppressed" : "cancelled" });
  await repo.cancelPendingDeliveries(database, actor.workspaceId, enrollmentId);
  await event(database, { enrollmentId, payload: { reason }, type: "cancelled", workspaceId: actor.workspaceId });
  const sequence = await repo.getSequence(database, actor.workspaceId, enrollment.sequenceId);
  if (sequence) await audit(database, actor, "marketing_enrollment.cancel", sequence, { enrollmentId, reason });
  return updated ?? enrollment;
}

export async function cancelLeadSequenceEnrollment(database: typeof db, sequenceId: string, leadId: string, actor: Actor) {
  const enrollment = await repo.getEnrollmentByLead(database, actor.workspaceId, sequenceId, leadId);
  if (!enrollment) return null;
  return cancelMarketingEnrollment(database, enrollment.id, actor, "manual");
}

export async function previewMarketingSequence(database: typeof db, sequenceId: string, workspaceId: string, limit: number) {
  const sequence = await repo.getSequence(database, workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  const enrollments = await repo.activeEnrollmentsForSequence(database, workspaceId, sequenceId, limit);
  const rows = [];
  for (const enrollment of enrollments) {
    const [contact] = await database.select({ email: contacts.primaryEmail, fullName: contacts.fullName }).from(contacts).where(eq(contacts.id, enrollment.contactId)).limit(1);
    const evaluation = await evaluationSignals(database, sequence, enrollment);
    rows.push({ email: contact?.email ?? null, eligible: evaluation.eligible, enrollmentId: enrollment.id, enteredAt: enrollment.enteredAt, fullName: contact?.fullName ?? null, leadId: enrollment.leadId, reason: evaluation.reason ?? null });
  }
  return { rows, sequenceId };
}

async function cancelEnrollmentFromWorker(database: typeof db, sequence: SequenceRow, enrollmentId: string, reason: string) {
  await repo.updateEnrollment(database, sequence.workspaceId, enrollmentId, { exitReason: reason, state: reason === "suppressed" ? "suppressed" : "cancelled" });
  await repo.cancelPendingDeliveries(database, sequence.workspaceId, enrollmentId);
  await event(database, { enrollmentId, payload: { reason }, type: "cancelled", workspaceId: sequence.workspaceId });
}

async function completeEnrollmentIfDone(database: typeof db, sequence: SequenceRow, enrollmentId: string) {
  const [pending] = await database.select({ value: count() }).from(marketingSequenceDeliveries).where(and(
    eq(marketingSequenceDeliveries.workspaceId, sequence.workspaceId),
    eq(marketingSequenceDeliveries.enrollmentId, enrollmentId),
    inArray(marketingSequenceDeliveries.status, ["scheduled", "reserved", "sending"]),
  ));
  if (Number(pending?.value ?? 0) > 0) return;
  const enrollment = await repo.getEnrollment(database, sequence.workspaceId, enrollmentId);
  if (!enrollment || enrollment.state !== "active") return;
  await repo.updateEnrollment(database, sequence.workspaceId, enrollmentId, { state: "completed" });
  await event(database, { enrollmentId, type: "completed", workspaceId: sequence.workspaceId });
}

function renderSequenceContent(input: { baseUrl: string; delivery: { id: string; unsubscribeToken: string }; enrollment: { contactId: string; leadId: string }; sequence: SequenceRow; step: SequenceStepRow; template: { htmlBody: string | null; subject: string; textBody: string | null }; contact: { email: string; fullName: string | null } }) {
  const cta = (() => {
    if (!input.sequence.landingUrl) return null;
    const url = new URL(input.sequence.landingUrl);
    url.searchParams.set("utm_source", "scalyns");
    url.searchParams.set("utm_medium", "email");
    url.searchParams.set("utm_campaign", input.step.utmCampaign ?? "reengagement");
    url.searchParams.set("utm_content", input.step.utmContent ?? `email_${input.step.stepNo}`);
    return url.toString();
  })();
  const unsubscribeUrl = `${input.baseUrl.replace(/\/$/, "")}/marketing/unsubscribe/${input.delivery.unsubscribeToken}`;
  const subjectVariables = { contact: { email: input.contact.email, firstName: singleLine(input.contact.fullName?.split(" ")[0]), fullName: singleLine(input.contact.fullName) }, ctaUrl: cta, lead: { id: input.enrollment.leadId }, unsubscribeUrl, workspace: { id: input.sequence.workspaceId } };
  const htmlVariables = { contact: { email: escapeHtml(input.contact.email), firstName: escapeHtml(input.contact.fullName?.split(" ")[0]), fullName: escapeHtml(input.contact.fullName) }, ctaUrl: cta, lead: { id: input.enrollment.leadId }, unsubscribeUrl, workspace: { id: input.sequence.workspaceId } };
  const subject = renderTemplate(input.template.subject, subjectVariables);
  const text = renderTemplate(input.template.textBody ?? "", subjectVariables) || undefined;
  let html = renderTemplate(input.template.htmlBody ?? "", htmlVariables);
  html = html.replace(/href="(https?:\/\/[^"]+)"/g, (_match, url: string) => {
    if (url.includes("/marketing/track/") || url.includes("/marketing/unsubscribe/")) return `href="${url}"`;
    return `href="${input.baseUrl.replace(/\/$/, "")}/marketing/track/click/${input.delivery.unsubscribeToken}?url=${encodeURIComponent(url)}"`;
  });
  html = appendTrackingPixel(html, `${input.baseUrl.replace(/\/$/, "")}/marketing/track/open/${input.delivery.unsubscribeToken}`);
  return { html, subject, text };
}

async function processClaimedDelivery(database: typeof db, input: { baseUrl: string; delivery: typeof marketingSequenceDeliveries.$inferSelect }) {
  const { delivery } = input;
  const enrollment = await repo.getEnrollment(database, delivery.workspaceId, delivery.enrollmentId);
  if (!enrollment || enrollment.state !== "active") {
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "cancelled", updatedAt: new Date() });
    return "cancelled";
  }
  const sequence = await repo.getSequence(database, delivery.workspaceId, enrollment.sequenceId);
  if (!sequence) {
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "cancelled", updatedAt: new Date() });
    return "cancelled";
  }
  if (sequence.status !== "active") {
    const next = nextLocalDayAt(new Date(), sequence.timezone, sequence.sendHour, sequence.sendMinute);
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, scheduledAt: next, status: "scheduled", updatedAt: new Date() });
    await event(database, { deliveryId: delivery.id, enrollmentId: enrollment.id, type: "deferred", workspaceId: delivery.workspaceId });
    return "deferred";
  }
  const evaluation = await evaluationSignals(database, sequence, enrollment);
  if (!evaluation.eligible) {
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "cancelled", updatedAt: new Date() });
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, evaluation.reason ?? "cancelled");
    return "cancelled";
  }
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, enrollment.contactId), eq(contacts.workspaceId, delivery.workspaceId), isNull(contacts.archivedAt))).limit(1);
  const email = normalizeEmail(contact?.primaryEmail);
  if (!contact || !email) {
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "invalid");
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "cancelled", updatedAt: new Date() });
    return "cancelled";
  }
  const day = dayKey(new Date(), sequence.timezone);
  const limit = sequenceBudgetLimit(sequence, new Date());
  const budget = await repo.reserveBudget(database, { channel: "email", day, limit, timezone: sequence.timezone, workspaceId: delivery.workspaceId });
  if (!budget) {
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, scheduledAt: nextLocalDayAt(new Date(), sequence.timezone, sequence.sendHour, sequence.sendMinute), status: "scheduled", updatedAt: new Date() });
    await event(database, { deliveryId: delivery.id, enrollmentId: enrollment.id, payload: { day, limit }, type: "deferred", workspaceId: delivery.workspaceId });
    return "deferred";
  }
  const steps = await repo.getSequenceSteps(database, delivery.workspaceId, enrollment.sequenceId);
  const step = steps.find((entry) => entry.id === delivery.stepId);
  if (!step) {
    await repo.releaseBudget(database, delivery.workspaceId, "email", day, sequence.timezone);
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "failed");
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "failed", errorCode: "sequence_step_missing", updatedAt: new Date() });
    return "failed";
  }
  const account = await getAccount(database, sequence.emailAccountId ?? "", delivery.workspaceId).catch(() => null);
  const smtp = account ? smtpConfig(account) : null;
  if (!account || !smtp) {
    await repo.releaseBudget(database, delivery.workspaceId, "email", day, sequence.timezone);
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "failed");
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, status: "failed", errorCode: "sequence_email_account_unavailable", updatedAt: new Date() });
    return "failed";
  }
  let content: ReturnType<typeof renderSequenceContent>;
  try {
    content = renderSequenceContent({ baseUrl: input.baseUrl, contact: { email, fullName: contact.fullName ?? null }, delivery: { id: delivery.id, unsubscribeToken: delivery.unsubscribeToken }, enrollment: { contactId: enrollment.contactId, leadId: enrollment.leadId }, sequence, step, template: delivery.templateSnapshot });
    await requireExternalDelivery(database, delivery.workspaceId);
  } catch (error) {
    await repo.releaseBudget(database, delivery.workspaceId, "email", day, sequence.timezone);
    const message = error instanceof Error ? error.message : "sequence_render_failed";
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { errorCode: "sequence_pre_send_failed", errorMessage: message, leaseToken: null, leaseUntil: null, status: "failed" });
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "failed");
    return "failed";
  }
  await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { effectStarted: true });
  try {
    const result = await sendSmtpEmail(smtp, {
      from: { email: account.email, name: account.displayName ?? undefined },
      headers: { "List-Unsubscribe": `<${input.baseUrl.replace(/\/$/, "")}/marketing/unsubscribe/${delivery.unsubscribeToken}>`, "X-Scalyns-Sequence-Delivery-Id": delivery.id },
      html: content.html,
      replyTo: account.replyTo ?? undefined,
      subject: content.subject,
      text: content.text,
      to: [{ email, name: contact.fullName ?? undefined }],
    });
    const sentAt = new Date();
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { leaseToken: null, leaseUntil: null, providerMessageId: messageIdFromPostal({ message_id: result.messageId }), sentAt, status: "sent" });
    await repo.consumeBudget(database, delivery.workspaceId, "email", day, sequence.timezone);
    await event(database, { deliveryId: delivery.id, enrollmentId: enrollment.id, payload: { providerMessageId: result.messageId }, type: "sent", workspaceId: delivery.workspaceId });
    await completeEnrollmentIfDone(database, sequence, enrollment.id);
    return "sent";
  } catch (error) {
    await repo.releaseBudget(database, delivery.workspaceId, "email", day, sequence.timezone);
    const message = error instanceof Error ? error.message : "sequence_send_failed";
    await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { errorCode: "sequence_send_failed", errorMessage: message, leaseToken: null, leaseUntil: null, status: "unknown" });
    await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "failed");
    await event(database, { deliveryId: delivery.id, enrollmentId: enrollment.id, payload: { error: message }, type: "failed", workspaceId: delivery.workspaceId });
    return "unknown";
  }
}

export async function processMarketingSequenceQueue(database: typeof db, input: { baseUrl: string; limit?: number }) {
  await database.update(marketingSequenceDeliveries).set({ errorCode: "sequence_interrupted", leaseToken: null, leaseUntil: null, status: "unknown", updatedAt: new Date() }).where(and(
    eq(marketingSequenceDeliveries.status, "sending"),
    lte(marketingSequenceDeliveries.leaseUntil, new Date()),
  ));
  const due = await repo.listDueDeliveries(database, input.limit ?? 50);
  let sent = 0, failed = 0, deferred = 0, cancelled = 0;
  for (const candidate of due) {
    const claimed = await repo.claimDelivery(database, candidate.id, randomUUID(), leaseMs);
    if (!claimed) continue;
    const result = await processClaimedDelivery(database, { baseUrl: input.baseUrl, delivery: claimed });
    if (result === "sent") sent += 1;
    else if (result === "failed" || result === "unknown") failed += 1;
    else if (result === "deferred") deferred += 1;
    else cancelled += 1;
  }
  return { cancelled, deferred, failed, processed: sent + failed + deferred + cancelled, sent };
}

export async function handleMarketingOpen(database: typeof db, token: string) {
  const delivery = await repo.getDeliveryByToken(database, token);
  if (!delivery) return;
  if (!delivery.openedAt) await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { openedAt: new Date() });
  await event(database, { deliveryId: delivery.id, enrollmentId: delivery.enrollmentId, type: "opened", workspaceId: delivery.workspaceId });
}

export async function handleMarketingClick(database: typeof db, token: string, target: string) {
  const delivery = await repo.getDeliveryByToken(database, token);
  if (!delivery) return null;
  const enrollment = await repo.getEnrollment(database, delivery.workspaceId, delivery.enrollmentId);
  if (!enrollment) return null;
  const sequence = await repo.getSequence(database, delivery.workspaceId, enrollment.sequenceId);
  if (!sequence) return null;
  let url: URL;
  try { url = new URL(target); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (sequence.landingUrl) {
    const landing = new URL(sequence.landingUrl);
    if (url.origin !== landing.origin) return null;
  }
  if (!delivery.clickedAt) await repo.updateDelivery(database, delivery.workspaceId, delivery.id, { clickedAt: new Date() });
  await event(database, { deliveryId: delivery.id, enrollmentId: delivery.enrollmentId, payload: { url: url.toString() }, type: "clicked", workspaceId: delivery.workspaceId });
  return url.toString();
}

export async function handleMarketingUnsubscribe(database: typeof db, token: string) {
  const delivery = await repo.getDeliveryByToken(database, token);
  if (!delivery) return false;
  const enrollment = await repo.getEnrollment(database, delivery.workspaceId, delivery.enrollmentId);
  const [contact] = enrollment ? await database.select({ email: contacts.primaryEmail }).from(contacts).where(eq(contacts.id, enrollment.contactId)).limit(1) : [];
  if (contact?.email) await repo.insertSuppression(database, { address: normalizeEmail(contact.email), channel: "email", reason: "opt_out", source: "sequence_unsubscribe", workspaceId: delivery.workspaceId });
  const sequence = enrollment ? await repo.getSequence(database, delivery.workspaceId, enrollment.sequenceId) : undefined;
  if (enrollment && sequence) await cancelEnrollmentFromWorker(database, sequence, enrollment.id, "unsubscribed");
  await event(database, { deliveryId: delivery.id, enrollmentId: delivery.enrollmentId, type: "unsubscribed", workspaceId: delivery.workspaceId });
  return true;
}

export async function handleMarketingPostalEvent(database: typeof db, payload: Record<string, unknown>) {
  const message = postalMessage(payload);
  const providerMessageId = messageIdFromPostal(message);
  if (!providerMessageId) return { matched: false };
  const matches = await database.select().from(marketingSequenceDeliveries).where(eq(marketingSequenceDeliveries.providerMessageId, providerMessageId)).limit(2);
  if (matches.length !== 1) return { matched: false };
  const delivery = matches[0]!;
  const type = postalEventType(payload);
  const occurredAt = postalTimestamp(payload);
  const patch: Partial<typeof marketingSequenceDeliveries.$inferInsert> = { updatedAt: new Date() };
  if (type === "campaign.recipient.delivered") patch.deliveredAt = delivery.deliveredAt ?? occurredAt;
  if (type === "campaign.recipient.bounced") patch.bouncedAt = occurredAt;
  if (type === "campaign.recipient.complained") patch.complainedAt = occurredAt;
  if (type === "campaign.recipient.opened") patch.openedAt = delivery.openedAt ?? occurredAt;
  if (type === "campaign.recipient.clicked") patch.clickedAt = delivery.clickedAt ?? occurredAt;
  await repo.updateDelivery(database, delivery.workspaceId, delivery.id, patch);
  await event(database, { deliveryId: delivery.id, enrollmentId: delivery.enrollmentId, payload: { type }, type: type.replace("campaign.recipient.", ""), workspaceId: delivery.workspaceId });
  if (type === "campaign.recipient.bounced" || type === "campaign.recipient.complained") {
    const enrollment = await repo.getEnrollment(database, delivery.workspaceId, delivery.enrollmentId);
    const [contact] = enrollment ? await database.select({ email: contacts.primaryEmail }).from(contacts).where(eq(contacts.id, enrollment.contactId)).limit(1) : [];
    if (contact?.email) await repo.insertSuppression(database, { address: normalizeEmail(contact.email), channel: "email", reason: type.endsWith("bounced") ? "bounced" : "complained", source: "postal", workspaceId: delivery.workspaceId });
    const sequence = enrollment ? await repo.getSequence(database, delivery.workspaceId, enrollment.sequenceId) : undefined;
    if (enrollment && sequence) await cancelEnrollmentFromWorker(database, sequence, enrollment.id, type.endsWith("bounced") ? "bounced" : "complained");
  }
  return { matched: true, deliveryId: delivery.id, type };
}

export async function listMarketingSuppressions(database: typeof db, workspaceId: string) {
  return repo.listSuppressions(database, workspaceId);
}

export async function createMarketingSuppression(database: typeof db, input: { address: string; channel: "email" | "sms" | "all"; reason: "opt_out" | "dnc" | "invalid" | "bounced" | "complained" | "manual"; source?: string }, actor: Actor) {
  return repo.insertSuppression(database, { address: input.address.trim().toLowerCase(), channel: input.channel, createdByMembershipId: actor.membershipId, reason: input.reason, source: input.source, workspaceId: actor.workspaceId });
}

export async function deleteMarketingSuppression(database: typeof db, id: string, actor: Actor) {
  return repo.deleteSuppression(database, actor.workspaceId, id);
}

export async function listMarketingBudgets(database: typeof db, workspaceId: string, input: { channel: string; day?: string; timezone?: string }) {
  return repo.listBudgets(database, workspaceId, input);
}
export async function listMarketingSequenceDeliveries(database: typeof db, sequenceId: string, workspaceId: string, input: { limit: number; status?: string }) {
  return repo.listSequenceDeliveries(database, workspaceId, sequenceId, input);
}

async function checkEnrollmentCandidate(database: typeof db, sequence: SequenceRow, leadId: string, actor: Actor, enteredAt: Date) {
  const lead = await getLead(database, { leadId, membershipId: actor.membershipId, scope: "workspace", workspaceId: actor.workspaceId }, { includeHistory: false });
  if (sequence.eligibilityPipelineId && lead.pipelineId !== sequence.eligibilityPipelineId) return { eligible: false, reason: "stage_changed" };
  if (sequence.eligibilityStageId && lead.stageId !== sequence.eligibilityStageId) return { eligible: false, reason: "stage_changed" };
  const contact = lead.primaryContact;
  if (!contact || !normalizeEmail(contact.email)) return { eligible: false, reason: "invalid" };
  const active = await repo.getActiveEnrollment(database, actor.workspaceId, sequence.id, contact.id, "default");
  if (active) return { eligible: false, reason: "already_enrolled" };
  const evaluation = await evaluationSignals(database, sequence, { contactId: contact.id, enteredAt, leadId: lead.id });
  return evaluation;
}

export async function importMarketingEnrollments(database: typeof db, sequenceId: string, input: { dryRun: boolean; enteredAt?: string; leadIds: string[] }, actor: Actor) {
  if (actor.permissions && !actor.permissions.includes("email.sequences.send.workspace")) throw forbidden("permission_denied");
  const sequence = await sequenceWithSteps(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
  const enteredAt = input.enteredAt ? new Date(input.enteredAt) : new Date();
  if (Number.isNaN(enteredAt.getTime()) || enteredAt.getTime() > Date.now() + 5 * 60_000) throw badRequest("sequence_entered_at_invalid");
  const results = [];
  for (const leadId of [...new Set(input.leadIds)].slice(0, 100)) {
    try {
      const candidate = await checkEnrollmentCandidate(database, sequence, leadId, actor, enteredAt);
      if (!candidate.eligible) {
        results.push({ eligible: false, leadId, reason: candidate.reason ?? "excluded" });
        continue;
      }
      if (input.dryRun) {
        results.push({ eligible: true, leadId, reason: null });
        continue;
      }
      const enrollment = await enrollLeadInSequence(database, sequenceId, { enteredAt: enteredAt.toISOString(), leadId }, actor);
      results.push({ eligible: true, enrollmentId: enrollment.id, leadId, reason: null });
    } catch (error) {
      results.push({ eligible: false, leadId, reason: error instanceof Error ? error.message : "failed" });
    }
  }
  return { dryRun: input.dryRun, results, sequenceId };
}

export async function retryMarketingDelivery(database: typeof db, deliveryId: string, actor: Actor) {
  if (actor.permissions && !actor.permissions.includes("email.sequences.send.workspace")) throw forbidden("permission_denied");
  const delivery = await repo.getDelivery(database, actor.workspaceId, deliveryId);
  if (!delivery) throw notFound("marketing_delivery_not_found");
  if (!["unknown", "failed"].includes(delivery.status)) throw conflict("marketing_delivery_not_retryable");
  const enrollment = await repo.getEnrollment(database, actor.workspaceId, delivery.enrollmentId);
  if (!enrollment) throw notFound("marketing_enrollment_not_found");
  const sequence = await repo.getSequence(database, actor.workspaceId, enrollment.sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
  const deliveries = await repo.listEnrollmentDeliveriesForRetry(database, actor.workspaceId, enrollment.id);
  const failed = deliveries.find((row) => row.id === delivery.id);
  if (!failed) throw notFound("marketing_delivery_not_found");
  await database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    for (const row of deliveries) {
      if (row.id === delivery.id || (row.stepNo > failed.stepNo && row.status === "cancelled")) {
        await repo.updateDelivery(d, actor.workspaceId, row.id, {
          attempt: 0,
          effectStarted: false,
          errorCode: null,
          errorMessage: null,
          leaseToken: null,
          leaseUntil: null,
          scheduledAt: row.id === delivery.id ? new Date() : row.scheduledAt,
          status: "scheduled",
        });
      }
    }
    await repo.updateEnrollment(d, actor.workspaceId, enrollment.id, { exitReason: null, state: "active" });
    await event(d, { deliveryId: delivery.id, enrollmentId: enrollment.id, payload: { retriedByMembershipId: actor.membershipId }, type: "retry_requested", workspaceId: actor.workspaceId });
  });
  await audit(database, actor, "marketing_delivery.retry", sequence, { deliveryId: delivery.id, enrollmentId: enrollment.id });
  return repo.getDelivery(database, actor.workspaceId, delivery.id);
}
export async function moveStageLeadsIntoSequence(database: typeof db, sequenceId: string, input: { dryRun: boolean; limit: number; sourcePipelineId: string; sourceStageId: string; targetPipelineId: string; targetStageId: string }, actor: Actor) {
  if (actor.permissions && (!actor.permissions.includes("email.sequences.send.workspace") || !actor.permissions.includes("leads.move.workspace"))) throw forbidden("permission_denied");
  const sequence = await sequenceWithSteps(database, actor.workspaceId, sequenceId);
  if (!sequence) throw notFound("marketing_sequence_not_found");
  if (sequence.status !== "active") throw conflict("marketing_sequence_not_active");
  const sourceStage = await findStageById(database, actor.workspaceId, input.sourceStageId);
  const targetStage = await findStageById(database, actor.workspaceId, input.targetStageId);
  if (!sourceStage || sourceStage.pipelineId !== input.sourcePipelineId) throw notFound("source_stage_not_found");
  if (!targetStage || targetStage.pipelineId !== input.targetPipelineId) throw notFound("target_stage_not_found");
  if (sourceStage.id === targetStage.id) throw badRequest("marketing_bulk_target_same_stage");
  const batchId = randomUUID();
  const candidates = await database.select({ id: leads.id, stageEnteredAt: leads.stageEnteredAt, title: leads.title }).from(leads).where(and(
    eq(leads.workspaceId, actor.workspaceId),
    eq(leads.pipelineId, input.sourcePipelineId),
    eq(leads.stageId, input.sourceStageId),
    isNull(leads.archivedAt),
  )).orderBy(asc(leads.stageEnteredAt)).limit(input.limit);
  const now = new Date();
  if (input.dryRun) {
    return {
      batchId,
      dryRun: true,
      source: { pipelineId: input.sourcePipelineId, stageId: input.sourceStageId },
      target: { pipelineId: input.targetPipelineId, stageId: input.targetStageId },
      total: candidates.length,
      candidates: candidates.map((lead) => ({ daysInSourceStage: Math.floor((now.getTime() - lead.stageEnteredAt.getTime()) / 86_400_000), leadId: lead.id, stageEnteredAt: lead.stageEnteredAt, title: lead.title })),
    };
  }
  const results = [] as Array<{ enrolled: boolean; leadId: string; moved: boolean; reason: string | null }>;
  for (const lead of candidates) {
    let moved = false;
    try {
      await moveLead(database, lead.id, { pipelineId: input.targetPipelineId, stageId: input.targetStageId }, { ...actor, scope: "workspace" }, {
        emitAutomationEvents: false,
        runPostMoveEffects: false,
        auditMetadata: { bulkMoveBatchId: batchId, sourceStageId: input.sourceStageId, targetStageId: input.targetStageId },
      });
      moved = true;
      await enrollLeadInSequence(database, sequenceId, { enteredAt: lead.stageEnteredAt.toISOString(), leadId: lead.id }, actor);
      results.push({ enrolled: true, leadId: lead.id, moved, reason: null });
    } catch (error) {
      results.push({ enrolled: false, leadId: lead.id, moved, reason: error instanceof Error ? error.message : "failed" });
    }
  }
  await audit(database, actor, "marketing_sequence.bulk_move_enroll", sequence, {
    batchId,
    failed: results.filter((row) => !row.enrolled).length,
    moved: results.filter((row) => row.moved).length,
    sourceStageId: input.sourceStageId,
    targetStageId: input.targetStageId,
    total: candidates.length,
  });
  return {
    batchId,
    dryRun: false,
    source: { pipelineId: input.sourcePipelineId, stageId: input.sourceStageId },
    target: { pipelineId: input.targetPipelineId, stageId: input.targetStageId },
    total: candidates.length,
    moved: results.filter((row) => row.moved).length,
    enrolled: results.filter((row) => row.enrolled).length,
    results,
  };
}
