import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  aiAnalyses,
  aiReconciliationItems,
  aiReconciliationRuns,
  aiRules,
  communicationChannels,
  communicationConversations,
  connectorConfigs,
  fieldDefinitions,
  integrationEvents,
  integrationJobs,
  leads,
  pipelineStages,
  workspaceMemberships,
  users,
  type db,
} from "@scalyns/db";
import type { AiRule, AiRuleInput, AiSettings } from "@scalyns/api-contracts";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { getLead, getPipeline, listPipelines } from "../pipelines/pipeline.service.js";
import { aiBudget, aiUsageSummary } from "./ai.budget.js";
import { aiLeadHash, localAiCommunication } from "./ai.context.js";
import {
  aiRuleConnections,
  assertAiActor,
  findAiRule,
  type AiActor,
  type AiRuleRecord,
} from "./ai.policy.js";
import { aiConfigSchema, aiModel, aiPromptVersion, aiRuleSchema, groqModels } from "./ai.validators.js";
import { aiPlannerBoards, assertAiPlannerBoard } from "./ai.planner.js";
import { isOperationalLead } from "../pipelines/pipeline.lifecycle.js";
import { addCalendarDays, calendarDateInTimezone, defaultScanWindow, resolveScanWindow, type ScanWindowConfig } from "./ai.window.js";

