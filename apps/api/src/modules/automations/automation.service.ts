import { renderTemplate } from "@scalyns/email";
import { automationEventLogs, automationFlows, automationRuns, contacts, emailTemplates, leads, webhookEndpoints, type db } from "@scalyns/db";
import { and, desc, eq, isNull } from "drizzle-orm";

import { notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { sendDirectEmail } from "../email/email.service.js";
import { createLeadStageMovement, findStageById, updateLeadRecord } from "../pipelines/pipeline.repository.js";
import type { CreateAutomationInput, CreateWebhookInput, UpdateAutomationInput, UpdateWebhookInput } from "./automation.validators.js";

type Actor = { membershipId: string; workspaceId: string };
type AutomationActor = { membershipId: string; userId: string; workspaceId: string };
type WorkflowGraph = { edges?: Array<{ from?: string; to?: string }>; nodes?: WorkflowNode[] };
type WorkflowNode = { config?: Record<string, unknown>; id?: string; kind?: string; type?: string };

export async function listAutomations(database: typeof db, actor: Actor) {
  return database.select().from(automationFlows).where(and(eq(automationFlows.workspaceId, actor.workspaceId), isNull(automationFlows.archivedAt))).orderBy(desc(automationFlows.createdAt));
}

export async function getAutomation(database: typeof db, id: string, actor: Actor) {
  const [flow] = await database.select().from(automationFlows).where(and(eq(automationFlows.id, id), eq(automationFlows.workspaceId, actor.workspaceId), isNull(automationFlows.archivedAt))).limit(1);
  if (!flow) throw notFound("automation_not_found");
  return flow;
}

export async function createAutomation(database: typeof db, input: CreateAutomationInput, actor: Actor) {
  const [flow] = await database.insert(automationFlows).values({ ...input, createdByMembershipId: actor.membershipId, updatedByMembershipId: actor.membershipId, workspaceId: actor.workspaceId }).returning();
  return flow;
}

export async function updateAutomation(database: typeof db, id: string, input: UpdateAutomationInput, actor: Actor) {
  await getAutomation(database, id, actor);
  const [flow] = await database.update(automationFlows).set({ ...input, updatedAt: new Date(), updatedByMembershipId: actor.membershipId }).where(and(eq(automationFlows.id, id), eq(automationFlows.workspaceId, actor.workspaceId))).returning();
  return flow;
}

export async function archiveAutomation(database: typeof db, id: string, actor: Actor) {
  await getAutomation(database, id, actor);
  await database.update(automationFlows).set({ archivedAt: new Date(), status: "archived", updatedAt: new Date(), updatedByMembershipId: actor.membershipId }).where(and(eq(automationFlows.id, id), eq(automationFlows.workspaceId, actor.workspaceId)));
}

export async function setAutomationStatus(database: typeof db, id: string, status: "active" | "paused", actor: Actor) {
  return updateAutomation(database, id, { status }, actor);
}

export async function listAutomationRuns(database: typeof db, automationId: string, actor: Actor) {
  await getAutomation(database, automationId, actor);
  return database.select().from(automationRuns).where(and(eq(automationRuns.workspaceId, actor.workspaceId), eq(automationRuns.automationId, automationId))).orderBy(desc(automationRuns.createdAt)).limit(50);
}

export async function listWebhooks(database: typeof db, actor: Actor) {
  return database.select().from(webhookEndpoints).where(and(eq(webhookEndpoints.workspaceId, actor.workspaceId), isNull(webhookEndpoints.archivedAt))).orderBy(desc(webhookEndpoints.createdAt));
}

export async function createWebhook(database: typeof db, input: CreateWebhookInput, actor: Actor) {
  const [webhook] = await database.insert(webhookEndpoints).values({ ...input, workspaceId: actor.workspaceId }).returning();
  return webhook;
}

export async function updateWebhook(database: typeof db, id: string, input: UpdateWebhookInput, actor: Actor) {
  const [existing] = await database.select().from(webhookEndpoints).where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, actor.workspaceId), isNull(webhookEndpoints.archivedAt))).limit(1);
  if (!existing) throw notFound("webhook_not_found");
  const [webhook] = await database.update(webhookEndpoints).set({ ...input, updatedAt: new Date() }).where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, actor.workspaceId))).returning();
  return webhook;
}

export async function archiveWebhook(database: typeof db, id: string, actor: Actor) {
  await updateWebhook(database, id, { enabled: false }, actor);
  await database.update(webhookEndpoints).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.workspaceId, actor.workspaceId)));
}

