import {
  connectorConfigs,
  contacts,
  jobberClients,
  jobberCrmLinks,
  jobberCrmOperations,
  jobberJobs,
  jobberRequests,
  leadContactLinks,
  leads,
  pipelineStages,
  pipelines,
  workspaceMemberships,
  type db,
} from "@scalyns/db";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { createContact } from "../contacts/contacts.service.js";
import { createLead, updateLead } from "../pipelines/pipeline.service.js";
import { assertIntegrationUse, hasIntegrationGrant } from "../integrations/integration.policy.js";
import type { IntegrationExecution } from "../integrations/integration.execution.js";
import { jobberTransaction, reconcileJobberClient, reconcileJobberJob, isCancelledJobberJob, isCompletedJobberJob } from "./jobber-reconciliation.service.js";
import { phoneMatchKey, phoneMatchKeySql } from "../../shared/phone.js";
import { conflict } from "../../shared/http/errors.js";

type JobberConfig = typeof connectorConfigs.$inferSelect;
type IntegrationActor = { membershipId: string; userId: string; workspaceId: string };
type ProjectionSummary = { ambiguous: number; contactsCreated: number; failed: number; jobsWon: number; leadsCreated: number; skipped: number };

export async function projectJobberToCrm(database: typeof db, config: JobberConfig, execution?: IntegrationExecution): Promise<ProjectionSummary> {
  const summary: ProjectionSummary = { ambiguous: 0, contactsCreated: 0, failed: 0, jobsWon: 0, leadsCreated: 0, skipped: 0 };
  const options = automationOptions(config.config);
  if (!options.enabled || !await hasIntegrationGrant(database, config.workspaceId, config.id, "jobber.project")) return summary;
  await assertIntegrationUse(database, config.workspaceId, config.id, "jobber.project");

  const actor = await resolveIntegrationActor(database, config.workspaceId, options.ownerMembershipId);
  if (!actor) throw new Error("jobber_automation_owner_required");
  const target = await resolvePipelineTarget(database, config.workspaceId, options.pipelineId, options.initialStageId, options.wonStageId, options.scheduledStageId, options.completedStageId);

  const requestRows = await database.select().from(jobberRequests).where(and(eq(jobberRequests.workspaceId, config.workspaceId), eq(jobberRequests.connectorConfigId, config.id))).orderBy(asc(jobberRequests.jobberCreatedAt)).limit(2_000);
  for (const request of requestRows) {
    if (!options.createLeadsFromRequests) continue;
    await assertIntegrationUse(database, config.workspaceId, config.id, "jobber.project");
    try {
      const result = execution ? await execution.effect((database) => projectRequest(database, config, request, actor, target, options.currency)) : await projectRequest(database, config, request, actor, target, options.currency);
      summary.contactsCreated += result.contactCreated ? 1 : 0;
      summary.leadsCreated += result.leadCreated ? 1 : 0;
      summary.skipped += result.skipped ? 1 : 0;
    } catch (error) {
      if (execution) throw error;
      summary.failed += 1;
      await recordOperation(database, config, "request", request.jobberId, "create_lead", "failed", { error: errorMessage(error) });
    }
  }

  const jobRows = await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, config.workspaceId), eq(jobberJobs.connectorConfigId, config.id))).orderBy(asc(jobberJobs.jobberCreatedAt)).limit(2_000);
  for (const job of jobRows) {
    if (!options.markWonFromJobs) continue;
    await assertIntegrationUse(database, config.workspaceId, config.id, "jobber.project");
    try {
      const result = execution ? await execution.effect((database) => projectJob(database, config, job, actor)) : await projectJob(database, config, job, actor);
      summary.ambiguous += result.ambiguous ? 1 : 0;
      summary.contactsCreated += result.contactCreated ? 1 : 0;
      summary.jobsWon += result.won ? 1 : 0;
      summary.leadsCreated += result.leadCreated ? 1 : 0;
      summary.skipped += result.skipped ? 1 : 0;
    } catch (error) {
      if (execution) throw error;
      summary.failed += 1;
      await recordOperation(database, config, "job", job.jobberId, "mark_won", "failed", { error: errorMessage(error) });
    }
  }

  return summary;
}

