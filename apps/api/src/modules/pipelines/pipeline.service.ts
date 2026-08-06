import { leads, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { runLeadMovedAutomations } from "../automations/automation.service.js";
import { notifySlackLeadWon } from "../slack/slack.notifications.js";
import { forbidden, notFound } from "../../shared/http/errors.js";
import { getVisibleLeadOwnerIds } from "../../shared/rbac/lead-scope.js";
import type { LeadListFilters } from "./pipeline.repository.js";
import {
  archiveLeadRecord, archivePipelineLeads, archivePipelineRecord, archiveStageRecord, clearDefaultPipeline, countLeads, createLeadRecord, createLeadStageMovement, createPipelineRecord, createStageRecord, findLeadById,
  findLeadTags, findLeads, findPipelineById, findPipelines, findStageById, findStageLeadsCount, findStages, replaceLeadContactLinks, replaceLeadTags,
  createPipelineTagRecord, updatePipelineTagRecord, archivePipelineTagRecord,
  updateLeadRecord, updatePipelineRecord, updateStageRecord,
} from "./pipeline.repository.js";

type Scope = "self" | "team" | "workspace";
type StageType = "open" | "won" | "lost" | "archived";



export async function listPipelines(database: typeof db, workspaceId: string) {
  return findPipelines(database, workspaceId);
}

export async function getPipeline(database: typeof db, workspaceId: string, pipelineId: string) {
  const pipeline = await findPipelineById(database, workspaceId, pipelineId);
  if (!pipeline) throw notFound("pipeline_not_found");
  return pipeline;
}

export async function createPipeline(database: typeof db, input: { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string }, actor: { workspaceId: string; membershipId: string }) {
  const key = input.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (input.isDefault) await clearDefaultPipeline(database, actor.workspaceId);
  const pipeline = await createPipelineRecord(database, { color: input.color, createdByMembershipId: actor.membershipId, icon: input.icon, isDefault: input.isDefault ?? false, key, name: input.name, description: input.description, workspaceId: actor.workspaceId });
  await createAuditLog(database, { action: "pipeline.create", actorMembershipId: actor.membershipId, resourceId: pipeline.id, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return pipeline;
}

export async function updatePipeline(database: typeof db, pipelineId: string, input: { color?: string; description?: string; icon?: string; isDefault?: boolean; name?: string }, actor: { workspaceId: string; membershipId: string }) {
  const pipeline = await getPipeline(database, actor.workspaceId, pipelineId);
  if (input.isDefault) await clearDefaultPipeline(database, actor.workspaceId);
  const updated = await updatePipelineRecord(database, actor.workspaceId, pipelineId, { color: input.color ?? pipeline.color, description: input.description ?? pipeline.description, icon: input.icon ?? pipeline.icon, isDefault: input.isDefault ?? pipeline.isDefault, name: input.name ?? pipeline.name });
  if (!updated) throw notFound("pipeline_not_found");
  await createAuditLog(database, { action: "pipeline.update", actorMembershipId: actor.membershipId, metadata: input, resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return updated;
}

export async function archivePipeline(database: typeof db, pipelineId: string, actor: { workspaceId: string; membershipId: string }) {
  const pipeline = await getPipeline(database, actor.workspaceId, pipelineId);
  if (pipeline.isDefault) throw forbidden("default_pipeline_cannot_be_deleted");
  const result = await archivePipelineRecord(database, actor.workspaceId, pipelineId);
  if (!result) throw notFound("pipeline_not_found");
  await createAuditLog(database, { action: "pipeline.archive", actorMembershipId: actor.membershipId, resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
}

export async function listStages(database: typeof db, workspaceId: string, pipelineId: string) {
  return findStages(database, workspaceId, pipelineId);
}

export async function createStage(database: typeof db, pipelineId: string, input: { color?: string; name: string; order?: number; probability?: number; type?: StageType }, actor: { workspaceId: string; membershipId: string }) {
  await getPipeline(database, actor.workspaceId, pipelineId);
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
  const updated = await updateStageRecord(database, actor.workspaceId, stageId, { color: input.color, isProtected: input.type ? isTerminalStageType(input.type) : undefined, name: input.name, order: input.order, probability: input.probability, type: input.type });
  if (!updated) throw notFound("stage_not_found");
  await createAuditLog(database, { action: "pipeline_stage.update", actorMembershipId: actor.membershipId, resourceId: stageId, resourceType: "pipeline_stage", workspaceId: actor.workspaceId });
  return updated;
}

export async function archiveStage(database: typeof db, stageId: string, actor: { workspaceId: string; membershipId: string }) {
  const stage = await findStageById(database, actor.workspaceId, stageId);
  if (!stage) throw notFound("stage_not_found");
  if (stage.isProtected) throw forbidden("terminal_stage_is_protected");
  const leadCount = await findStageLeadsCount(database, actor.workspaceId, stageId);
  if (leadCount > 0) throw forbidden("stage_has_active_leads");
  const result = await archiveStageRecord(database, actor.workspaceId, stageId);
  if (!result) throw notFound("stage_not_found");
  await createAuditLog(database, { action: "pipeline_stage.archive", actorMembershipId: actor.membershipId, resourceId: stageId, resourceType: "pipeline_stage", workspaceId: actor.workspaceId });
}

export async function listLeads(database: typeof db, input: { filters: LeadListFilters; membershipId: string; scope: Scope; workspaceId: string }) {
  const ownerIds = await getVisibleLeadOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  return findLeads(database, { workspaceId: input.workspaceId, ownerIds }, input.filters);
}

export async function countVisibleLeads(database: typeof db, input: { filters: Omit<LeadListFilters, "limit" | "page">; membershipId: string; scope: Scope; workspaceId: string }) {
  const ownerIds = await getVisibleLeadOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  return countLeads(database, { workspaceId: input.workspaceId, ownerIds }, input.filters);
}

export async function archiveAllPipelineLeads(database: typeof db, pipelineId: string, actor: { membershipId: string; workspaceId: string }) {
  await getPipeline(database, actor.workspaceId, pipelineId);
  const deleted = await archivePipelineLeads(database, actor.workspaceId, pipelineId);
  await createAuditLog(database, { action: "pipeline_leads.bulk_archive", actorMembershipId: actor.membershipId, metadata: { deleted }, resourceId: pipelineId, resourceType: "pipeline", workspaceId: actor.workspaceId });
  return { deleted };
}

export async function getLead(database: typeof db, input: { leadId: string; membershipId: string; scope: Scope; workspaceId: string }) {
  const ownerIds = await getVisibleLeadOwnerIds(database, input.workspaceId, input.membershipId, input.scope);
  const lead = await findLeadById(database, { workspaceId: input.workspaceId, ownerIds }, input.leadId);
  if (!lead) throw notFound("lead_not_found");
  return lead;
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
}, actor: { membershipId: string; userId: string; workspaceId: string }) {
  const stage = await findStageById(database, actor.workspaceId, input.stageId);
  if (!stage) throw notFound("stage_not_found");
  if (stage.pipelineId !== input.pipelineId) throw forbidden("stage_does_not_belong_to_pipeline");

  const lead = await createLeadRecord(database, {
    createdByMembershipId: actor.membershipId,
    customFields: input.customFields ?? {},
    description: input.description,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId ?? actor.membershipId,
    pipelineId: input.pipelineId,
    primaryContactId: input.primaryContactId,
    source: input.source,
    stageId: input.stageId,
    status: statusForStageType(stage.type),
    title: input.title,
    valueAmount: input.valueAmount ? String(input.valueAmount) : undefined,
    valueCurrency: input.valueCurrency ?? "BRL",
    workspaceId: actor.workspaceId,
  });

  if (input.tags.length > 0) await replaceLeadTags(database, lead.id, actor.workspaceId, input.tags);
  if (input.contactLinks.length > 0) await replaceLeadContactLinks(database, lead.id, input.contactLinks);

  if (lead.status !== "open") {
    const closedFields: Partial<typeof leads.$inferInsert> = { closedAt: new Date() };
    if (lead.status === "lost") closedFields.lostReason = input.lostReason;
    await updateLeadRecord(database, actor.workspaceId, lead.id, closedFields);
  }

  await createAuditLog(database, { action: `lead.${lead.status === "open" ? "create" : lead.status === "won" ? "won" : lead.status === "lost" ? "lost" : "archived"}`, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: lead.id, resourceType: "lead", workspaceId: actor.workspaceId });

  return { lead };
}

export async function updateLead(database: typeof db, leadId: string, input: Partial<Parameters<typeof createLead>[1]>, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  const existing = await getLead(database, { leadId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  if (actor.scope === "self" && existing.ownerMembershipId !== actor.membershipId) throw forbidden("lead_scope_denied");

  const tags = input.tags;
  const contactLinks = input.contactLinks;
  const payload: Partial<typeof leads.$inferInsert> = {
    customFields: input.customFields,
    description: input.description,
    organizationId: input.organizationId,
    ownerMembershipId: input.ownerMembershipId,
    pipelineId: input.pipelineId,
    primaryContactId: input.primaryContactId,
    source: input.source,
    stageId: input.stageId,
    title: input.title,
    valueAmount: input.valueAmount ? String(input.valueAmount) : undefined,
    valueCurrency: input.valueCurrency,
  };

  const lead = await updateLeadRecord(database, actor.workspaceId, leadId, payload);
  if (!lead) throw notFound("lead_not_found");

  if (tags) await replaceLeadTags(database, leadId, actor.workspaceId, tags);
  if (contactLinks) await replaceLeadContactLinks(database, leadId, contactLinks);

  await createAuditLog(database, { action: "lead.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });

  return lead;
}

export async function moveLead(database: typeof db, leadId: string, input: { lostReason?: string; stageId: string }, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  const existing = await getLead(database, { leadId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  if (actor.scope === "self" && existing.ownerMembershipId !== actor.membershipId) throw forbidden("lead_scope_denied");

  const newStage = await findStageById(database, actor.workspaceId, input.stageId);
  if (!newStage) throw notFound("stage_not_found");

  const oldStatus = existing.status;
  const oldStageId = existing.stageId;
  const newStatus = statusForStageType(newStage.type);

  const updatePayload: Partial<typeof leads.$inferInsert> = {
    closedAt: newStatus !== "open" ? new Date() : null as unknown as Date | undefined,
    lostReason: newStage.type === "lost" ? input.lostReason : null as unknown as string | undefined,
    stageId: input.stageId,
    status: newStatus,
  };

  const lead = await updateLeadRecord(database, actor.workspaceId, leadId, updatePayload);
  if (!lead) throw notFound("lead_not_found");

  await createLeadStageMovement(database, {
    fromStageId: oldStageId,
    fromStatus: oldStatus,
    leadId,
    metadata: { movedByMembershipId: actor.membershipId },
    movedByMembershipId: actor.membershipId,
    toStageId: input.stageId,
    toStatus: newStatus,
    workspaceId: actor.workspaceId,
  });

  const action = newStatus !== "open" ? (newStatus === "won" ? "lead.won" : newStatus === "lost" ? "lead.lost" : "lead.archived") : "lead.moved";
  await createAuditLog(database, { action, actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { fromStageId: oldStageId, toStageId: input.stageId, lostReason: input.lostReason }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });

  if (newStatus === "won") {
    await notifySlackLeadWon(database, { leadId, title: lead.title, valueAmount: lead.valueAmount, valueCurrency: lead.valueCurrency, workspaceId: actor.workspaceId }).catch((error) =>
      createAuditLog(database, { action: "slack.lead_won_notification_failed", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { error: error instanceof Error ? error.message : "slack_notification_failed", leadId }, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId }),
    );
  }

  if (newStatus === "open") {
    const automatedLead = await runLeadMovedAutomations(database, { fromStageId: oldStageId, leadId, pipelineId: newStage.pipelineId, toStageId: input.stageId }, actor);
    return automatedLead ?? lead;
  }

  return lead;
}

export async function archiveLead(database: typeof db, leadId: string, actor: { membershipId: string; scope: Scope; userId: string; workspaceId: string }) {
  const existing = await getLead(database, { leadId, membershipId: actor.membershipId, scope: actor.scope, workspaceId: actor.workspaceId });
  if (actor.scope === "self" && existing.ownerMembershipId !== actor.membershipId) throw forbidden("lead_scope_denied");

  const result = await archiveLeadRecord(database, actor.workspaceId, leadId);
  if (!result) throw notFound("lead_not_found");

  await createAuditLog(database, { action: "lead.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: leadId, resourceType: "lead", workspaceId: actor.workspaceId });
}

function isTerminalStageType(type: string) { return type === "won" || type === "lost" || type === "archived"; }
function statusForStageType(type: string) { return type === "won" ? "won" : type === "lost" ? "lost" : type === "archived" ? "archived" : "open"; }

export async function listLeadTags(database: typeof db, input: { search?: string; workspaceId: string }) {
  return findLeadTags(database, input.workspaceId, input.search);
}

export async function createPipelineTag(database: typeof db, input: { color: string; name: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  const tag = await createPipelineTagRecord(database, actor.workspaceId, input);
  await createAuditLog(database, { action: "pipeline_tag.create", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: tag.id, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
  return tag;
}

export async function updatePipelineTag(database: typeof db, tagId: string, input: { color?: string; name?: string }, actor: { membershipId: string; userId: string; workspaceId: string }) {
  const tag = await updatePipelineTagRecord(database, actor.workspaceId, tagId, input);
  if (!tag) throw notFound("pipeline_tag_not_found");
  await createAuditLog(database, { action: "pipeline_tag.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: tagId, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
  return tag;
}

export async function archivePipelineTag(database: typeof db, tagId: string, actor: { membershipId: string; userId: string; workspaceId: string }) {
  const tag = await archivePipelineTagRecord(database, actor.workspaceId, tagId);
  if (!tag) throw notFound("pipeline_tag_not_found");
  await createAuditLog(database, { action: "pipeline_tag.archive", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: tagId, resourceType: "pipeline_tag", workspaceId: actor.workspaceId });
}
