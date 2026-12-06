import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { contacts, crmServices, leads, organizations, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { emitAutomationEvent, type AutomationOrigin } from "../automations/automation.events.js";
import { runLeadMovedAutomations } from "../automations/automation.service.js";
import { notifySlackLeadWon } from "../slack/slack.notifications.js";
import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { assertWorkspaceAdmin } from "../../shared/rbac/admin-access.js";
import { prepareContainerAudience, resourceAuditMetadata, type AudienceInput } from "../../shared/rbac/container-access.js";
import { assertResourceAssignee, canReadResource, legacyVisibleOwnerIds, resolveResourceAccess, type ResourceAccess, type ResourceVisibility } from "../../shared/rbac/resource-access.js";
import { canActOnResource, canManageContainer, hasResourceCapability, leadPatchActions } from "../../shared/rbac/resource-policy.js";
import type { LeadListFilters } from "./pipeline.repository.js";
import { statusForPipelineStage } from "./pipeline.lifecycle.js";
import { recordAcquisitionRequest } from "../acquisition/acquisition-cycle.service.js";
import {
  archiveLeadNoteRecord, archiveLeadRecord, archiveLeadSourceRecord, archivePipelineLeads, archivePipelineRecord, archiveStageRecord, clearDefaultPipeline, countLeads, createLeadNoteRecord, createLeadRecord, createLeadSourceRecord, createLeadStageMovement, createPipelineRecord, createStageRecord, findArchivedLeadRecord, findLeadById,
  findLeadNoteById, findLeadSources, findLeadTags, findLeads, findPipelineById, findPipelines, findStageById, findStageLeadsCount, findStages, replaceLeadContactLinks, replaceLeadTags, restoreLeadRecord, summarizeLeads, updateLeadSourceRecord,
  createPipelineTagRecord, updatePipelineTagRecord, archivePipelineTagRecord,
  updateLeadNoteRecord, updateLeadRecord, updatePipelineRecord, updateStageRecord,
} from "./pipeline.repository.js";

type Scope = "self" | "team" | "workspace";
type StageType = "open" | "won" | "lost" | "archived";
type Actor = { workspaceId: string; membershipId: string };

async function readablePipeline(database: typeof db, access: ResourceAccess, pipelineId: string) {
  const pipeline = await findPipelineById(database, access.workspaceId, pipelineId);
  if (!pipeline || !canReadResource(access, pipeline)) throw notFound("pipeline_not_found");
  return pipeline;
}

async function manageablePipeline(database: typeof db, actor: Actor, pipelineId: string, action: string) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const pipeline = await readablePipeline(database, access, pipelineId);
  if (!canManageContainer(access, "pipelines", action, pipeline)) throw forbidden("resource_management_denied");
  return { access, pipeline };
}

export async function listPipelines(database: typeof db, workspaceId: string, membershipId: string, filters: { visibility?: ResourceVisibility; teamId?: string; limit?: number; offset?: number } = {}) {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  if (!hasResourceCapability(access, "pipelines", "read")) throw forbidden("permission_denied");
  const rows = await findPipelines(database, access, await legacyVisibleOwnerIds(database, access, "leads"), filters);
  return rows.map((pipeline) => ({ ...pipeline, canManage: canManageContainer(access, "pipelines", "update", pipeline) }));
}

export async function getPipeline(database: typeof db, workspaceId: string, pipelineId: string, membershipId: string) {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  if (!hasResourceCapability(access, "pipelines", "read")) throw forbidden("permission_denied");
  const pipeline = await readablePipeline(database, access, pipelineId);
  return { ...pipeline, canManage: canManageContainer(access, "pipelines", "update", pipeline) };
}

export async function createPipeline(database: typeof db, input: AudienceInput & { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string }, actor: Actor) {
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof db;
  await database.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)).for("update");
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const audience = await prepareContainerAudience(database, access, "pipelines", "create", input);
  const key = `${input.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "pipeline"}_${randomUUID().slice(0, 8)}`;
  if (input.isDefault) await clearDefaultPipeline(database, actor.workspaceId, audience);
  const pipeline = await createPipelineRecord(database, { ...audience, color: input.color, createdByMembershipId: actor.membershipId, icon: input.icon, isDefault: input.isDefault ?? false, key, name: input.name, description: input.description });
  await createAuditLog(database, { action: "pipeline.create", actorMembershipId: actor.membershipId, resourceId: pipeline.id, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return { ...pipeline, canManage: true };
  });
}