async function projectRequest(database: typeof db, config: JobberConfig, request: typeof jobberRequests.$inferSelect, actor: IntegrationActor, target: { completedStageId?: string; initialStageId: string; pipelineId: string; scheduledStageId?: string; wonStageId: string }, currency: string) {
  return jobberTransaction(database, config.id, actor, (database, current) => projectRequestUnlocked(database, current, request, actor, target, currency));
}

async function projectRequestUnlocked(database: typeof db, config: JobberConfig, request: typeof jobberRequests.$inferSelect, actor: IntegrationActor, target: { completedStageId?: string; initialStageId: string; pipelineId: string; scheduledStageId?: string; wonStageId: string }, currency: string) {
  const existingLeadId = await linkedCrmId(database, config.id, "request", request.jobberId, "lead");
  if (existingLeadId) return { contactCreated: false, leadCreated: false, skipped: true };

  const contactResult = await resolveOrCreateContact(database, config, {
    clientJobberId: request.clientJobberId,
    email: request.email,
    externalCreatedAt: request.jobberCreatedAt,
    jobberEntity: "request",
    jobberId: request.jobberId,
    name: request.contactName || request.clientName,
    phone: request.phone,
  }, actor);

  // A contact may be linked to the card without being its primary contact. Reuse that
  // operational card rather than creating a second Sales opportunity for the same person.
  const linkedLeadIds = contactResult.contactId
    ? (await database.select({ leadId: leadContactLinks.leadId }).from(leadContactLinks).where(eq(leadContactLinks.contactId, contactResult.contactId))).map((link) => link.leadId)
    : [];
  const candidates = request.clientJobberId || contactResult.contactId ? await database.select().from(leads).where(and(
    eq(leads.workspaceId, config.workspaceId),
    eq(leads.pipelineId, target.pipelineId),
    isNull(leads.archivedAt),
    or(
      request.clientJobberId ? sql`${leads.customFields}->>'jobberClientId' = ${request.clientJobberId}` : undefined,
      contactResult.contactId ? eq(leads.primaryContactId, contactResult.contactId) : undefined,
      linkedLeadIds.length ? inArray(leads.id, linkedLeadIds) : undefined,
    ),
  )) : [];
  const open = candidates.filter((lead) => lead.status === "open");
  const eligible = open.length ? open : candidates.filter((lead) => lead.status === "won");
  if (eligible.length > 1) throw conflict("jobber_lead_match_ambiguous");
  if (eligible[0]) {
    const lead = eligible[0];
    await updateLead(database, lead.id, { customFields: { ...lead.customFields, jobberClientId: request.clientJobberId, jobberLatestRequestId: request.jobberId, jobberRequestIds: [...new Set([...(Array.isArray(lead.customFields.jobberRequestIds) ? lead.customFields.jobberRequestIds : []), request.jobberId])] } }, { ...actor, scope: "workspace" });
    await upsertLink(database, config, "request", request.jobberId, "lead", lead.id, "automation");
    await recordOperation(database, config, "request", request.jobberId, "create_lead", "succeeded", { crmEntity: "lead", crmId: lead.id, reused: true });
    return { contactCreated: contactResult.created, leadCreated: false, skipped: true };
  }

  const clientJobs = request.clientJobberId ? await database.select().from(jobberJobs).where(and(eq(jobberJobs.workspaceId, config.workspaceId), eq(jobberJobs.connectorConfigId, config.id), eq(jobberJobs.clientJobberId, request.clientJobberId))) : [];
  const activeJobs = clientJobs.filter((job) => !isCancelledJobberJob(job)).sort((a, b) => (a.startAt?.getTime() ?? a.jobberCreatedAt?.getTime() ?? 0) - (b.startAt?.getTime() ?? b.jobberCreatedAt?.getTime() ?? 0));
  const completedJob = activeJobs.find((job) => isCompletedJobberJob(job));
  const scheduledJob = activeJobs.find((job) => job.startAt && !isCompletedJobberJob(job)) ?? activeJobs.find((job) => job.startAt);
  const scheduledAt = scheduledJob?.startAt ?? undefined;
  const requestStageId = completedJob && target.completedStageId ? target.completedStageId : scheduledAt && target.scheduledStageId ? target.scheduledStageId : target.initialStageId;
  const occurredAt = plausibleExternalDate(request.jobberCreatedAt);
  const created = await createLead(database, {
    contactLinks: contactResult.contactId ? [{ contactId: contactResult.contactId, role: "primary" }] : [],
    customFields: {
      jobberClientId: request.clientJobberId,
      jobberRequestId: request.jobberId,
       jobberRequestStatus: request.requestStatus,
       jobberCreatedAt: request.jobberCreatedAt?.toISOString(),
       jobberUpdatedAt: request.jobberUpdatedAt?.toISOString(),
       jobberRequestCreatedAt: request.jobberCreatedAt?.toISOString(),
       jobberRequestUpdatedAt: request.jobberUpdatedAt?.toISOString(),
       jobberWebUri: request.jobberWebUri,
    },
    description: `Created automatically from Jobber request.\n\nClient: ${request.clientName ?? "-"}\nStatus: ${request.requestStatus ?? "-"}\nJobber ID: ${request.jobberId}`,
    ownerMembershipId: actor.membershipId,
    pipelineId: target.pipelineId,
    primaryContactId: contactResult.contactId,
    source: request.source || "Jobber",
    stageId: requestStageId,
    scheduledAt: scheduledAt?.toISOString(),
    tags: ["source:jobber", "jobber:request"],
    title: request.title || request.contactName || request.clientName || "Jobber request",
    valueCurrency: currency,
  }, actor, {
    auditMetadata: integrationMetadata(config.id, "request", request.jobberId, occurredAt),
    createdAt: occurredAt,
    acquiredAt: occurredAt ?? null, acquisitionDateSource: "jobber_request_created_at",
  });

  await upsertLink(database, config, "request", request.jobberId, "lead", created.lead.id, "automation");
  if (contactResult.contactId) await upsertLink(database, config, "request", request.jobberId, "contact", contactResult.contactId, "automation");
  await recordOperation(database, config, "request", request.jobberId, "create_lead", "succeeded", { crmEntity: "lead", crmId: created.lead.id });
  return { contactCreated: contactResult.created, leadCreated: true, skipped: false };
}

