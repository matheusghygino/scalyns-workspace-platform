import { renderTemplate } from "@scalyns/email";
import { aiRules, automationEventLogs, automationFlows, automationRunSteps, automationRuns, communicationChannels, connectorConfigs, contacts, emailAccounts, emailTemplates, leads, marketingSequences, pipelineStages, pipelines, users, webhookEndpoints, workspaceMemberships, type db } from "@scalyns/db";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";

import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { hasPermission } from "../../shared/rbac/permission-checks.js";
import { canReadResource, resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { integrationReadWhere } from "../integrations/integration.policy.js";
import { automationDefinitionSchema, type AutomationDefinition } from "./automation.definition.js";
import { automationDefinitionForFlow } from "./automation.events.js";
import { isValidTimezone, nextAutomationSchedule } from "./automation.schedule.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { listEmailAccounts, sendDirectEmail } from "../email/email.service.js";
import { createLeadStageMovement, findStageById, updateLeadRecord } from "../pipelines/pipeline.repository.js";
import type { CreateAutomationInput, CreateWebhookInput, UpdateAutomationInput, UpdateWebhookInput } from "./automation.validators.js";

type Actor = { membershipId: string; workspaceId: string };
type AutomationActor = { membershipId: string; userId: string; workspaceId: string };
type WorkflowGraph = { edges?: Array<{ from?: string; to?: string }>; nodes?: WorkflowNode[] };
type WorkflowNode = { config?: Record<string, unknown>; id?: string; kind?: string; type?: string };

export function automationDefinitionForResponse(definition: AutomationDefinition | null) {
  if (!definition) return null;
  const redactStep = (step: AutomationDefinition["steps"][number]): AutomationDefinition["steps"][number] => step.type === "http_request" ? { ...step, config: { ...step.config, ...(step.config.secret ? { secret: "********" } : {}) } } : step.type === "branch" ? { ...step, config: { ...step.config, then: step.config.then.map(redactStep as never), else: step.config.else.map(redactStep as never) } } : step;
  return { ...definition, steps: definition.steps.map(redactStep) };
}

export function automationDto<T extends { actions: Array<Record<string, unknown>>; definition: Record<string, unknown>; triggerConfig: Record<string, unknown>; triggerType: string }>(flow: T) {
  return { ...flow, definition: automationDefinitionForResponse(automationDefinitionForFlow(flow)), engine: flow.triggerConfig.engine === "v2" ? "v2" : "legacy" };
}

function restoreDefinitionSecrets(incoming: AutomationDefinition, existing: AutomationDefinition | null) {
  if (!existing) return incoming;
  const secrets = new Map<string, string>();
  const collect = (steps: AutomationDefinition["steps"]) => { for (const step of steps) { if (step.type === "http_request" && typeof step.config.secret === "string") secrets.set(step.id, step.config.secret); if (step.type === "branch") { collect(step.config.then as never); collect(step.config.else as never); } } };
  collect(existing.steps);
  const restoreStep = (step: AutomationDefinition["steps"][number]): AutomationDefinition["steps"][number] => {
    if (step.type === "branch") return { ...step, config: { ...step.config, then: step.config.then.map(restoreStep as never), else: step.config.else.map(restoreStep as never) } };
    if (step.type !== "http_request" || (step.config.secret && step.config.secret !== "********")) return step;
    return { ...step, config: { ...step.config, ...(secrets.has(step.id) ? { secret: secrets.get(step.id) } : {}) } };
  };
  return { ...incoming, steps: incoming.steps.map(restoreStep) };
}

export async function listAutomations(database: typeof db, actor: Actor) {
  const flows = await database.select().from(automationFlows).where(and(eq(automationFlows.workspaceId, actor.workspaceId), isNull(automationFlows.archivedAt))).orderBy(desc(automationFlows.createdAt));
  const statRows = await database.select({
    automationId: automationRuns.automationId,
    lastRunAt: sql<string | null>`max(${automationRuns.createdAt})`,
    runCount: count(),
  }).from(automationRuns).where(eq(automationRuns.workspaceId, actor.workspaceId)).groupBy(automationRuns.automationId);
  const stats = new Map(statRows.map((row) => [row.automationId, { lastRunAt: row.lastRunAt, runCount: Number(row.runCount) }]));
  return flows.map((flow) => ({ ...automationDto(flow), stats: stats.get(flow.id) ?? { lastRunAt: null, runCount: 0 } }));
}

export async function listRecentAutomationRuns(database: typeof db, workspaceId: string, limit = 30) {
  const rows = await database.select({ automationName: automationFlows.name, run: automationRuns })
    .from(automationRuns)
    .leftJoin(automationFlows, eq(automationRuns.automationId, automationFlows.id))
    .where(eq(automationRuns.workspaceId, workspaceId))
    .orderBy(desc(automationRuns.createdAt))
    .limit(limit);
  return rows.map((row) => ({ ...row.run, automationName: row.automationName ?? null }));
}

export async function getAutomation(database: typeof db, id: string, actor: Actor) {
  const [flow] = await database.select().from(automationFlows).where(and(eq(automationFlows.id, id), eq(automationFlows.workspaceId, actor.workspaceId), isNull(automationFlows.archivedAt))).limit(1);
  if (!flow) throw notFound("automation_not_found");
  return flow;
}

export async function getAutomationDto(database: typeof db, id: string, actor: Actor) {
  return automationDto(await getAutomation(database, id, actor));
}

export async function automationOptions(database: typeof db, actor: Actor) {
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const can = (permission: string) => hasPermission(access.permissions, permission);
  const pipelineRows = await database.select().from(pipelines).where(and(eq(pipelines.workspaceId, actor.workspaceId), isNull(pipelines.archivedAt))).orderBy(asc(pipelines.name));
  const visiblePipelines = pipelineRows.filter((pipeline) => canReadResource(access, pipeline));
  const stages = visiblePipelines.length ? await database.select({ id: pipelineStages.id, name: pipelineStages.name, pipelineId: pipelineStages.pipelineId, type: pipelineStages.type, order: pipelineStages.order }).from(pipelineStages).where(and(eq(pipelineStages.workspaceId, actor.workspaceId), inArray(pipelineStages.pipelineId, visiblePipelines.map((pipeline) => pipeline.id)), isNull(pipelineStages.archivedAt))).orderBy(asc(pipelineStages.order)) : [];
  const accounts = can("email.accounts.read.workspace") || can("email.messages.send.self") ? await listEmailAccounts(database, actor) : [];
  const templates = can("email.templates.read.workspace") ? await database.select({ id: emailTemplates.id, name: emailTemplates.name, subject: emailTemplates.subject }).from(emailTemplates).where(and(eq(emailTemplates.workspaceId, actor.workspaceId), isNull(emailTemplates.archivedAt))).orderBy(asc(emailTemplates.name)).limit(200) : [];
  const channels = await database.select({ id: communicationChannels.id, label: communicationChannels.label, address: communicationChannels.address, provider: communicationChannels.provider }).from(communicationChannels).where(and(eq(communicationChannels.workspaceId, actor.workspaceId), eq(communicationChannels.provider, "quo"), isNull(communicationChannels.archivedAt), integrationReadWhere(actor.workspaceId, "communications.read", communicationChannels.connectorConfigId)));
  const slack = await database.select({ id: connectorConfigs.id, label: connectorConfigs.label }).from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.connectorKey, "slack"), eq(connectorConfigs.status, "connected"), eq(connectorConfigs.enabled, true), isNull(connectorConfigs.disconnectedAt))).orderBy(asc(connectorConfigs.label));
  const rules = can("ai.analyses.read") ? await database.select({ id: aiRules.id, name: aiRules.name }).from(aiRules).where(eq(aiRules.workspaceId, actor.workspaceId)).orderBy(asc(aiRules.name)).limit(200) : [];
  const members = can("memberships.read.workspace") ? await database.select({ id: workspaceMemberships.id, name: users.name, email: users.email }).from(workspaceMemberships).innerJoin(users, eq(workspaceMemberships.userId, users.id)).where(and(eq(workspaceMemberships.workspaceId, actor.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).orderBy(asc(users.name)).limit(200) : [];
  const sequenceOptions = can("email.sequences.read.workspace") ? await database.select({ id: marketingSequences.id, name: marketingSequences.name, status: marketingSequences.status }).from(marketingSequences).where(and(eq(marketingSequences.workspaceId, actor.workspaceId), isNull(marketingSequences.archivedAt))).orderBy(asc(marketingSequences.name)).limit(200) : [];
  return {
    pipelines: visiblePipelines.map((pipeline) => ({ id: pipeline.id, name: pipeline.name })),
    stages,
    emailAccounts: accounts.map((account) => ({ id: account.id, label: account.displayName ? `${account.displayName} <${account.email}>` : account.email })),
    emailTemplates: templates,
    channels: channels.map((channel) => ({ id: channel.id, label: `${channel.label}${channel.address ? ` ? ${channel.address}` : ""}` })),
    slackConnections: slack,
    aiRules: rules,
    members,
    marketingSequences: sequenceOptions,
  };
}

export async function createAutomation(database: typeof db, input: CreateAutomationInput, actor: Actor) {
  if (input.definition) await validateAutomationDefinition(database, actor.workspaceId, input.definition, input.status === "active");
  const [flow] = await database.insert(automationFlows).values({
    ...input,
    actions: input.definition ? [] : input.actions,
    conditions: input.definition ? [] : input.conditions,
    definition: input.definition ?? {},
    triggerConfig: input.definition ? { engine: "v2" } : input.triggerConfig,
    triggerType: input.definition?.trigger.type ?? input.triggerType!,
    runAsMembershipId: actor.membershipId,
    activatedAt: input.status === "active" ? new Date() : null,
    nextRunAt: input.status === "active" ? nextAutomationSchedule(input.definition ?? null) : null,
    version: 1,
    createdByMembershipId: actor.membershipId,
    updatedByMembershipId: actor.membershipId,
    workspaceId: actor.workspaceId,
  }).returning();
  return flow!;
}

export async function updateAutomation(database: typeof db, id: string, input: UpdateAutomationInput, actor: Actor) {
  const existing = await getAutomation(database, id, actor);
  if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) throw conflict("automation_changed");
  if (input.definition) input = { ...input, definition: restoreDefinitionSecrets(input.definition, automationDefinitionForFlow(existing)) };
  const activatingV2 = input.status === "active" && existing.triggerConfig.engine === "v2";
  const definitionToActivate = input.definition ?? (activatingV2 ? automationDefinitionForFlow(existing) : null);
  if (input.definition) await validateAutomationDefinition(database, actor.workspaceId, input.definition, input.status === "active");
  else if (activatingV2) {
    if (!definitionToActivate) throw badRequest("automation_definition_invalid");
    await validateAutomationDefinition(database, actor.workspaceId, definitionToActivate, true);
  }
  const { expectedVersion: _expectedVersion, ...values } = input;
  void _expectedVersion;
  const activates = input.status === "active" && existing.status !== "active";
  const [flow] = await database.update(automationFlows).set({
    ...values,
    ...(input.definition ? { actions: [], conditions: [], definition: input.definition, triggerConfig: { engine: "v2" }, triggerType: input.definition.trigger.type } : {}),
    runAsMembershipId: existing.runAsMembershipId ?? actor.membershipId,
    activatedAt: activates ? existing.activatedAt ?? new Date() : existing.activatedAt,
    nextRunAt: (input.status === "active" || (input.status === undefined && existing.status === "active")) ? (activatingV2 || input.definition ? nextAutomationSchedule(definitionToActivate) : existing.nextRunAt ?? nextAutomationSchedule(definitionToActivate)) : existing.nextRunAt,
    version: existing.version + 1,
    updatedAt: new Date(),
    updatedByMembershipId: actor.membershipId,
  }).where(and(eq(automationFlows.id, id), eq(automationFlows.workspaceId, actor.workspaceId), eq(automationFlows.version, existing.version))).returning();
  if (!flow) throw conflict("automation_changed");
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

export async function getAutomationRun(database: typeof db, runId: string, actor: Actor) {
  const [run] = await database.select().from(automationRuns).where(and(eq(automationRuns.id, runId), eq(automationRuns.workspaceId, actor.workspaceId))).limit(1);
  if (!run) throw notFound("automation_run_not_found");
  const steps = await database.select({ id: automationRunSteps.id, stepId: automationRunSteps.stepId, stepType: automationRunSteps.stepType, status: automationRunSteps.status, attempt: automationRunSteps.attempt, effectStarted: automationRunSteps.effectStarted, output: automationRunSteps.output, errorCode: automationRunSteps.errorCode, startedAt: automationRunSteps.startedAt, completedAt: automationRunSteps.completedAt }).from(automationRunSteps).where(and(eq(automationRunSteps.workspaceId, actor.workspaceId), eq(automationRunSteps.runId, runId))).orderBy(automationRunSteps.startedAt);
  return { run: { ...run, definitionSnapshot: undefined }, steps };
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
    // Flows saved by the v2 engine are executed by the durable worker, never by this inline legacy path.
    if (flow.triggerConfig.engine === "v2") continue;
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

export async function validateAutomationDefinition(database: typeof db, workspaceId: string, definition: AutomationDefinition, activating = false) {
  const parsed = automationDefinitionSchema.safeParse(definition);
  if (!parsed.success) throw badRequest("automation_definition_invalid");
  const value = parsed.data;
  const allSteps = value.steps.flatMap((step) => step.type === "branch" ? [...step.config.then, ...step.config.else] : [step]);
  const stageIds = [...new Set([
    value.trigger.stageId, value.trigger.fromStageId,
    ...allSteps.flatMap((step) => step.type === "move_stage" ? [step.config.stageId] : []),
  ].filter((id): id is string => Boolean(id)))];
  if (stageIds.length) {
    const stages = await database.select({ id: pipelineStages.id, pipelineId: pipelineStages.pipelineId }).from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspaceId), inArray(pipelineStages.id, stageIds), isNull(pipelineStages.archivedAt)));
    if (stages.length !== stageIds.length) throw badRequest("automation_stage_not_found");
    const stageById = new Map(stages.map((stage) => [stage.id, stage]));
    if (value.trigger.pipelineId && stages.some((stage) => stageIds.includes(stage.id) && [value.trigger.stageId, value.trigger.fromStageId].includes(stage.id) && stage.pipelineId !== value.trigger.pipelineId)) throw badRequest("automation_stage_pipeline_mismatch");
    for (const step of allSteps) {
      if (step.type !== "move_stage" || !step.config.pipelineId) continue;
      if (stageById.get(step.config.stageId)?.pipelineId !== step.config.pipelineId) throw badRequest("automation_stage_pipeline_mismatch");
    }
  }
  for (const step of allSteps) {
    if (step.type === "send_email") {
      const [account] = await database.select({ id: emailAccounts.id }).from(emailAccounts).where(and(eq(emailAccounts.id, step.config.accountId), eq(emailAccounts.workspaceId, workspaceId), isNull(emailAccounts.archivedAt))).limit(1);
      if (!account) throw badRequest("automation_email_account_not_found");
      if (step.config.templateId) {
        const [template] = await database.select({ id: emailTemplates.id }).from(emailTemplates).where(and(eq(emailTemplates.id, step.config.templateId), eq(emailTemplates.workspaceId, workspaceId), isNull(emailTemplates.archivedAt))).limit(1);
        if (!template) throw badRequest("automation_email_template_not_found");
      }
    }
    if (step.type === "send_sms") {
      const [channel] = await database.select({ id: communicationChannels.id }).from(communicationChannels).where(and(eq(communicationChannels.id, step.config.channelId), eq(communicationChannels.workspaceId, workspaceId), eq(communicationChannels.provider, "quo"), isNull(communicationChannels.archivedAt))).limit(1);
      if (!channel) throw badRequest("automation_sms_channel_not_found");
    }
    if (step.type === "notify_slack" && step.config.connectionId) {
      const [connection] = await database.select({ id: connectorConfigs.id }).from(connectorConfigs).where(and(eq(connectorConfigs.id, step.config.connectionId), eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "slack"))).limit(1);
      if (!connection) throw badRequest("automation_slack_connection_not_found");
    }
    if (step.type === "run_ai_analysis") {
      const [rule] = await database.select({ id: aiRules.id }).from(aiRules).where(and(eq(aiRules.id, step.config.ruleId), eq(aiRules.workspaceId, workspaceId))).limit(1);
      if (!rule) throw badRequest("automation_ai_rule_not_found");
    }
    if (step.type === "enroll_in_sequence" || step.type === "cancel_sequence_enrollment") {
      const [sequence] = await database.select({ id: marketingSequences.id, status: marketingSequences.status }).from(marketingSequences).where(and(eq(marketingSequences.id, step.config.sequenceId), eq(marketingSequences.workspaceId, workspaceId), isNull(marketingSequences.archivedAt))).limit(1);
      if (!sequence) throw badRequest("automation_sequence_not_found");
      if (activating && step.type === "enroll_in_sequence" && sequence.status !== "active") throw badRequest("automation_sequence_not_active");
    }
    if (step.type === "http_request") {
      let url: URL;
      try { url = new URL(step.config.url); } catch { throw badRequest("automation_webhook_url_invalid"); }
      if (url.protocol !== "https:" || url.username || url.password || url.hostname === "localhost" || url.hostname.endsWith(".local")) throw badRequest("automation_webhook_url_invalid");
    }
  }
  if (value.trigger.type === "schedule.daily") {
    if (!value.trigger.time) throw badRequest("automation_schedule_time_required");
    if (value.trigger.timezone && !isValidTimezone(value.trigger.timezone)) throw badRequest("automation_schedule_timezone_invalid");
  }
  if (activating) {
    if (!value.steps.length) throw badRequest("automation_steps_required");
    if (!["manual", "lead.created", "lead.moved", "lead.stage_dwell", "lead.status_changed", "lead.field_changed", "activity.completed", "communication.inbound", "schedule.daily"].includes(value.trigger.type)) throw badRequest("automation_trigger_invalid");
  }
  return value;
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