export function aiRuleDto(rule: AiRuleRecord): AiRule {
  return {
    id: rule.id,
    name: rule.name,
    connectionId: rule.connectionId,
    sourceConnectionId: rule.sourceConnectionId,
    pipelineId: rule.pipelineId,
    runAsMembershipId: rule.runAsMembershipId,
    enabled: rule.enabled,
    scheduleEnabled: rule.scheduleEnabled,
    config: aiConfigSchema.parse(rule.config),
    version: rule.version,
    updatedAt: rule.updatedAt.toISOString(),
  };
}
export async function aiFieldCatalog(database: typeof db, workspaceId: string, entityType: "lead" | "contact" = "lead") {
  const rows = await database
    .select()
    .from(fieldDefinitions)
    .where(
      and(
        eq(fieldDefinitions.entityType, entityType),
        eq(fieldDefinitions.isSystem, false),
        or(eq(fieldDefinitions.workspaceId, workspaceId), isNull(fieldDefinitions.workspaceId)),
      ),
    )
    .orderBy(asc(fieldDefinitions.order));
  return rows.filter(
    (field) =>
      [
        "text",
        "textarea",
        "number",
        "boolean",
        "select",
        "multi_select",
        "date",
        "email",
        "url",
      ].includes(field.dataType) &&
      /^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(field.key) &&
      !["constructor", "prototype"].includes(field.key),
  );
}
async function validateAiRule(database: typeof db, input: AiRuleInput, actor: AiActor) {
  await getPipeline(database, actor.workspaceId, input.pipelineId, actor.membershipId);
  if (input.config.planner?.workRequests) await assertAiPlannerBoard(database, actor, input.config.planner.workRequestBoardId);
  if (input.config.planner?.autoCreateActivities && (!input.config.planner.activities || input.config.mode !== "automatic")) throw badRequest("ai_planner_not_authorized");
  const [connection, source] = await Promise.all([
    database
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, input.connectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .limit(1),
    database
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, input.sourceConnectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .limit(1),
  ]);
  if (
    !["openai", "deepseek", "groq", "openrouter"].includes(connection[0]?.connectorKey ?? "") ||
    source[0]?.connectorKey !== "quo"
  )
    throw badRequest("ai_provider_invalid");
  const provider = connection[0]?.connectorKey;
  const validModel =
    provider === "openai"
      ? input.config.model === aiModel
      : provider === "deepseek"
        ? input.config.model.startsWith("deepseek-")
        : provider === "groq"
          ? (groqModels as readonly string[]).includes(input.config.model)
          : input.config.model === "openai/gpt-oss-20b:free";
  if (!validModel) throw badRequest("ai_model_provider_mismatch");
  const channels = await database
    .select({ id: communicationChannels.id })
    .from(communicationChannels)
    .where(
      and(
        eq(communicationChannels.workspaceId, actor.workspaceId),
        eq(communicationChannels.connectorConfigId, input.sourceConnectionId),
        eq(communicationChannels.provider, "quo"),
        inArray(communicationChannels.id, input.config.channelIds),
        isNull(communicationChannels.archivedAt),
      ),
    );
  if (channels.length !== new Set(input.config.channelIds).size)
    throw badRequest("ai_channel_not_authorized");
  for (const mapping of input.config.reporting?.channelRoles ?? []) {
    if (!input.config.channelIds.includes(mapping.channelId)) continue;
    if (mapping.ownerMembershipId) {
      const [owner] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(and(
        eq(workspaceMemberships.id, mapping.ownerMembershipId), eq(workspaceMemberships.workspaceId, actor.workspaceId),
        eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt),
      ));
      if (!owner) throw badRequest("invalid_owner_membership");
    }
  }
  const fields = await aiFieldCatalog(database, actor.workspaceId);
  const contactFields = await aiFieldCatalog(database, actor.workspaceId, "contact");
  if (
    input.config.allowedFields.some(
      (key) => key !== "description" && !fields.some((field) => `custom.${field.key}` === key),
    ) ||
    (input.config.allowedContactFields ?? []).some(
      (key) => key !== "description" && !contactFields.some((field) => `custom.${field.key}` === key),
    )
  )
    throw badRequest("ai_field_not_authorized");
  const stages = await database
    .select()
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.workspaceId, actor.workspaceId),
        eq(pipelineStages.pipelineId, input.pipelineId),
        isNull(pipelineStages.archivedAt),
      ),
    );
  for (const transition of input.config.transitions) {
    const from = stages.find((stage) => stage.id === transition.fromStageId);
    const to = stages.find((stage) => stage.id === transition.toStageId);
    if (!from || !to || from.type !== "open" || to.type !== "open" || to.order <= from.order)
      throw badRequest("ai_transition_not_authorized");
  }
  for (const mapping of input.config.reconciliation.stageMappings) {
    const stage = stages.find((candidate) => candidate.id === mapping.stageId);
    const terminal = mapping.outcome === "won" || mapping.outcome === "lost";
    if (!stage || (terminal ? stage.type !== mapping.outcome : stage.type !== "open"))
      throw badRequest("ai_stage_mapping_not_authorized");
  }
  if (input.enabled)
    await aiRuleConnections(database, { ...input, workspaceId: actor.workspaceId }, "analyze");
}
export async function saveAiRule(
  database: typeof db,
  raw: AiRuleInput,
  actor: AiActor,
  existing?: { id: string; expectedVersion: number },
) {
  await assertAiActor(database, actor, "run", true);
  const input = aiRuleSchema.parse(raw);
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    // Same lock order as the worker: OpenAI connection, rule, analysis, lead, source connection.
    await tx
      .select({ id: connectorConfigs.id })
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, input.connectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    const current = existing ? await findAiRule(database, actor.workspaceId, existing.id) : null;
    if (
      current &&
      (current.connectionId !== input.connectionId ||
        current.sourceConnectionId !== input.sourceConnectionId ||
        current.pipelineId !== input.pipelineId)
    )
      throw badRequest("ai_rule_binding_immutable");
    if (current && current.version !== existing?.expectedVersion) throw conflict("ai_rule_changed");
    const previousConfig = current ? aiConfigSchema.parse(current.config) : null;
    input.config.reconciliation.activatedAt = input.config.reconciliation.enabled && !previousConfig?.reconciliation.enabled
      ? new Date().toISOString() : previousConfig?.reconciliation.activatedAt ?? null;
    await validateAiRule(database, input, actor);
    const values = {
      ...input,
      workspaceId: actor.workspaceId,
      runAsMembershipId: actor.membershipId,
      updatedAt: new Date(),
      activatedAt:
        !current?.enabled || (!current.scheduleEnabled && input.scheduleEnabled)
          ? new Date()
          : current.activatedAt,
    };
    const [rule] = current
      ? await tx
          .update(aiRules)
          .set({ ...values, version: current.version + 1 })
          .where(
            and(
              eq(aiRules.id, current.id),
              eq(aiRules.workspaceId, actor.workspaceId),
              eq(aiRules.version, current.version),
            ),
          )
          .returning()
      : await tx.insert(aiRules).values(values).returning();
    if (!rule) throw conflict("ai_rule_changed");
    await createAuditLog(database, {
      action: current ? "ai.rule.updated" : "ai.rule.created",
      workspaceId: actor.workspaceId,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceType: "ai_rule",
      resourceId: rule.id,
      metadata: {
        version: rule.version,
        enabled: rule.enabled,
        scheduleEnabled: rule.scheduleEnabled,
        mode: input.config.mode,
        runAsMembershipId: actor.membershipId,
      },
    });
    return aiRuleDto(rule);
  });
}
export async function getAiSettings(
  database: typeof db,
  actor: AiActor,
  runtimeEnabled: boolean,
): Promise<AiSettings> {
  const access = await assertAiActor(database, actor, "read");
  const pipelines = await listPipelines(database, actor.workspaceId, actor.membershipId);
  const pipelineIds = pipelines.map((pipeline) => pipeline.id);
  const rules = pipelineIds.length
    ? await database
        .select()
        .from(aiRules)
        .where(
          and(eq(aiRules.workspaceId, actor.workspaceId), inArray(aiRules.pipelineId, pipelineIds)),
        )
        .orderBy(desc(aiRules.updatedAt))
    : [];
  const connections = access.isAdmin
    ? await database
        .select()
        .from(connectorConfigs)
        .where(
          and(
            eq(connectorConfigs.workspaceId, actor.workspaceId),
            inArray(connectorConfigs.connectorKey, [
              "openai",
              "deepseek",
              "groq",
              "openrouter",
              "quo",
            ]),
          ),
        )
    : [];
  const channels = access.isAdmin
    ? await database
        .select()
        .from(communicationChannels)
        .where(
          and(
            eq(communicationChannels.workspaceId, actor.workspaceId),
            eq(communicationChannels.provider, "quo"),
            isNull(communicationChannels.archivedAt),
          ),
        )
    : [];
  const stages = pipelineIds.length
    ? await database
        .select()
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, actor.workspaceId),
            inArray(pipelineStages.pipelineId, pipelineIds),
            isNull(pipelineStages.archivedAt),
          ),
        )
    : [];
  const fields = await aiFieldCatalog(database, actor.workspaceId);
  const contactFields = await aiFieldCatalog(database, actor.workspaceId, "contact");
  return {
    runtimeEnabled,
    canManage: access.isAdmin && hasPermission(access.permissions, "integrations.manage.workspace"),
    rules: rules.map(aiRuleDto),
    models: [
      { id: aiModel, label: "GPT-5.4 Mini · 2026-03-17" },
      { id: "deepseek-chat", label: "DeepSeek Chat" },
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner" },
      { id: "openai/gpt-oss-20b", label: "Groq · GPT OSS 20B" },
      { id: "openai/gpt-oss-120b", label: "Groq · GPT OSS 120B" },
      { id: "qwen/qwen3.8-27b", label: "Groq · Qwen 3.8 27B" },
      { id: "openai/gpt-oss-20b:free", label: "OpenRouter · GPT OSS 20B Free" },
    ],
    connections: await Promise.all(
      connections.map(async (connection) => ({
        id: connection.id,
        label: connection.label,
        provider: connection.connectorKey,
        verified:
          !connection.credentialTestRequired &&
          Boolean(connection.lastTestedAt) &&
          !connection.lastTestError,
        active:
          connection.enabled &&
          connection.status === "connected" &&
          !connection.pausedAt &&
          !connection.disconnectedAt,
        version: connection.version,
        ...(["openai", "deepseek", "groq", "openrouter"].includes(connection.connectorKey)
          ? {
              budget: aiBudget(connection.config),
              usage: await aiUsageSummary(database, actor.workspaceId, connection.id),
            }
          : {}),
      })),
    ),
    channels: channels
      .filter((channel) => channel.connectorConfigId)
      .map((channel) => ({
        id: channel.id,
        connectionId: channel.connectorConfigId!,
        label: channel.label,
        address: channel.address,
      })),
    pipelines: pipelines.map(({ id, name }) => ({ id, name })),
    stages: stages.map(({ id, pipelineId, name, type, order }) => ({
      id,
      pipelineId,
      name,
      type,
      order,
    })),
    contactFields: contactFields.map((field) => ({
      key: `custom.${field.key}`,
      label: field.label,
      dataType: field.dataType,
      options: field.options,
    })),
    fields: [
      { key: "description", label: "Description / Descrição", dataType: "textarea", options: [] },
      ...fields.map((field) => ({
        key: `custom.${field.key}`,
        label: field.label,
        dataType: field.dataType,
        options: field.options,
      })),
    ],
    workRequestBoards: access.isAdmin ? (await aiPlannerBoards(database, actor)).map(({ id, name }) => ({ id, name })) : [],
    members: access.isAdmin ? await database.select({ id: workspaceMemberships.id, name: users.name })
      .from(workspaceMemberships).innerJoin(users, eq(users.id, workspaceMemberships.userId))
      .where(and(eq(workspaceMemberships.workspaceId, actor.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))) : [],
  };
}