async function projectJob(database: typeof db, config: JobberConfig, job: typeof jobberJobs.$inferSelect, actor: IntegrationActor) {
  try {
    const result = await reconcileJobberJob(database, config.id, job.jobberId, actor, { source: "automation" });
    return { ambiguous: false, contactCreated: result.contactCreated, leadCreated: result.created, skipped: !result.created && result.previousStatus === "won", won: result.status === "won" && (result.created || result.previousStatus !== "won") };
  } catch (error) {
    if (!(error instanceof Error) || !error.message.endsWith("_ambiguous")) throw error;
    await recordOperation(database, config, "job", job.jobberId, "mark_won", "ambiguous", { reason: error.message });
    return { ambiguous: true, contactCreated: false, leadCreated: false, skipped: false, won: false };
  }
}

async function resolveOrCreateContact(database: typeof db, config: JobberConfig, input: { clientJobberId: string | null; email?: string | null; externalCreatedAt?: Date | null; jobberEntity: string; jobberId: string; name?: string | null; phone?: string | null }, actor: IntegrationActor) {
  if (input.clientJobberId && await loadClient(database, config, input.clientJobberId)) {
    const result = await reconcileJobberClient(database, config.id, input.clientJobberId, actor);
    return { contactId: result.contactId, created: result.created };
  }
  if (input.clientJobberId) {
    const linked = await linkedCrmId(database, config.id, "client", input.clientJobberId, "contact");
    if (linked) return { contactId: linked, created: false };
  }

  const normalizedPhone = phoneMatchKey(input.phone);
  const matches = input.email || normalizedPhone
    ? await database.select().from(contacts).where(and(
      eq(contacts.workspaceId, config.workspaceId),
      isNull(contacts.archivedAt),
      or(
        input.email ? sql`lower(${contacts.primaryEmail}) = ${input.email.toLowerCase().trim()}` : undefined,
        normalizedPhone ? sql`${phoneMatchKeySql(contacts.primaryPhone)} = ${normalizedPhone}` : undefined,
      ),
    )).limit(2)
    : [];
  if (matches.length === 1) {
    if (input.clientJobberId) await upsertLink(database, config, "client", input.clientJobberId, "contact", matches[0]!.id, "matched");
    return { contactId: matches[0]!.id, created: false };
  }
  if (matches.length > 1 || (!input.email && !normalizedPhone)) return { contactId: undefined, created: false };

  const name = input.name?.trim() || input.email || input.phone || "Jobber client";
  const created = await createContact(database, {
    addresses: [],
    customFields: { jobberClientId: input.clientJobberId, jobberCreatedAt: input.externalCreatedAt?.toISOString(), jobberSourceEntity: input.jobberEntity, jobberSourceId: input.jobberId },
    emails: input.email ? [{ email: input.email, isPrimary: true, label: "jobber" }] : [],
    firstName: splitName(name).firstName,
    forced: true,
    fullName: name,
    lastName: splitName(name).lastName,
    ownerMembershipId: actor.membershipId,
    phones: input.phone ? [{ isPrimary: true, label: "jobber", phone: input.phone }] : [],
    primaryEmail: input.email || undefined,
    primaryPhone: input.phone || undefined,
    tags: ["source:jobber"],
    type: "person",
  }, actor, {
    auditMetadata: integrationMetadata(config.id, input.jobberEntity, input.jobberId, plausibleExternalDate(input.externalCreatedAt)),
    createdAt: plausibleExternalDate(input.externalCreatedAt),
  });
  const contact = "contact" in created ? created.contact : undefined;
  if (!contact) return { contactId: undefined, created: false };
  if (input.clientJobberId) await upsertLink(database, config, "client", input.clientJobberId, "contact", contact.id, "automation");
  return { contactId: contact.id, created: true };
}