export async function updatePipeline(database: typeof db, pipelineId: string, input: AudienceInput & { color?: string; description?: string; icon?: string; isDefault?: boolean; name?: string }, actor: Actor) {
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof db;
  await database.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)).for("update");
  const { access, pipeline } = await manageablePipeline(database, actor, pipelineId, "update");
  const audience = await prepareContainerAudience(database, access, "pipelines", "update", input, pipeline);
  if (input.isDefault ?? pipeline.isDefault) await clearDefaultPipeline(database, actor.workspaceId, audience);
  const updated = await updatePipelineRecord(database, actor.workspaceId, pipelineId, { ...audience, color: input.color ?? pipeline.color, description: input.description ?? pipeline.description, icon: input.icon ?? pipeline.icon, isDefault: input.isDefault ?? pipeline.isDefault, name: input.name ?? pipeline.name });
  if (!updated) throw notFound("pipeline_not_found");
  await createAuditLog(database, { action: "pipeline.update", actorMembershipId: actor.membershipId, metadata: { ...input, ...resourceAuditMetadata(access, pipeline), legacyAccessBefore: pipeline.legacyAccess, legacyAccessAfter: audience.legacyAccess }, resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return { ...updated, canManage: canManageContainer(access, "pipelines", "update", updated) };
  });
}