export async function runLeadMovedAutomations(
  database: typeof db,
  event: { fromStageId: string; leadId: string; pipelineId: string; toStageId: string },
  actor: AutomationActor,
) {
  const flows = await database
    .select()
    .from(automationFlows)
    .where(and(eq(automationFlows.workspaceId, actor.workspaceId), eq(automationFlows.triggerType, "lead.moved"), eq(automationFlows.status, "active"), isNull(automationFlows.archivedAt)));

  await database.insert(automationEventLogs).values({
    eventType: "lead.moved",
    payload: event,
    resourceId: event.leadId,
    resourceType: "lead",
    source: "crm",
    workspaceId: actor.workspaceId,
  });

  let lastLead: typeof leads.$inferSelect | null = null;

  for (const flow of flows) {
    const graph = readGraph(flow.triggerConfig);
    const trigger = findMatchingLeadMovedTrigger(graph, event);
    if (!trigger) continue;

    const actions = reachableActions(graph, trigger);
    if (actions.length === 0) {
      await recordAutomationRun(database, flow.id, "skipped", event, actor.workspaceId, { reason: "no_reachable_actions" });
      continue;
    }

      try {
        const outputActions: Array<Record<string, unknown>> = [];
        for (const action of actions) {
          if (action.type === "move_lead") {
            const moved = await executeMoveLeadAction(database, action, event.leadId, actor);
            if (moved) lastLead = moved;
            outputActions.push({ leadId: event.leadId, moved: Boolean(moved), type: action.type });
          }
          if (action.type === "send_email") {
            const message = await executeSendEmailAction(database, action, event.leadId, actor);
            outputActions.push({ leadId: event.leadId, messageId: message?.id, status: message?.status, type: action.type });
          }
        }
        await recordAutomationRun(database, flow.id, "success", event, actor.workspaceId, { actions: outputActions });
    } catch (error) {
      await recordAutomationRun(database, flow.id, "failed", event, actor.workspaceId, {}, error instanceof Error ? error.message : "automation_failed");
    }
  }

  return lastLead;
}

function readGraph(config: Record<string, unknown>): WorkflowGraph {
  const graph = config.graph as WorkflowGraph | undefined;
  return { edges: Array.isArray(graph?.edges) ? graph.edges : [], nodes: Array.isArray(graph?.nodes) ? graph.nodes : [] };
}

function findMatchingLeadMovedTrigger(graph: WorkflowGraph, event: { fromStageId: string; pipelineId: string; toStageId: string }) {
  return (graph.nodes ?? []).find((node) => {
    if (node.kind !== "trigger" || node.type !== "lead.moved") return false;
    const config = node.config ?? {};
    const pipelineId = stringConfig(config, "pipelineId");
    const toStageId = stringConfig(config, "toStageId");
    const fromStageId = stringConfig(config, "fromStageId");
    if (pipelineId && pipelineId !== event.pipelineId) return false;
    if (toStageId && toStageId !== event.toStageId) return false;
    if (fromStageId && fromStageId !== event.fromStageId) return false;
    return true;
  });
}

function reachableActions(graph: WorkflowGraph, trigger: WorkflowNode) {
  const nodes = graph.nodes ?? [];
  const edges = graph.edges ?? [];
  const visited = new Set<string>();
  const queue = trigger.id ? [trigger.id] : [];
  const actions: WorkflowNode[] = [];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodes.find((item) => item.id === id);
    if (node?.kind === "action") actions.push(node);
    for (const edge of edges.filter((item) => item.from === id)) {
      if (edge.to && !visited.has(edge.to)) queue.push(edge.to);
    }
  }

  return actions;
}