async function resolveIntegrationActor(database: typeof db, workspaceId: string, configuredMembershipId?: string) {
  const conditions = [eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)];
  if (configuredMembershipId) conditions.push(eq(workspaceMemberships.id, configuredMembershipId));
  const [membership] = await database.select().from(workspaceMemberships).where(and(...conditions)).orderBy(asc(workspaceMemberships.createdAt)).limit(1);
  return membership ? { membershipId: membership.id, userId: membership.userId, workspaceId } : undefined;
}

async function resolvePipelineTarget(database: typeof db, workspaceId: string, configuredPipelineId?: string, configuredInitialStageId?: string, configuredWonStageId?: string, configuredScheduledStageId?: string, configuredCompletedStageId?: string) {
  const pipelineConditions = [eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt)];
  if (configuredPipelineId) pipelineConditions.push(eq(pipelines.id, configuredPipelineId));
  const pipelineRows = await database.select().from(pipelines).where(and(...pipelineConditions)).orderBy(sql`${pipelines.isDefault} desc`, asc(pipelines.createdAt)).limit(1);
  const pipeline = pipelineRows[0];
  if (!pipeline) throw new Error("jobber_automation_pipeline_not_found");
  const stages = await database.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), eq(pipelineStages.pipelineId, pipeline.id), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order));
  const initial = stages.find((stage) => stage.id === configuredInitialStageId && stage.type === "open") ?? stages.find((stage) => stage.type === "open");
  const won = stages.find((stage) => stage.id === configuredWonStageId && stage.type === "won") ?? stages.find((stage) => stage.type === "won");
  const scheduled = stages.find((stage) => stage.id === configuredScheduledStageId && stage.type === "open") ?? stages.find((stage) => stage.type === "open" && stage.key === "service_scheduled") ?? stages.find((stage) => stage.type === "open" && /service\s*schedul|agendad/i.test(stage.name)) ?? initial;
  const completed = stages.find((stage) => stage.id === configuredCompletedStageId) ?? stages.find((stage) => stage.type === "open" && stage.key === "job_completed") ?? stages.find((stage) => stage.type === "open" && /job\s*complet|servi[cç]o\s*conclu|conclu[ií]d/i.test(stage.name));
  if (!initial || !won) throw new Error("jobber_automation_stages_not_found");
  return { completedStageId: completed?.id, initialStageId: initial.id, pipelineId: pipeline.id, scheduledStageId: scheduled?.id, wonStageId: won.id };
}