export async function enqueueAiAnalysis(
  database: typeof db,
  input: {
    ruleId: string;
    leadId: string;
    conversationId: string;
    requestId: string;
    trigger: "manual" | "scheduled" | "reconciliation";
    sourceWindow?: { start: Date; end: Date };
  },
  actor: AiActor,
) {
  await assertAiActor(database, actor, "run");
  const initial = await findAiRule(database, actor.workspaceId, input.ruleId);
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    await tx
      .select({ id: connectorConfigs.id })
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, initial.connectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    const rule = await findAiRule(database, actor.workspaceId, input.ruleId);
    const config = aiConfigSchema.parse(rule.config);
    const { connection, source } = await aiRuleConnections(database, rule, "analyze");
    const lead = await getLead(database, {
      workspaceId: actor.workspaceId,
      membershipId: actor.membershipId,
      scope: "workspace",
      leadId: input.leadId,
    });
    if (lead.pipelineId !== rule.pipelineId || !isOperationalLead(lead))
      throw badRequest("ai_lead_not_eligible");
    const requestedAt = new Date();
    const sourceStart =
      input.sourceWindow?.start ??
      new Date(requestedAt.getTime() - config.lookbackDays * 86_400_000);
    const sourceEnd = input.sourceWindow?.end;
    const local = await localAiCommunication(database, {
      workspaceId: actor.workspaceId,
      conversationId: input.conversationId,
      leadId: lead.id,
      sourceConnectionId: rule.sourceConnectionId,
      config,
      since: sourceStart,
      until: sourceEnd,
    });
    const snapshot = aiLeadHash(lead);
    const windowKey = sourceEnd
      ? `${sourceStart.toISOString()}:${sourceEnd.toISOString()}`
      : "lookback";
    const dedupeKey =
      input.trigger !== "manual"
        ? `${input.trigger}:${rule.version}:${lead.id}:${local.revision}:${windowKey}`
        : `request:${input.requestId}`;
    const [existing] = await tx
      .select()
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.ruleId, rule.id), eq(aiAnalyses.dedupeKey, dedupeKey)))
      .limit(1);
    if (existing) {
      if (existing.leadId !== lead.id || existing.conversationId !== input.conversationId)
        throw conflict("ai_request_changed");
      return { analysisId: existing.id, jobId: existing.jobId, coalesced: true };
    }
    const [active] = await tx
      .select({ count: sql<number>`count(*)` })
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.connectorConfigId, rule.connectionId),
          inArray(integrationJobs.kind, [
            "openai.analyze",
            "deepseek.analyze",
            "groq.analyze",
            "openrouter.analyze",
          ]),
          inArray(integrationJobs.state, ["pending", "retry", "running"]),
        ),
      );
    if (Number(active?.count) >= 100) throw badRequest("ai_queue_limit_reached");
    const jobKind = `${connection.connectorKey}.analyze`;
    const [job] = await tx
      .insert(integrationJobs)
      .values({
        workspaceId: actor.workspaceId,
        connectorConfigId: rule.connectionId,
        kind: jobKind,
        requestKey: `ai:${rule.id}:${dedupeKey}`,
        trigger: input.trigger,
        requestedByMembershipId: actor.membershipId,
        connectionVersion: connection.version,
        maxFailures: 3,
      })
      .returning();
    const [analysis] = await tx
      .insert(aiAnalyses)
      .values({
        workspaceId: actor.workspaceId,
        ruleId: rule.id,
        ruleVersion: rule.version,
        jobId: job!.id,
        leadId: lead.id,
        conversationId: input.conversationId,
        requestedByMembershipId: actor.membershipId,
        connectionVersion: connection.version,
        sourceConnectionVersion: source.version,
        sourceRevision: local.revision,
        sourceStart,
        sourceEnd: sourceEnd ?? null,
        leadSnapshotHash: snapshot,
        dedupeKey,
        model: config.model,
        promptVersion: aiPromptVersion,
        createdAt: requestedAt,
      })
      .returning();
    await tx.insert(integrationEvents).values({
      workspaceId: actor.workspaceId,
      connectorConfigId: connection.id,
      jobId: job!.id,
      provider: connection.connectorKey,
      type: "integration.analysis.requested",
      source: input.trigger === "manual" ? "crm" : "scheduler",
      resourceType: "ai_analysis",
      resourceId: analysis!.id,
      correlationId: job!.correlationId,
      dedupeKey: `ai-request:${analysis!.id}`,
      payload: { ruleId: rule.id, trigger: input.trigger },
    });
    await createAuditLog(database, {
      action: "ai.analysis.queued",
      workspaceId: actor.workspaceId,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceType: "lead",
      resourceId: lead.id,
      metadata: {
        analysisId: analysis!.id,
        ruleId: rule.id,
        ruleVersion: rule.version,
        jobId: job!.id,
      },
    });
    return { analysisId: analysis!.id, jobId: job!.id, coalesced: false };
  });
}