export async function archivePipeline(database: typeof db, pipelineId: string, actor: { workspaceId: string; membershipId: string }) {
  const { access, pipeline } = await manageablePipeline(database, actor, pipelineId, "archive");
  if (pipeline.isDefault) throw forbidden("default_pipeline_cannot_be_deleted");
  const result = await archivePipelineRecord(database, actor.workspaceId, pipelineId);
  if (!result) throw notFound("pipeline_not_found");
  await createAuditLog(database, { action: "pipeline.archive", actorMembershipId: actor.membershipId, metadata: resourceAuditMetadata(access, pipeline), resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
}

export async function listStages(database: typeof db, workspaceId: string, pipelineId: string, membershipId: string) {
  await getPipeline(database, workspaceId, pipelineId, membershipId);
  return findStages(database, workspaceId, pipelineId);
}

export async function listLeadSources(database: typeof db, workspaceId: string) {
  const rows = await findLeadSources(database, workspaceId);
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

export async function createLeadSource(database: typeof db, input: { name: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const source = await createLeadSourceRecord(database, actor.workspaceId, input);
  await createAuditLog(database, { action: "lead_source.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: source.id, resourceType: "lead_source", workspaceId: actor.workspaceId });
  return source;
}

export async function updateLeadSource(database: typeof db, sourceId: string, input: { name?: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const source = await updateLeadSourceRecord(database, actor.workspaceId, sourceId, input);
  if (!source) throw notFound("lead_source_not_found");
  await createAuditLog(database, { action: "lead_source.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: sourceId, resourceType: "lead_source", workspaceId: actor.workspaceId });
  return source;
}

export async function archiveLeadSource(database: typeof db, sourceId: string, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const source = await archiveLeadSourceRecord(database, actor.workspaceId, sourceId);
  if (!source) throw notFound("lead_source_not_found");
  await createAuditLog(database, { action: "lead_source.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: sourceId, resourceType: "lead_source", workspaceId: actor.workspaceId });
}

export async function createStage(database: typeof db, pipelineId: string, input: { color?: string; name: string; order?: number; probability?: number; type?: StageType }, actor: { workspaceId: string; membershipId: string }) {
  await manageablePipeline(database, actor, pipelineId, "manage_stages");
  const stages = await findStages(database, actor.workspaceId, pipelineId);
  const order = input.order ?? (stages.length > 0 ? Math.max(...stages.map((s) => s.order)) + 10 : 10);
  const key = input.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const type = input.type ?? "open";
  const stage = await createStageRecord(database, { color: input.color, isProtected: isTerminalStageType(type), key, name: input.name, order, pipelineId, probability: input.probability, type, workspaceId: actor.workspaceId });
  await createAuditLog(database, { action: "pipeline_stage.create", actorMembershipId: actor.membershipId, resourceId: stage.id, resourceType: "pipeline_stage", workspaceId: actor.workspaceId });
  return stage;
}

export async function updateStage(database: typeof db, stageId: string, input: { color?: string; name?: string; order?: number; probability?: number; type?: StageType }, actor: { workspaceId: string; membershipId: string }) {
  const stage = await findStageById(database, actor.workspaceId, stageId);
  if (!stage) throw notFound("stage_not_found");
  await manageablePipeline(database, actor, stage.pipelineId, "manage_stages");
  const updated = await updateStageRecord(database, actor.workspaceId, stageId, { color: input.color, isProtected: input.type ? isTerminalStageType(input.type) : undefined, name: input.name, order: input.order, probability: input.probability, type: input.type });
  if (!updated) throw notFound("stage_not_found");
  await createAuditLog(database, { action: "pipeline_stage.update", actorMembershipId: actor.membershipId, resourceId: stageId, resourceType: "pipeline_stage", workspaceId: actor.workspaceId });
  return updated;
}

export async function archiveStage(database: typeof db, stageId: string, actor: { workspaceId: string; membershipId: string }) {
  const stage = await findStageById(database, actor.workspaceId, stageId);
  if (!stage) throw notFound("stage_not_found");
  await manageablePipeline(database, actor, stage.pipelineId, "manage_stages");
  if (stage.isProtected) throw forbidden("terminal_stage_is_protected");
  const leadCount = await findStageLeadsCount(database, actor.workspaceId, stageId);
  if (leadCount > 0) throw forbidden("stage_has_active_leads");
  const result = await archiveStageRecord(database, actor.workspaceId, stageId);
  if (!result) throw notFound("stage_not_found");
  await createAuditLog(database, { action: "pipeline_stage.archive", actorMembershipId: actor.membershipId, resourceId: stageId, resourceType: "pipeline_stage", workspaceId: actor.workspaceId });
}

export async function listLeads(database: typeof db, input: { filters: LeadListFilters; membershipId: string; scope: Scope; workspaceId: string }) {
  const access = await resolveResourceAccess(database, input.workspaceId, input.membershipId);
  if (!hasResourceCapability(access, "leads", "read")) throw forbidden("permission_denied");
  return findLeads(database, { workspaceId: input.workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads") }, input.filters);
}

export async function countVisibleLeads(database: typeof db, input: { filters: Omit<LeadListFilters, "limit" | "page">; membershipId: string; scope: Scope; workspaceId: string }) {
  const access = await resolveResourceAccess(database, input.workspaceId, input.membershipId);
  if (!hasResourceCapability(access, "leads", "read")) throw forbidden("permission_denied");
  return countLeads(database, { workspaceId: input.workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads") }, input.filters);
}

export async function summarizePipelineLeads(database: typeof db, input: { filters: Omit<LeadListFilters, "limit" | "page" | "stageId">; membershipId: string; pipelineId: string; scope: Scope; timezone: string; workspaceId: string }) {
  const access = await resolveResourceAccess(database, input.workspaceId, input.membershipId);
  if (!hasResourceCapability(access, "leads", "read")) throw forbidden("permission_denied");
  await readablePipeline(database, access, input.pipelineId);
  return summarizeLeads(database, { workspaceId: input.workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads") }, { ...input.filters, pipelineId: input.pipelineId }, input.timezone);
}

export async function archiveAllPipelineLeads(database: typeof db, pipelineId: string, actor: { membershipId: string; workspaceId: string }) {
  const { access, pipeline } = await manageablePipeline(database, actor, pipelineId, "update");
  if (!canActOnResource(access, "leads", "archive", pipeline, access.membershipId)) throw forbidden("permission_denied");
  // A self-only archive grant cannot be used for a container-wide bulk operation.
  if (!access.isAdmin && !access.permissions.includes("leads.archive.team") && !access.permissions.includes("leads.archive.workspace") && pipeline.visibility !== "personal") throw forbidden("permission_denied");
  const deleted = await archivePipelineLeads(database, actor.workspaceId, pipelineId);
  await createAuditLog(database, { action: "pipeline_leads.bulk_archive", actorMembershipId: actor.membershipId, metadata: { deleted }, resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return { deleted };
}

export async function getLead(database: typeof db, input: { leadId: string; membershipId: string; scope: Scope; workspaceId: string }, options: { includeHistory?: boolean } = {}) {
  const access = await resolveResourceAccess(database, input.workspaceId, input.membershipId);
  if (!hasResourceCapability(access, "leads", "read")) throw forbidden("permission_denied");
  const lead = await findLeadById(database, { workspaceId: input.workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads") }, input.leadId, options.includeHistory ?? true);
  if (!lead) throw notFound("lead_not_found");
  return lead;
}

async function leadForAction(database: typeof db, actor: Actor, leadId: string, action: string) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const lead = await findLeadById(database, { workspaceId: actor.workspaceId, access, legacyOwnerIds: await legacyVisibleOwnerIds(database, access, "leads", action) }, leadId);
  if (!lead) throw notFound("lead_not_found");
  const pipeline = await readablePipeline(database, access, lead.pipelineId);
  if (!canActOnResource(access, "leads", action, pipeline, lead.ownerMembershipId)) throw forbidden("permission_denied");
  return { access, lead, pipeline };
}

/** Reused by integrations; effective resource authorization always comes from the CRM. */
export async function assertLeadAction(database: typeof db, actor: Actor, leadId: string, action: "update" | "move") {
  return leadForAction(database, actor, leadId, action);
}

async function validateLeadReferences(database: typeof db, input: Partial<Parameters<typeof createLead>[1]>, workspaceId: string) {
  const ids = [...new Set([input.primaryContactId, ...(input.contactLinks ?? []).map((link) => link.contactId)].filter((id): id is string => Boolean(id)))];
  if (ids.length) {
    const rows = await database.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids), isNull(contacts.archivedAt)));
    if (rows.length !== ids.length) throw badRequest("invalid_lead_contact");
  }
  if (input.organizationId) {
    const [organization] = await database.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, input.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).limit(1);
    if (!organization) throw badRequest("invalid_lead_organization");
  }
}

export async function createLead(database: typeof db, input: {
  contactLinks: Array<{ contactId: string; role: string }>;
  customFields?: Record<string, unknown>;
  description?: string;
  lostReason?: string;
  organizationId?: string;
  ownerMembershipId?: string;
  pipelineId: string;
  primaryContactId?: string;
  source?: string;
  stageId: string;
  tags: string[];
  title: string;
  valueAmount?: number | string;
  valueCurrency?: string;
  scheduledAt?: string | null;
}, actor: { membershipId: string; userId: string; workspaceId: string }, options: { auditMetadata?: Record<string, unknown>; createdAt?: Date; closedAt?: Date; acquiredAt?: Date | null; acquisitionDateSource?: string; recordKind?: "opportunity" | "customer"; originOpportunityId?: string } & AutomationOrigin = {}) {
   const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
   const pipeline = await readablePipeline(database, access, input.pipelineId);
   if (!canActOnResource(access, "leads", "create", pipeline, actor.membershipId)) throw forbidden("permission_denied");
   const ownerMembershipId = input.ownerMembershipId ?? actor.membershipId;
   if (ownerMembershipId !== actor.membershipId && !canActOnResource(access, "leads", "assign", pipeline, actor.membershipId)) throw forbidden("permission_denied");
   await assertResourceAssignee(database, access, pipeline, ownerMembershipId);
   await validateLeadReferences(database, input, actor.workspaceId);
   const stage = await findStageById(database, actor.workspaceId, input.stageId);
  if (!stage) throw notFound("stage_not_found");
   if (stage.pipelineId !== input.pipelineId) throw forbidden("stage_does_not_belong_to_pipeline");
   if (stage.type === "archived" && !canActOnResource(access, "leads", "archive", pipeline, actor.membershipId)) throw forbidden("permission_denied");

   const status = statusForPipelineStage(stage, pipeline);
   const recordKind = options.recordKind ?? (pipeline.purpose === "customers" ? "customer" : "opportunity");
   const closedAt = status !== "open" ? options.closedAt ?? (recordKind === "opportunity" ? new Date() : undefined) : undefined;
   const acquiredAt = recordKind === "customer" ? null : options.acquiredAt !== undefined ? options.acquiredAt : options.auditMetadata?.import ? null : options.createdAt ?? new Date();
   const acquisitionDateSource = options.acquisitionDateSource ?? (recordKind === "customer" ? "portfolio_card" : options.auditMetadata?.import ? acquiredAt ? "historical_import" : "historical_import_unknown" : options.createdAt ? "source_created_at" : "crm_created_at");
   const lead = await createLeadRecord(database, {
    createdByMembershipId: actor.membershipId,
    createdAt: options.createdAt,
    acquiredAt, acquisitionDateSource,
    customFields: input.customFields ?? {},
    description: input.description,
    organizationId: input.organizationId,
    ownerMembershipId,
    pipelineId: input.pipelineId,
    primaryContactId: input.primaryContactId,
    source: input.source,
    stageId: input.stageId,
    status, recordKind, originOpportunityId: options.originOpportunityId,
    scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : undefined, scheduledSource: input.scheduledAt ? "manual" : undefined,
    commercialStatus: recordKind === "opportunity" ? status : null,
    commercialClosedAt: recordKind === "opportunity" ? closedAt : null,
    commercialValueAmount: recordKind === "opportunity" && input.valueAmount !== undefined ? String(input.valueAmount) : null,
    commercialValueCurrency: recordKind === "opportunity" ? input.valueCurrency ?? "BRL" : null,
    commercialPipelineId: recordKind === "opportunity" ? pipeline.id : null,
    commercialStageId: recordKind === "opportunity" ? stage.id : null,
    closedAt,
    title: input.title,
    valueAmount: input.valueAmount ? String(input.valueAmount) : undefined,
    valueCurrency: input.valueCurrency ?? "BRL",
    workspaceId: actor.workspaceId,
  });

  if (input.tags.length > 0) await replaceLeadTags(database, lead.id, actor.workspaceId, input.tags);
  if (input.contactLinks.length > 0) await replaceLeadContactLinks(database, lead.id, input.contactLinks);
  if (acquiredAt && recordKind === "opportunity" && !/import|jobber_job/.test(acquisitionDateSource)) await recordAcquisitionRequest(database, {
    workspaceId: actor.workspaceId, requestKey: `lead:${lead.id}`, leadId: lead.id, contactId: lead.primaryContactId,
    occurredAt: acquiredAt, source: input.source ?? "No source", dateSource: acquisitionDateSource,
    metadata: { allowReactivation: acquisitionDateSource !== "source_created_at" },
  });

  if (lead.status !== "open") {
    const closedFields: Partial<typeof leads.$inferInsert> = { closedAt: closedAt ?? null };
    if (lead.status === "lost") closedFields.lostReason = input.lostReason;
    await updateLeadRecord(database, actor.workspaceId, lead.id, closedFields);
  }

  await createAuditLog(database, { action: `lead.${lead.status === "open" ? "create" : lead.status === "won" ? "won" : lead.status === "lost" ? "lost" : "archived"}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...options.auditMetadata, ...resourceAuditMetadata(access, pipeline) }, resourceId: lead.id, resourceType: "lead", workspaceId: actor.workspaceId });

  if (options.emitAutomationEvents !== false) {
    await emitAutomationEvent(database, {
      workspaceId: actor.workspaceId, type: "lead.created", resourceType: "lead", resourceId: lead.id, dedupeKey: `created:${lead.id}`,
      payload: { leadId: lead.id, pipelineId: lead.pipelineId, stageId: lead.stageId, status: lead.status, title: lead.title, source: lead.source ?? null, ownerMembershipId: lead.ownerMembershipId ?? null },
      depth: options.automationContext ? options.automationContext.depth + 1 : 0,
      causationRunId: options.automationContext?.runId ?? null,
    });
  }

  return { lead };
}

export async function updateLead(database: typeof db, leadId: string, input: Partial<Parameters<typeof createLead>[1]>, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }, options: AutomationOrigin = {}) {
  const { access, lead: existing, pipeline } = await leadForAction(database, actor, leadId, "update");
  for (const action of leadPatchActions(input, existing)) await leadForAction(database, actor, leadId, action);
  const destination = await readablePipeline(database, access, input.pipelineId ?? existing.pipelineId);
  if (!canActOnResource(access, "leads", "update", destination, existing.ownerMembershipId)) throw forbidden("permission_denied");
  await assertResourceAssignee(database, access, destination, input.ownerMembershipId ?? existing.ownerMembershipId ?? actor.membershipId);
  await validateLeadReferences(database, input, actor.workspaceId);
  if ((input.pipelineId && input.pipelineId !== existing.pipelineId) || (input.stageId && input.stageId !== existing.stageId)) {
    await moveLead(database, leadId, { pipelineId: input.pipelineId, stageId: input.stageId ?? existing.stageId, lostReason: input.lostReason }, actor, { automationContext: options.automationContext, emitAutomationEvents: options.emitAutomationEvents });
  }

  const tags = input.tags;
  const contactLinks = input.contactLinks;
  const payload: Partial<typeof leads.$inferInsert> = {
    customFields: input.customFields,
    description: input.description,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId,
    primaryContactId: input.primaryContactId,
    source: input.source,
    title: input.title,
    valueAmount: input.valueAmount !== undefined ? String(input.valueAmount) : undefined,
    valueCurrency: input.valueCurrency,
    scheduledAt: input.scheduledAt === undefined ? undefined : input.scheduledAt ? new Date(input.scheduledAt) : null,
    scheduledSource: input.scheduledAt === undefined ? undefined : "manual",
    ...(existing.recordKind === "opportunity" && !existing.commercialFrozenAt && pipeline.purpose !== "customers" ? {
      commercialValueAmount: input.valueAmount !== undefined ? String(input.valueAmount) : undefined,
      commercialValueCurrency: input.valueCurrency,
    } : {}),
  };

  const lead = await updateLeadRecord(database, actor.workspaceId, leadId, payload);
  if (!lead) throw notFound("lead_not_found");

  if (tags) await replaceLeadTags(database, leadId, actor.workspaceId, tags);
  if (contactLinks) await replaceLeadContactLinks(database, leadId, contactLinks);

  await createAuditLog(database, { action: "lead.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...input, ...resourceAuditMetadata(access, pipeline) }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });

  if (options.emitAutomationEvents !== false) {
    const changed = Object.entries(payload).filter(([key, value]) => value !== undefined && JSON.stringify(existing[key as keyof typeof existing]) !== JSON.stringify(lead[key as keyof typeof lead])).map(([key]) => key);
    if (tags) changed.push("tags");
    if (contactLinks) changed.push("contactLinks");
    if (changed.length) {
      await emitAutomationEvent(database, {
        workspaceId: actor.workspaceId, type: "lead.field_changed", resourceType: "lead", resourceId: leadId,
        dedupeKey: `field:${leadId}:${lead.updatedAt.getTime()}:${[...changed].sort().join(",")}`,
        payload: { leadId, pipelineId: lead.pipelineId, stageId: lead.stageId, status: lead.status, fields: changed, title: lead.title, source: lead.source ?? null },
        depth: options.automationContext ? options.automationContext.depth + 1 : 0,
        causationRunId: options.automationContext?.runId ?? null,
      });
    }
  }

  return lead;
}

export async function moveLead(database: typeof db, leadId: string, input: { lostReason?: string; pipelineId?: string; stageId: string }, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }, options: { auditMetadata?: Record<string, unknown>; occurredAt?: Date; runPostMoveEffects?: boolean } & AutomationOrigin = {}) {
  const { access, lead: existing, pipeline } = await leadForAction(database, actor, leadId, "move");

  const newStage = await findStageById(database, actor.workspaceId, input.stageId);
  if (!newStage) throw notFound("stage_not_found");
  if (newStage.pipelineId !== (input.pipelineId ?? existing.pipelineId)) throw forbidden("stage_does_not_belong_to_pipeline");
  const destination = await readablePipeline(database, access, newStage.pipelineId);
  if (!canActOnResource(access, "leads", "move", destination, existing.ownerMembershipId)) throw forbidden("permission_denied");
  if (destination.id !== pipeline.id && !canActOnResource(access, "leads", "create", destination, actor.membershipId)) throw forbidden("permission_denied");
  if (existing.ownerMembershipId) await assertResourceAssignee(database, access, destination, existing.ownerMembershipId);
  if (newStage.type === "archived") {
    await leadForAction(database, actor, leadId, "archive");
    if (!canActOnResource(access, "leads", "archive", destination, existing.ownerMembershipId)) throw forbidden("permission_denied");
  }

  const oldStatus = existing.status;
  const oldStageId = existing.stageId;
   const newStatus = statusForPipelineStage(newStage, destination);
   const portfolio = destination.purpose === "customers";
   const commercial = existing.recordKind === "opportunity" && !existing.commercialFrozenAt;
   const saleDate = oldStatus === "won" && existing.closedAt ? existing.closedAt : options.occurredAt ?? new Date();

  const updatePayload: Partial<typeof leads.$inferInsert> = {
    closedAt: portfolio || existing.recordKind === "customer" ? newStatus === "lost" ? options.occurredAt ?? new Date() : existing.closedAt ?? null : newStatus !== "open" ? options.occurredAt ?? new Date() : null,
    lostReason: newStage.type === "lost" ? input.lostReason : null as unknown as string | undefined,
    stageId: input.stageId,
    pipelineId: destination.id,
    stageEnteredAt: options.occurredAt ?? new Date(),
    status: newStatus,
    ...(portfolio && existing.recordKind === "opportunity" ? { recordKind: "customer" as const } : {}),
    ...(commercial ? {
       commercialStatus: portfolio ? existing.commercialStatus === "won" ? "won" : newStatus === "lost" ? existing.commercialStatus ?? oldStatus : "won" : newStatus,
       commercialClosedAt: portfolio ? existing.commercialClosedAt ?? (newStatus !== "lost" ? saleDate : null) : newStatus !== "open" ? options.occurredAt ?? new Date() : null,
       commercialValueAmount: existing.commercialValueAmount ?? existing.valueAmount,
       commercialValueCurrency: existing.commercialValueCurrency ?? existing.valueCurrency,
       commercialPipelineId: portfolio ? existing.commercialPipelineId ?? existing.pipelineId : destination.id,
       commercialStageId: portfolio ? existing.commercialStageId ?? existing.stageId : newStage.id,
       commercialFrozenAt: portfolio ? new Date() : undefined,
     } : {}),
  };

  const lead = await updateLeadRecord(database, actor.workspaceId, leadId, updatePayload);
  if (!lead) throw notFound("lead_not_found");

  if (["lost", "archived"].includes(oldStatus) && newStage.type === "open") await recordAcquisitionRequest(database, {
    workspaceId: actor.workspaceId, requestKey: `reopen:${lead.id}:${options.occurredAt?.toISOString() ?? lead.updatedAt.toISOString()}`,
    leadId: lead.id, contactId: lead.primaryContactId, occurredAt: options.occurredAt ?? new Date(), source: lead.source ?? "No source",
    dateSource: options.occurredAt ? "source_reopened_at" : "crm_reopened_at",
  });

  await createLeadStageMovement(database, {
    fromStageId: oldStageId,
    fromStatus: oldStatus,
    leadId,
    metadata: { movedByMembershipId: actor.membershipId },
    movedAt: options.occurredAt,
    movedByMembershipId: actor.membershipId,
    toStageId: input.stageId,
    toStatus: newStatus,
    workspaceId: actor.workspaceId,
  });

  const action = portfolio || existing.recordKind === "customer" ? "customer.stage_changed" : newStatus !== "open" ? (newStatus === "won" ? "lead.won" : newStatus === "lost" ? "lead.lost" : "lead.archived") : "lead.moved";
  await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...options.auditMetadata, ...resourceAuditMetadata(access, pipeline), fromPipelineId: pipeline.id, toPipelineId: destination.id, fromStageId: oldStageId, toStageId: input.stageId, lostReason: input.lostReason }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });

  if (options.emitAutomationEvents !== false && !portfolio && existing.recordKind !== "customer") {
    const depth = options.automationContext ? options.automationContext.depth + 1 : 0;
    const causationRunId = options.automationContext?.runId ?? null;
    await emitAutomationEvent(database, {
      workspaceId: actor.workspaceId, type: "lead.moved", resourceType: "lead", resourceId: leadId,
      dedupeKey: `moved:${leadId}:${oldStageId}:${input.stageId}:${lead.updatedAt.getTime()}`,
      payload: { leadId, pipelineId: destination.id, fromPipelineId: pipeline.id, stageId: input.stageId, toStageId: input.stageId, fromStageId: oldStageId, status: newStatus, previousStatus: oldStatus, title: lead.title },
      depth, causationRunId,
    });
    if (oldStatus !== newStatus) {
      await emitAutomationEvent(database, {
        workspaceId: actor.workspaceId, type: "lead.status_changed", resourceType: "lead", resourceId: leadId,
        dedupeKey: `status:${leadId}:${newStatus}:${lead.updatedAt.getTime()}`,
        payload: { leadId, pipelineId: destination.id, stageId: input.stageId, status: newStatus, previousStatus: oldStatus, title: lead.title },
        depth, causationRunId,
      });
    }
  }

  if (options.runPostMoveEffects !== false && newStatus === "won" && oldStatus !== "won" && !portfolio && existing.recordKind !== "customer") {
    await notifySlackLeadWon(database, { leadId, title: lead.title, valueAmount: lead.valueAmount, valueCurrency: lead.valueCurrency, workspaceId: actor.workspaceId }).catch((error) =>
      createAuditLog(database, { action: "slack.lead_won_notification_failed", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { error: error instanceof Error ? error.message : "slack_notification_failed", leadId }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId }),
    );
  }

  if (options.runPostMoveEffects === false || portfolio || existing.recordKind === "customer") return lead;
  const automatedLead = await runLeadMovedAutomations(database, { fromStageId: oldStageId, leadId, pipelineId: newStage.pipelineId, toStageId: input.stageId }, actor);
  return automatedLead ?? lead;
}

export async function assertLeadArchivable(database: typeof db, lead: typeof leads.$inferSelect) {
  if (lead.recordKind !== "opportunity") throw conflict("lead_customer_archive_blocked");
  const [scheduled] = await database.select({ id: crmServices.id }).from(crmServices).where(and(
    eq(crmServices.workspaceId, lead.workspaceId),
    eq(crmServices.leadId, lead.id),
    eq(crmServices.status, "scheduled"),
  )).limit(1);
  if (scheduled) throw conflict("lead_active_service_archive_blocked");
}

export async function archiveLead(database: typeof db, leadId: string, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }, options: { expectedUpdatedAt?: string; reason?: string } = {}) {
  const { access, pipeline, lead } = await leadForAction(database, actor, leadId, "archive");
  if (options.expectedUpdatedAt && lead.updatedAt.toISOString() !== options.expectedUpdatedAt) throw conflict("lead_version_changed");
  await assertLeadArchivable(database, lead);

  const result = await archiveLeadRecord(database, actor.workspaceId, leadId);
  if (!result) throw notFound("lead_not_found");

  await createAuditLog(database, { action: "lead.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...resourceAuditMetadata(access, pipeline), reason: options.reason ?? null }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });
  return result;
}

export async function restoreLead(database: typeof db, leadId: string, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }, options: { reason?: string } = {}) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const lead = await findArchivedLeadRecord(database, actor.workspaceId, leadId);
  if (!lead) throw notFound("lead_not_found");
  const pipeline = await readablePipeline(database, access, lead.pipelineId);
  if (!canActOnResource(access, "leads", "archive", pipeline, lead.ownerMembershipId)) throw forbidden("permission_denied");
  if (!lead.archivedAt) return lead;
  const restored = await restoreLeadRecord(database, actor.workspaceId, leadId);
  if (!restored) throw notFound("lead_not_found");
  await createAuditLog(database, { action: "lead.restore", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...resourceAuditMetadata(access, pipeline), reason: options.reason ?? null }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });
  return restored;
}

export async function previewLeadArchiveBatch(database: typeof db, workspaceId: string, membershipId: string, items: Array<{ leadId: string; expectedUpdatedAt?: string }>) {
  const results: Array<{ leadId: string; eligible: boolean; reason?: string; title?: string; recordKind?: string }> = [];
  for (const item of items) {
    try {
      const { lead } = await leadForAction(database, { workspaceId, membershipId }, item.leadId, "archive");
      if (item.expectedUpdatedAt && lead.updatedAt.toISOString() !== item.expectedUpdatedAt) {
        results.push({ leadId: item.leadId, eligible: false, reason: "lead_version_changed", title: lead.title, recordKind: lead.recordKind });
        continue;
      }
      await assertLeadArchivable(database, lead);
      results.push({ leadId: item.leadId, eligible: true, title: lead.title, recordKind: lead.recordKind });
    } catch (error) {
      results.push({ leadId: item.leadId, eligible: false, reason: error instanceof Error ? error.message : "lead_archive_blocked" });
    }
  }
  return { items: results, eligible: results.filter((row) => row.eligible).length, blocked: results.filter((row) => !row.eligible).length };
}

export async function archiveLeadBatch(database: typeof db, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }, items: Array<{ leadId: string; expectedUpdatedAt?: string }>, reason: string) {
  const results: Array<{ leadId: string; archived: boolean; reason?: string; title?: string }> = [];
  for (const item of items) {
    try {
      const lead = await archiveLead(database, item.leadId, actor, { expectedUpdatedAt: item.expectedUpdatedAt, reason });
      results.push({ leadId: item.leadId, archived: true, title: lead?.title });
    } catch (error) {
      results.push({ leadId: item.leadId, archived: false, reason: error instanceof Error ? error.message : "lead_archive_failed" });
    }
  }
  return { requested: items.length, archived: results.filter((row) => row.archived).length, failed: results.filter((row) => !row.archived).length, results };
}

export async function createLeadNote(database: typeof db, leadId: string, input: { body: string }, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  await leadForAction(database, actor, leadId, "update");
  const note = await createLeadNoteRecord(database, { body: input.body, createdByMembershipId: actor.membershipId, leadId, workspaceId: actor.workspaceId });
  await createAuditLog(database, { action: "lead_note.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });
  return note;
}

export async function updateLeadNote(database: typeof db, noteId: string, input: { body?: string }, actor: { membershipId: string; workspaceId: string }) {
  const existing = await findLeadNoteById(database, actor.workspaceId, noteId);
  if (!existing) throw notFound("lead_note_not_found");
  const { access, pipeline } = await leadForAction(database, actor, existing.leadId, "update");
  const note = await updateLeadNoteRecord(database, actor.workspaceId, noteId, { body: input.body, updatedByMembershipId: actor.membershipId });
  if (!note) throw notFound("lead_note_not_found");
  await createAuditLog(database, { action: "lead_note.update", actorMembershipId: actor.membershipId, metadata: resourceAuditMetadata(access, pipeline), resourceId: noteId, resourceType: "lead_note", workspaceId: actor.workspaceId });
  return note;
}

export async function archiveLeadNote(database: typeof db, noteId: string, actor: { membershipId: string; workspaceId: string }) {
  const existing = await findLeadNoteById(database, actor.workspaceId, noteId);
  if (!existing) throw notFound("lead_note_not_found");
  const { access, pipeline } = await leadForAction(database, actor, existing.leadId, "update");
  const note = await archiveLeadNoteRecord(database, actor.workspaceId, noteId);
  if (!note) throw notFound("lead_note_not_found");
  await createAuditLog(database, { action: "lead_note.archive", actorMembershipId: actor.membershipId, metadata: resourceAuditMetadata(access, pipeline), resourceId: noteId, resourceType: "lead_note", workspaceId: actor.workspaceId });
}

function isTerminalStageType(type: string) { return type === "won" || type === "lost" || type === "archived"; }

export async function listLeadTags(database: typeof db, input: { search?: string; workspaceId: string }) {
  return findLeadTags(database, input.workspaceId, input.search);
}

export async function createPipelineTag(database: typeof db, input: { color: string; name: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const tag = await createPipelineTagRecord(database, actor.workspaceId, input);
  await createAuditLog(database, { action: "pipeline_tag.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: tag.id, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
  return tag;
}

export async function updatePipelineTag(database: typeof db, tagId: string, input: { color?: string; name?: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const tag = await updatePipelineTagRecord(database, actor.workspaceId, tagId, input);
  if (!tag) throw notFound("pipeline_tag_not_found");
  await createAuditLog(database, { action: "pipeline_tag.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: tagId, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
  return tag;
}

export async function archivePipelineTag(database: typeof db, tagId: string, actor: { membershipId: string; userId: string; workspaceId: string }) {
  await assertWorkspaceAdmin(database, actor.workspaceId, actor.membershipId);
  const tag = await archivePipelineTagRecord(database, actor.workspaceId, tagId);
  if (!tag) throw notFound("pipeline_tag_not_found");
  await createAuditLog(database, { action: "pipeline_tag.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: tagId, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
}