async function loadClient(database: typeof db, config: JobberConfig, jobberId: string) {
  const [client] = await database.select().from(jobberClients).where(and(eq(jobberClients.connectorConfigId, config.id), eq(jobberClients.workspaceId, config.workspaceId), eq(jobberClients.jobberId, jobberId))).limit(1);
  return client;
}

async function linkedCrmId(database: typeof db, connectorConfigId: string, jobberEntity: string, jobberId: string, crmEntity: string) {
  const [link] = await database.select({ crmId: jobberCrmLinks.crmId }).from(jobberCrmLinks).where(and(eq(jobberCrmLinks.connectorConfigId, connectorConfigId), eq(jobberCrmLinks.jobberEntity, jobberEntity), eq(jobberCrmLinks.jobberId, jobberId), eq(jobberCrmLinks.crmEntity, crmEntity))).limit(1);
  return link?.crmId;
}

async function upsertLink(database: typeof db, config: JobberConfig, jobberEntity: string, jobberId: string, crmEntity: string, crmId: string, linkSource: string) {
  await database.insert(jobberCrmLinks).values({ connectorConfigId: config.id, crmEntity, crmId, jobberEntity, jobberId, linkSource, metadata: { automatedAt: new Date().toISOString() }, workspaceId: config.workspaceId }).onConflictDoUpdate({ target: [jobberCrmLinks.connectorConfigId, jobberCrmLinks.jobberEntity, jobberCrmLinks.jobberId, jobberCrmLinks.crmEntity], set: { crmId, linkSource, updatedAt: new Date() } });
}

async function recordOperation(database: typeof db, config: JobberConfig, jobberEntity: string, jobberId: string, operation: string, status: string, details: { crmEntity?: string; crmId?: string; error?: string; [key: string]: unknown }) {
  const { crmEntity, crmId, error, ...metadata } = details;
  await database.insert(jobberCrmOperations).values({ attempts: 1, connectorConfigId: config.id, crmEntity, crmId, jobberEntity, jobberId, lastError: error, metadata, operation, processedAt: new Date(), status, workspaceId: config.workspaceId }).onConflictDoUpdate({ target: [jobberCrmOperations.connectorConfigId, jobberCrmOperations.jobberEntity, jobberCrmOperations.jobberId, jobberCrmOperations.operation], set: { attempts: sql`${jobberCrmOperations.attempts} + 1`, crmEntity, crmId, lastError: error ?? null, metadata, processedAt: new Date(), status, updatedAt: new Date() } });
}

function automationOptions(config: Record<string, unknown>) {
  const ops = objectValue(config.jobberOps);
  const automation = objectValue(ops.automation);
  return {
    createLeadsFromRequests: automation.createLeadsFromRequests !== false,
    currency: stringValue(automation.currency) ?? "USD",
    enabled: automation.enabled === true,
    initialStageId: stringValue(automation.initialStageId),
    markWonFromJobs: automation.markWonFromJobs !== false,
    ownerMembershipId: stringValue(automation.ownerMembershipId),
    pipelineId: stringValue(ops.pipelineId),
    wonStageId: stringValue(automation.wonStageId),
    scheduledStageId: stringValue(ops.scheduledStageId) ?? stringValue(automation.scheduledStageId),
    completedStageId: stringValue(ops.completedStageId) ?? stringValue(automation.completedStageId),
  };
}

function integrationMetadata(connectorConfigId: string, jobberEntity: string, jobberId: string, externalOccurredAt?: Date) {
  return { actorType: "integration", connectorConfigId, externalOccurredAt: externalOccurredAt?.toISOString(), jobberEntity, jobberId, provider: "jobber" };
}

function plausibleExternalDate(value?: Date | null) {
  if (!value || Number.isNaN(value.getTime())) return undefined;
  const now = Date.now();
  if (value.getTime() < Date.UTC(2000, 0, 1) || value.getTime() > now + 24 * 60 * 60 * 1000) return undefined;
  return value;
}

function splitName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0], lastName: parts.length > 1 ? parts.slice(1).join(" ") : undefined };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "jobber_crm_projection_failed";
}