/** Polls already imported content only. Opt-in; old conversations are not bulk analyzed on activation. */
export async function scheduleAiAnalyses(database: typeof db, limit = 10) {
  const rules = await database
    .select()
    .from(aiRules)
    .where(and(eq(aiRules.enabled, true), eq(aiRules.scheduleEnabled, true)))
    .orderBy(asc(aiRules.updatedAt))
    .limit(100);
  let queued = 0;
  for (const rule of rules) {
    if (queued >= limit) break;
    const principal = await resolveMembershipPermissions(database, rule.runAsMembershipId);
    if (
      !principal?.isAdmin ||
      principal.membership.workspaceId !== rule.workspaceId ||
      !hasPermission(principal.permissions, "integrations.manage.workspace")
    )
      continue;
    const config = aiConfigSchema.parse(rule.config);
    const conversations = await database
      .select()
      .from(communicationConversations)
      .where(
        and(
          eq(communicationConversations.workspaceId, rule.workspaceId),
          eq(communicationConversations.connectorConfigId, rule.sourceConnectionId),
          eq(communicationConversations.leadLinkSource, "manual"),
          inArray(communicationConversations.channelId, config.channelIds),
          isNull(communicationConversations.archivedAt),
          sql`${communicationConversations.leadId} is not null`,
          sql`${communicationConversations.lastActivityAt} >= ${rule.activatedAt}`,
          sql`${communicationConversations.lastActivityAt} <= now() - ${config.debounceMinutes} * interval '1 minute'`,
          sql`not exists (select 1 from ai_analyses aa where aa.workspace_id=${rule.workspaceId} and aa.rule_id=${rule.id} and aa.rule_version=${rule.version} and aa.conversation_id="communication_conversations"."id" and aa.created_at >= "communication_conversations"."last_activity_at")`,
        ),
      )
      .orderBy(desc(communicationConversations.lastActivityAt))
      .limit(30);
    for (const conversation of conversations) {
      if (queued >= limit) break;
      try {
        const result = await enqueueAiAnalysis(
          database,
          {
            ruleId: rule.id,
            leadId: conversation.leadId!,
            conversationId: conversation.id,
            trigger: "scheduled",
            requestId: randomUUID(),
          },
          {
            workspaceId: rule.workspaceId,
            membershipId: principal.membership.id,
            userId: principal.membership.userId,
          },
        );
        if (!result.coalesced) queued++;
      } catch {
        /* Disabled/revoked/changed sources and closed or inaccessible leads are ineligible. */
      }
    }
  }
  return { queued };
}