async function executeMoveLeadAction(database: typeof db, action: WorkflowNode, leadId: string, actor: AutomationActor) {
  const stageId = stringConfig(action.config ?? {}, "stageId");
  if (!stageId) throw new Error("automation_move_lead_stage_required");

  const [existing] = await database.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, actor.workspaceId), isNull(leads.archivedAt))).limit(1);
  if (!existing) throw new Error("lead_not_found");
  if (existing.stageId === stageId) return null;

  const stage = await findStageById(database, actor.workspaceId, stageId);
  if (!stage) throw new Error("stage_not_found");

  const newStatus = statusForStageType(stage.type);
  const payload: Partial<typeof leads.$inferInsert> = {
    closedAt: newStatus !== "open" ? new Date() : null,
    lostReason: stage.type === "lost" ? "Moved by automation" : null,
    pipelineId: stage.pipelineId,
    stageId,
    status: newStatus,
  };
  const updated = await updateLeadRecord(database, actor.workspaceId, leadId, payload);
  if (!updated) throw new Error("lead_not_found");

  await createLeadStageMovement(database, {
    fromStageId: existing.stageId,
    fromStatus: existing.status,
    leadId,
    metadata: { automation: true, movedByMembershipId: actor.membershipId },
    movedByMembershipId: actor.membershipId,
    toStageId: stageId,
    toStatus: newStatus,
    workspaceId: actor.workspaceId,
  });

  await createAuditLog(database, {
    action: newStatus === "won" ? "lead.won" : newStatus === "lost" ? "lead.lost" : newStatus === "archived" ? "lead.archived" : "lead.moved",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { automation: true, fromStageId: existing.stageId, toStageId: stageId },
    resourceId: leadId,
    resourceType: "lead",
    workspaceId: actor.workspaceId,
  });

  return updated;
}

async function executeSendEmailAction(database: typeof db, action: WorkflowNode, leadId: string, actor: AutomationActor) {
  const config = action.config ?? {};
  const accountId = stringConfig(config, "accountId");
  if (!accountId) throw new Error("automation_send_email_account_required");

  const [lead] = await database.select().from(leads).where(and(eq(leads.id, leadId), eq(leads.workspaceId, actor.workspaceId), isNull(leads.archivedAt))).limit(1);
  if (!lead) throw new Error("lead_not_found");
  if (!lead.primaryContactId) throw new Error("automation_send_email_contact_required");

  const [contact] = await database.select().from(contacts).where(and(eq(contacts.id, lead.primaryContactId), eq(contacts.workspaceId, actor.workspaceId), isNull(contacts.archivedAt))).limit(1);
  if (!contact?.primaryEmail) throw new Error("automation_send_email_recipient_required");

  const templateId = stringConfig(config, "templateId");
  const template = templateId ? await getEmailTemplate(database, templateId, actor.workspaceId) : null;
  const variables = {
    contact: { email: contact.primaryEmail, firstName: contact.firstName, fullName: contact.fullName, lastName: contact.lastName },
    lead: { id: lead.id, title: lead.title },
    workspace: { id: actor.workspaceId },
  };
  const subjectTemplate = stringConfig(config, "subject") ?? template?.subject;
  const textTemplate = stringConfig(config, "textBody") ?? template?.textBody ?? undefined;
  const htmlTemplate = stringConfig(config, "htmlBody") ?? template?.htmlBody ?? template?.textBody ?? undefined;
  if (!subjectTemplate) throw new Error("automation_send_email_subject_required");
  if (!textTemplate && !htmlTemplate) throw new Error("automation_send_email_body_required");

  return sendDirectEmail(database, {
    accountId,
    bcc: [],
    cc: [],
    contactId: contact.id,
    htmlBody: htmlTemplate ? renderTemplate(htmlTemplate, variables) : undefined,
    leadId,
    organizationId: contact.organizationId ?? undefined,
    subject: renderTemplate(subjectTemplate, variables),
    textBody: textTemplate ? renderTemplate(textTemplate, variables) : undefined,
    to: [{ email: contact.primaryEmail, name: contact.fullName ?? contact.firstName ?? undefined }],
  }, actor);
}

async function getEmailTemplate(database: typeof db, templateId: string, workspaceId: string) {
  const [template] = await database.select().from(emailTemplates).where(and(eq(emailTemplates.id, templateId), eq(emailTemplates.workspaceId, workspaceId), isNull(emailTemplates.archivedAt))).limit(1);
  if (!template) throw new Error("email_template_not_found");
  return template;
}

async function recordAutomationRun(database: typeof db, automationId: string, status: string, event: { leadId: string }, workspaceId: string, output: Record<string, unknown>, error?: string) {
  await database.insert(automationRuns).values({
    automationId,
    error,
    eventType: "lead.moved",
    input: event,
    output,
    resourceId: event.leadId,
    resourceType: "lead",
    status,
    workspaceId,
  });
}

function stringConfig(config: Record<string, unknown>, key: string) {
  const value = config[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function statusForStageType(type: string) {
  return type === "won" ? "won" : type === "lost" ? "lost" : type === "archived" ? "archived" : "open";
}