export async function enqueueAiReconciliation(
  database: typeof db,
  ruleId: string,
  actor: AiActor,
  requestedWindow?: { from: string; to: string },
) {
  await assertAiActor(database, actor, "run");
  const rule = await findAiRule(database, actor.workspaceId, ruleId);
  const config = aiConfigSchema.parse(rule.config);
  const { connection } = await aiRuleConnections(database, rule, "analyze");
  const scanWindow = resolveRuleScanWindow(config, requestedWindow);
  const day = `manual-${new Date().toISOString()}-${randomUUID()}`;
  return database.transaction(async (tx) => {
    const transactionalDb = tx as unknown as typeof import("@scalyns/db").db;
    const requestKey = `reconciliation:manual:${rule.id}:${randomUUID()}`;
    const [job] = await tx
      .insert(integrationJobs)
      .values({
        workspaceId: rule.workspaceId,
        connectorConfigId: rule.connectionId,
        kind: "ai.reconciliation",
        requestKey,
        trigger: "manual",
        requestedByMembershipId: actor.membershipId,
        connectionVersion: connection.version,
        maxFailures: 3,
      })
      .returning();
    const [run] = await tx
      .insert(aiReconciliationRuns)
      .values({
        workspaceId: rule.workspaceId,
        ruleId: rule.id,
        jobId: job!.id,
        day,
        timezone: config.reconciliation.timezone,
        windowStart: scanWindow.start,
        windowEnd: scanWindow.end,
      })
      .returning();
    await tx.insert(integrationEvents).values({
      workspaceId: rule.workspaceId,
      connectorConfigId: rule.connectionId,
      jobId: job!.id,
      provider: connection.connectorKey,
      type: "integration.analysis.requested",
      source: "crm",
      resourceType: "ai_reconciliation_run",
      resourceId: run!.id,
      correlationId: job!.correlationId,
      dedupeKey: `reconciliation-request:${run!.id}`,
      payload: { from: scanWindow.from, ruleId: rule.id, to: scanWindow.to, trigger: "manual" },
    });
    await createAuditLog(transactionalDb, {
      action: "ai.reconciliation.queued",
      workspaceId: actor.workspaceId,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceType: "ai_reconciliation_run",
      resourceId: run!.id,
      metadata: { from: scanWindow.from, ruleId: rule.id, to: scanWindow.to, trigger: "manual" },
    });
    return { runId: run!.id, jobId: job!.id };
  });
}

function resolveRuleScanWindow(
  config: ReturnType<typeof aiConfigSchema.parse>,
  requestedWindow?: { from: string; to: string },
  reference = new Date(),
) {
  const source: Partial<ScanWindowConfig> = requestedWindow
    ? { mode: "custom", from: requestedWindow.from, to: requestedWindow.to }
    : (config.reconciliation.window ?? defaultScanWindow);
  try {
    return resolveScanWindow(source, config.reconciliation.timezone, reference);
  } catch {
    throw badRequest("ai_scan_window_invalid");
  }
}

function localDateParts(date: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Creates one durable daily run per rule. Execution deliberately fans out through the existing AI review pipeline. */
export async function scheduleAiReconciliations(database: typeof db, limit = 10) {
  const rules = await database
    .select()
    .from(aiRules)
    .where(eq(aiRules.enabled, true))
    .orderBy(asc(aiRules.updatedAt))
    .limit(100);
  let queued = 0;
  for (const rule of rules) {
    if (queued >= limit) break;
    const principal = await resolveMembershipPermissions(database, rule.runAsMembershipId);
    if (
      !principal?.isAdmin ||
      principal.membership.workspaceId !== rule.workspaceId ||
      !hasPermission(principal.permissions, "integrations.manage.workspace")
    )
      continue;
    const config = aiConfigSchema.parse(rule.config);
    if (!config.reconciliation.enabled) continue;
    const now = new Date();
    const local = localDateParts(now, config.reconciliation.timezone);
    if (local.time < config.reconciliation.runAt) continue;
    const activated = config.reconciliation.activatedAt ? localDateParts(new Date(config.reconciliation.activatedAt), config.reconciliation.timezone) : null;
    if (activated?.day === local.day && activated.time > config.reconciliation.runAt) continue;
    const today = calendarDateInTimezone(now, config.reconciliation.timezone);
    const dailyWindow = config.reconciliation.dailyWindow ?? "yesterday_today";
    const scanWindow = resolveScanWindow(
      dailyWindow === "previous_day"
        ? { mode: "custom", from: addCalendarDays(today, -1), to: addCalendarDays(today, -1) }
        : { mode: "yesterday_today" },
      config.reconciliation.timezone,
      now,
    );
    try {
      const { connection } = await aiRuleConnections(database, rule, "analyze");
      await database.transaction(async (tx) => {
        const database = tx as unknown as typeof import("@scalyns/db").db;
        const requestKey = `reconciliation:${rule.id}:${local.day}`;
        const [existing] = await tx
          .select({ id: aiReconciliationRuns.id })
          .from(aiReconciliationRuns)
          .where(
            and(eq(aiReconciliationRuns.ruleId, rule.id), eq(aiReconciliationRuns.day, local.day)),
          )
          .limit(1);
        if (existing) return;
        const [job] = await tx
          .insert(integrationJobs)
          .values({
            workspaceId: rule.workspaceId,
            connectorConfigId: rule.connectionId,
            kind: "ai.reconciliation",
            requestKey,
            trigger: "scheduled",
            requestedByMembershipId: rule.runAsMembershipId,
            connectionVersion: connection.version,
            maxFailures: 3,
          })
          .returning();
        const [run] = await tx
          .insert(aiReconciliationRuns)
          .values({
            workspaceId: rule.workspaceId,
            ruleId: rule.id,
            jobId: job!.id,
            day: local.day,
            timezone: config.reconciliation.timezone,
            windowStart: scanWindow.start,
            windowEnd: scanWindow.end,
          })
          .returning();
        await tx.insert(integrationEvents).values({
          workspaceId: rule.workspaceId,
          connectorConfigId: rule.connectionId,
          jobId: job!.id,
          provider: connection.connectorKey,
          type: "integration.analysis.requested",
          source: "scheduler",
          resourceType: "ai_reconciliation_run",
          resourceId: run!.id,
          correlationId: job!.correlationId,
          dedupeKey: `reconciliation-request:${run!.id}`,
          payload: { day: local.day, from: scanWindow.from, ruleId: rule.id, to: scanWindow.to },
        });
        await createAuditLog(database, {
          action: "ai.reconciliation.queued",
          workspaceId: rule.workspaceId,
          actorMembershipId: principal.membership.id,
          actorUserId: principal.membership.userId,
          resourceType: "ai_reconciliation_run",
          resourceId: run!.id,
          metadata: { day: local.day, from: scanWindow.from, ruleId: rule.id, to: scanWindow.to },
        });
      });
      queued++;
    } catch {
      /* Rule lifecycle or provider grants may change between selection and enqueue. */
    }
  }
  return { queued };
}

export async function cancelAiReconciliationRun(
  database: typeof db,
  runId: string,
  actor: AiActor,
) {
  await assertAiActor(database, actor, "run");
  return database.transaction(async (tx) => {
    const [run] = await tx
      .select()
      .from(aiReconciliationRuns)
      .where(
        and(
          eq(aiReconciliationRuns.id, runId),
          eq(aiReconciliationRuns.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    if (!run) throw notFound("ai_reconciliation_run_not_found");
    if (run.state === "canceled") return { canceled: true };
    if (!["pending", "running"].includes(run.state))
      throw conflict("ai_reconciliation_not_cancelable");
    const [job] = await tx
      .select()
      .from(integrationJobs)
      .where(
        and(
          eq(integrationJobs.id, run.jobId),
          eq(integrationJobs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    if (!job) throw notFound("ai_reconciliation_run_not_found");
    if (!["pending", "retry", "running"].includes(job.state))
      throw conflict("ai_reconciliation_not_cancelable");
    const now = new Date();
    await tx
      .update(integrationJobs)
      .set({
        state: "dead",
        lastErrorCode: "ai_reconciliation_canceled",
        leaseToken: null,
        leaseUntil: null,
        completedAt: now,
        updatedAt: now,
        version: job.version + 1,
      })
      .where(eq(integrationJobs.id, job.id));
    await tx
      .update(aiReconciliationRuns)
      .set({
        state: "canceled",
        errorCode: "ai_reconciliation_canceled",
        completedAt: now,
      })
      .where(eq(aiReconciliationRuns.id, run.id));
    const items = await tx
      .select({ analysisId: aiReconciliationItems.analysisId })
      .from(aiReconciliationItems)
      .where(eq(aiReconciliationItems.runId, run.id));
    const analysisIds = [
      ...new Set(items.map((item) => item.analysisId).filter((value): value is string => Boolean(value))),
    ];
    if (analysisIds.length) {
      const analyses = await tx
        .select({ id: aiAnalyses.id, jobId: aiAnalyses.jobId })
        .from(aiAnalyses)
        .where(
          and(
            eq(aiAnalyses.workspaceId, actor.workspaceId),
            inArray(aiAnalyses.id, analysisIds),
            eq(aiAnalyses.state, "pending"),
          ),
        );
      if (analyses.length) {
        const analysisIdsToCancel = analyses.map((analysis) => analysis.id);
        const jobIds = analyses.map((analysis) => analysis.jobId);
        await tx
          .update(aiAnalyses)
          .set({
            state: "failed",
            errorCode: "ai_reconciliation_canceled",
            version: sql`${aiAnalyses.version}+1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(aiAnalyses.workspaceId, actor.workspaceId),
              inArray(aiAnalyses.id, analysisIdsToCancel),
            ),
          );
        await tx
          .update(integrationJobs)
          .set({
            state: "dead",
            lastErrorCode: "ai_reconciliation_canceled",
            leaseToken: null,
            leaseUntil: null,
            completedAt: now,
            updatedAt: now,
            version: sql`${integrationJobs.version}+1`,
          })
          .where(
            and(
              eq(integrationJobs.workspaceId, actor.workspaceId),
              inArray(integrationJobs.id, jobIds),
              inArray(integrationJobs.state, ["pending", "retry", "running"]),
            ),
          );
      }
    }
    await createAuditLog(tx as unknown as typeof db, {
      action: "ai.reconciliation.canceled",
      workspaceId: actor.workspaceId,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceType: "ai_reconciliation_run",
      resourceId: run.id,
      metadata: { jobId: job.id, previousState: run.state },
    });
    return { canceled: true };
  });
}

export async function listAiReconciliationRuns(database: typeof db, workspaceId: string) {
  const runs = await database
    .select()
    .from(aiReconciliationRuns)
    .where(and(eq(aiReconciliationRuns.workspaceId, workspaceId), isNull(aiReconciliationRuns.archivedAt)))
    .orderBy(desc(aiReconciliationRuns.createdAt))
    .limit(30);
  const items = runs.length
    ? await database
        .select({
          item: aiReconciliationItems,
          analysisState: aiAnalyses.state,
          analysisError: aiAnalyses.errorCode,
          jobState: integrationJobs.state,
          leadTitle: leads.title,
        })
        .from(aiReconciliationItems)
        .leftJoin(aiAnalyses, and(eq(aiAnalyses.id, aiReconciliationItems.analysisId), eq(aiAnalyses.workspaceId, workspaceId)))
        .leftJoin(integrationJobs, and(eq(integrationJobs.id, aiAnalyses.jobId), eq(integrationJobs.workspaceId, workspaceId)))
        .leftJoin(leads, and(eq(leads.id, aiReconciliationItems.leadId), eq(leads.workspaceId, workspaceId)))
        .where(
          and(
            eq(aiReconciliationItems.workspaceId, workspaceId),
            inArray(
              aiReconciliationItems.runId,
              runs.map((run) => run.id),
            ),
          ),
        )
        .orderBy(desc(aiReconciliationItems.updatedAt))
    : [];
  return runs.map((run) => ({
    ...run,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    completedAt: run.completedAt?.toISOString() ?? null,
    windowStart: run.windowStart?.toISOString() ?? null,
    windowEnd: run.windowEnd?.toISOString() ?? null,
    archivedAt: run.archivedAt?.toISOString() ?? null,
    items: items
      .filter((row) => row.item.runId === run.id)
      .map((row) => ({
        ...row.item,
        analysisState: row.analysisState,
        jobState: row.jobState,
        leadTitle: row.leadTitle,
        errorCode: row.item.errorCode ?? row.analysisError,
        createdAt: row.item.createdAt.toISOString(),
        updatedAt: row.item.updatedAt.toISOString(),
        reviewedAt: row.item.reviewedAt?.toISOString() ?? null,
      })),
  }));
}

export async function archiveAiScan(database: typeof db, runId: string, actor: AiActor) {
  await assertAiActor(database, actor, "run", true);
  const [run] = await database.select().from(aiReconciliationRuns).where(and(
    eq(aiReconciliationRuns.id, runId), eq(aiReconciliationRuns.workspaceId, actor.workspaceId),
  ));
  if (!run) throw notFound("ai_reconciliation_run_not_found");
  if (["pending", "running"].includes(run.state)) throw conflict("ai_scan_still_running");
  await database.update(aiReconciliationRuns).set({ archivedAt: new Date() }).where(eq(aiReconciliationRuns.id, run.id));
  await createAuditLog(database, { action: "ai.reconciliation.archived", workspaceId: actor.workspaceId,
    actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_reconciliation_run", resourceId: run.id });
  return { archived: true };
}
