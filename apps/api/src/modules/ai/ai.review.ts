import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  aiAnalyses,
  aiReconciliationItems,
  aiRules,
  aiUsage,
  communicationConversations,
  connectorConfigs,
  integrationJobs,
  leads,
  leadStageMovements,
  pipelineStages,
  type db,
} from "@scalyns/db";
import type {
  AiAnalysis,
  AiLeadPanel,
  AiOutput,
  AiRuleConfig,
  AiSource,
  AiValue,
} from "@scalyns/api-contracts";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { hasPermission } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import {
  assertLeadAction,
  createLeadNote,
  getLead,
  moveLead,
  updateLead,
} from "../pipelines/pipeline.service.js";
import { aiLeadHash, localAiCommunication } from "./ai.context.js";
import { aiRuleConnections, assertAiActor, findAiRule, type AiActor } from "./ai.policy.js";
import { aiFieldCatalog } from "./ai.service.js";
import { aiConfigSchema, aiOutputSchema, aiReviewSchema } from "./ai.validators.js";
import { aiActivityDraftSchema, aiActivityUpdateDraftSchema, aiWorkRequestDraftSchema, aiWorkRequestUpdateDraftSchema } from "./ai.validators.js";
import { applyAiPlannerAction, automaticAiIndexes, aiPlannerBoards } from "./ai.planner.js";
import { isOperationalLead } from "../pipelines/pipeline.lifecycle.js";
import type { z } from "zod";

type Field = Awaited<ReturnType<typeof aiFieldCatalog>>[number];
export function validateAiField(key: string, value: AiValue, fields: Field[]) {
  if (value === null || value === "" || (Array.isArray(value) && !value.length))
    throw badRequest("ai_field_value_invalid");
  if (key === "description") {
    if (typeof value !== "string") throw badRequest("ai_field_value_invalid");
    return;
  }
  const field = fields.find((item) => `custom.${item.key}` === key);
  if (!field) throw badRequest("ai_field_not_authorized");
  const options = Array.isArray(field.options)
    ? field.options.map((option: unknown) =>
        typeof option === "string"
          ? option
          : option && typeof option === "object" && "value" in option
            ? String(option.value)
            : "",
      )
    : [];
  const valid =
    field.dataType === "number"
      ? typeof value === "number" && Number.isFinite(value)
      : field.dataType === "boolean"
        ? typeof value === "boolean"
        : field.dataType === "multi_select"
          ? Array.isArray(value) && value.every((option) => options.includes(option))
          : field.dataType === "select"
            ? typeof value === "string" && options.includes(value)
            : field.dataType === "date"
              ? typeof value === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(value) &&
                !Number.isNaN(Date.parse(value)) &&
                new Date(value).toISOString().startsWith(value)
              : field.dataType === "email"
                ? typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
                : field.dataType === "url"
                  ? typeof value === "string" && /^https?:\/\/[^\s]+$/.test(value)
                  : typeof value === "string";
  if (!valid) throw badRequest("ai_field_value_invalid");
  const rules = field.validationRules;
  if (
    typeof value === "number" &&
    ((typeof rules.min === "number" && value < rules.min) ||
      (typeof rules.max === "number" && value > rules.max))
  )
    throw badRequest("ai_field_value_invalid");
  if (
    typeof value === "string" &&
    ((typeof rules.minLength === "number" && value.length < rules.minLength) ||
      (typeof rules.maxLength === "number" && value.length > rules.maxLength))
  )
    throw badRequest("ai_field_value_invalid");
}

export async function validateAiOutput(
  database: typeof db,
  value: unknown,
  input: {
    workspaceId: string;
    pipelineId: string;
    stageId: string;
    config: AiRuleConfig;
    sources: AiSource[];
    warnings: string[];
  },
): Promise<AiOutput> {
  const parsed = aiOutputSchema.safeParse(value);
  if (!parsed.success) throw badRequest("ai_output_invalid");
  const output = parsed.data;
  const ids = new Set(output.evidenceReferences.map((evidence) => evidence.id));
  if (ids.size !== output.evidenceReferences.length) throw badRequest("ai_evidence_invalid");
  for (const evidence of output.evidenceReferences) {
    const source = input.sources.find((item) => item.id === evidence.sourceId);
    if (!source || !source.text.includes(evidence.quote)) throw badRequest("ai_evidence_invalid");
  }
  if (output.outcomeEvidenceIds.some((evidenceId) => !ids.has(evidenceId)))
    throw badRequest("ai_evidence_invalid");
  if (
    output.confidence <
    (input.config.reconciliation.enabled ? input.config.reconciliation.reviewConfidence : 0.5)
  )
    output.requiresReview = true;
  const fields = await aiFieldCatalog(database, input.workspaceId);
  const keys = new Set<string>();
  const extracted = new Set<string>();
  for (const item of [...output.extractedFields, ...output.proposedChanges, ...output.criticalPoints])
    if (item.evidenceIds.some((id) => !ids.has(id))) throw badRequest("ai_evidence_invalid");
  for (const field of output.extractedFields) {
    if (!input.config.allowedFields.includes(field.key) || extracted.has(field.key))
      throw badRequest("ai_field_not_authorized");
    if (field.value !== null) validateAiField(field.key, field.value, fields);
    extracted.add(field.key);
  }
  for (const change of output.proposedChanges) {
    if (change.kind === "field" || change.kind === "stage") {
      if (keys.has(change.key)) throw badRequest("ai_output_invalid");
      keys.add(change.key);
    }
    if (change.kind === "field") {
      if (!input.config.allowedFields.includes(change.key))
        throw badRequest("ai_field_not_authorized");
      validateAiField(change.key, change.value, fields);
    } else if (["activity", "activity_update", "work_request", "work_request_update"].includes(change.kind)) {
      if (["activity", "activity_update"].includes(change.kind) ? !input.config.planner?.activities : !input.config.planner?.workRequests) throw badRequest("ai_planner_not_authorized");
      if (output.proposedChanges.filter((item) => item.kind === change.kind).length > 5) throw badRequest("ai_output_invalid");
    } else {
      const mapped = input.config.reconciliation.stageMappings.some(
        (mapping) => mapping.outcome === output.outcome && mapping.stageId === change.value,
      );
      if (
        change.key !== "stageId" ||
        typeof change.value !== "string" ||
        (!input.config.transitions.some(
          (transition) =>
            transition.fromStageId === input.stageId && transition.toStageId === change.value,
        ) &&
          !mapped)
      )
        throw badRequest("ai_transition_not_authorized");
      const stages = await database
        .select()
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, input.workspaceId),
            eq(pipelineStages.pipelineId, input.pipelineId),
            inArray(pipelineStages.id, [input.stageId, change.value]),
            isNull(pipelineStages.archivedAt),
          ),
        );
      const from = stages.find((stage) => stage.id === input.stageId);
      const to = stages.find((stage) => stage.id === change.value);
      const terminalOutcome =
        input.config.reconciliation.enabled &&
        ["won", "lost"].includes(output.outcome) &&
        output.confidence >= input.config.reconciliation.reviewConfidence;
      if (
        !from ||
        !to ||
        from.type !== "open" ||
        to.type === "archived" ||
        (!terminalOutcome && (to.type !== "open" || to.order <= from.order))
      )
        throw badRequest("ai_transition_not_authorized");
    }
  }
  const mapping = input.config.mode !== "summary" && input.config.reconciliation.enabled ? input.config.reconciliation.stageMappings.find(
    (candidate) => candidate.outcome === output.outcome,
  ) : undefined;
  if (
    mapping &&
    output.outcomeEvidenceIds.length &&
    !output.proposedChanges.some((change) => change.kind === "stage")
  ) {
    const [from, to] = await Promise.all([
      database
        .select()
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, input.workspaceId),
            eq(pipelineStages.id, input.stageId),
            isNull(pipelineStages.archivedAt),
          ),
        )
        .limit(1),
      database
        .select()
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, input.workspaceId),
            eq(pipelineStages.id, mapping.stageId),
            isNull(pipelineStages.archivedAt),
          ),
        )
        .limit(1),
    ]);
    const terminalOutcome =
      ["won", "lost"].includes(output.outcome) &&
      output.confidence >= input.config.reconciliation.reviewConfidence;
    if (
      from[0] &&
      to[0] &&
      from[0].pipelineId === to[0].pipelineId &&
      from[0].type === "open" &&
      ((to[0].type === "open" && to[0].order > from[0].order) ||
        (terminalOutcome && ["won", "lost"].includes(to[0].type)))
    ) {
      output.proposedChanges.push({
        kind: "stage",
        key: "stageId",
        value: mapping.stageId,
        evidenceIds: output.outcomeEvidenceIds,
        reason: `Evidence-backed reconciliation outcome: ${output.outcome}.`,
      });
    } else {
      output.requiresReview = true;
    }
  }
  if (input.config.mode === "summary" && output.proposedChanges.length)
    throw badRequest("ai_summary_changes_forbidden");
  if (input.warnings.length || output.ambiguities.length) output.requiresReview = true;
  return output;
}

export async function reviewAiAnalysis(
  database: typeof db,
  id: string,
  raw: z.infer<typeof aiReviewSchema>,
  actor: AiActor,
  automatic = false,
) {
  const access = await assertAiActor(database, actor, "apply", automatic);
  if (automatic && !hasPermission(access.permissions, "integrations.manage.workspace"))
    throw badRequest("ai_human_review_required");
  const input = aiReviewSchema.parse(raw);
  const [initial] = await database
    .select()
    .from(aiAnalyses)
    .where(and(eq(aiAnalyses.id, id), eq(aiAnalyses.workspaceId, actor.workspaceId)))
    .limit(1);
  if (!initial) throw notFound("ai_analysis_not_found");
  const initialRule = await findAiRule(database, actor.workspaceId, initial.ruleId);
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    await tx
      .select({ id: connectorConfigs.id })
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, initialRule.connectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    const [rule] = await tx
      .select()
      .from(aiRules)
      .where(and(eq(aiRules.id, initialRule.id), eq(aiRules.workspaceId, actor.workspaceId)))
      .for("update");
    const [analysis] = await tx
      .select()
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.id, id), eq(aiAnalyses.workspaceId, actor.workspaceId)))
      .for("update");
    if (!rule || !analysis) throw notFound("ai_analysis_not_found");
    await aiRuleConnections(database, rule, "read");
    await tx
      .select({ id: communicationConversations.id })
      .from(communicationConversations)
      .where(
        and(
          eq(communicationConversations.id, analysis.conversationId),
          eq(communicationConversations.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    const lead = await getLead(database, {
      leadId: analysis.leadId,
      workspaceId: actor.workspaceId,
      membershipId: actor.membershipId,
      scope: "workspace",
    });
    const config = aiConfigSchema.parse(rule.config);
    // Historical content is never readable through a different conversation/lead binding.
    const [conversation] = await tx
      .select()
      .from(communicationConversations)
      .where(
        and(
          eq(communicationConversations.id, analysis.conversationId),
          eq(communicationConversations.workspaceId, actor.workspaceId),
          isNull(communicationConversations.archivedAt),
        ),
      );
    if (
      !conversation ||
      conversation.leadId !== lead.id ||
      conversation.connectorConfigId !== rule.sourceConnectionId
    )
      throw notFound("ai_conversation_not_linked");
    if (analysis.version !== input.expectedVersion || analysis.state !== "ready")
      throw conflict("ai_analysis_changed");
    await assertLeadAction(database, actor, lead.id, "update");
    if (input.action === "discard") {
      await tx
        .update(aiAnalyses)
        .set({
          state: "discarded",
          reviewedAt: new Date(),
          reviewedByMembershipId: actor.membershipId,
          version: analysis.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(aiAnalyses.id, id));
      await tx
        .update(aiReconciliationItems)
        .set({
          state: "skipped",
          reviewedByMembershipId: actor.membershipId,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(aiReconciliationItems.analysisId, id),
            eq(aiReconciliationItems.workspaceId, actor.workspaceId),
          ),
        );
      await createAuditLog(database, {
        action: "ai.analysis.discarded",
        ...actor,
        actorMembershipId: actor.membershipId,
        actorUserId: actor.userId,
        resourceType: "lead",
        resourceId: lead.id,
        metadata: { analysisId: id, ruleId: rule.id },
      });
      return { state: "discarded" };
    }
    const local = await localAiCommunication(database, {
      workspaceId: actor.workspaceId,
      conversationId: analysis.conversationId,
      leadId: lead.id,
      sourceConnectionId: rule.sourceConnectionId,
      config,
      since: new Date(analysis.createdAt.getTime() - config.lookbackDays * 86_400_000),
    });
    await tx
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.id, lead.id), eq(leads.workspaceId, actor.workspaceId)))
      .for("update");
    const current = await getLead(database, {
      leadId: lead.id,
      workspaceId: actor.workspaceId,
      membershipId: actor.membershipId,
      scope: "workspace",
    });
    await tx
      .select({ id: connectorConfigs.id })
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.id, rule.sourceConnectionId),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
        ),
      )
      .for("update");
    const { connection, source } = await aiRuleConnections(database, rule, "apply");
    const block =
      rule.version !== analysis.ruleVersion
        ? "ai_rule_changed"
        : connection.version !== analysis.connectionVersion ||
            source.version !== analysis.sourceConnectionVersion
          ? "integration_changed"
          : aiLeadHash(current) !== analysis.leadSnapshotHash || !isOperationalLead(current)
            ? "ai_lead_changed"
            : local.revision !== analysis.sourceRevision
              ? "ai_sources_changed"
              : null;
    if (block) throw conflict(block);
    const sources = (analysis.context.sources ?? []) as AiSource[];
    const warnings = (analysis.context.warnings ?? []) as string[];
    const output = await validateAiOutput(database, analysis.output, {
      workspaceId: actor.workspaceId,
      pipelineId: current.pipelineId,
      stageId: typeof analysis.context.originalStageId === "string" ? analysis.context.originalStageId : current.stageId,
      config,
      sources,
      warnings,
    });
    if (
      !input.changes.length ||
      new Set(input.changes.map((item) => item.index)).size !== input.changes.length
    )
      throw badRequest("ai_changes_required");
    const alreadyApplied = (analysis.appliedChanges as Array<{ index?: number }>).flatMap((change) => typeof change.index === "number" ? [change.index] : []);
    if (input.changes.some((change) => alreadyApplied.includes(change.index))) throw conflict("ai_analysis_changed");
    const automaticIndexes = automaticAiIndexes(output, config, sources, warnings);
    if (
      automatic &&
      input.changes.some((selection) => !automaticIndexes.includes(selection.index) || selection.value !== undefined)
    )
      throw badRequest("ai_human_review_required");
    const fields = await aiFieldCatalog(database, actor.workspaceId);
    const customFields = { ...current.customFields };
    let description: string | undefined;
    let stageId: string | undefined;
    const changes: Array<Record<string, unknown>> = [];
    for (const selection of input.changes) {
      const proposed = output.proposedChanges[selection.index];
      if (!proposed) throw badRequest("ai_output_invalid");
      const value = selection.value === undefined ? proposed.value : selection.value;
      if (proposed.kind === "activity" || proposed.kind === "activity_update" || proposed.kind === "work_request" || proposed.kind === "work_request_update") {
        const edited = proposed.kind === "activity"
          ? aiActivityDraftSchema.parse(value)
          : proposed.kind === "activity_update"
            ? aiActivityUpdateDraftSchema.parse(value)
            : proposed.kind === "work_request"
              ? aiWorkRequestDraftSchema.parse(value)
              : aiWorkRequestUpdateDraftSchema.parse(value);
        const result = await applyAiPlannerAction(database, {
          analysisId: id, conversationId: analysis.conversationId, leadId: current.id, contactId: current.primaryContactId,
          proposal: proposed, value: edited, config, output, sources,
        }, actor);
        changes.push({ index: selection.index, kind: proposed.kind, key: proposed.key, after: edited, ...result, evidenceIds: proposed.evidenceIds, humanEdited: JSON.stringify(edited) !== JSON.stringify(proposed.value) });
        continue;
      }
      const evidence = proposed.evidenceIds.map(
        (evidenceId) => output.evidenceReferences.find((item) => item.id === evidenceId)!,
      );
      if (
        automatic &&
        evidence.some((item) => {
          const source = sources.find((candidate) => candidate.id === item.sourceId);
          return source?.kind === "summary" || source?.speaker === "unknown";
        })
      )
        throw badRequest("ai_human_review_required");
      if (proposed.kind === "stage") {
        if (value !== proposed.value) throw badRequest("ai_transition_not_authorized");
        if (automatic) {
          const [destination] = await tx.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, actor.workspaceId), eq(pipelineStages.id, proposed.value as string)));
          const mapped = config.reconciliation.enabled && output.outcomeEvidenceIds.length > 0 && output.confidence >= config.reconciliation.autoApplyConfidence && config.reconciliation.stageMappings.some((mapping) => mapping.outcome === output.outcome && mapping.stageId === proposed.value);
          const openForward = destination?.type === "open" && config.transitions.some((transition) => transition.fromStageId === current.stageId && transition.toStageId === proposed.value);
          if (!mapped && !openForward) throw badRequest("ai_human_review_required");
        }
        const [lastMove] = await tx
          .select()
          .from(leadStageMovements)
          .where(
            and(
              eq(leadStageMovements.workspaceId, actor.workspaceId),
              eq(leadStageMovements.leadId, current.id),
            ),
          )
          .orderBy(desc(leadStageMovements.movedAt))
          .limit(1);
        const newestEvidence = Math.max(
          ...evidence.map((item) =>
            Date.parse(sources.find((candidate) => candidate.id === item.sourceId)!.occurredAt),
          ),
        );
        if (lastMove && newestEvidence < lastMove.movedAt.getTime())
          throw conflict("ai_evidence_predates_stage");
        await assertLeadAction(database, actor, lead.id, "move");
        stageId = value as string;
        changes.push({
          index: selection.index, kind: proposed.kind,
          key: "stageId",
          before: current.stageId,
          after: value,
          evidenceIds: proposed.evidenceIds,
          humanEdited: false,
        });
      } else {
        // Planner draft objects can never enter scalar CRM fields through review edits.
        if (value !== null && typeof value === "object" && !Array.isArray(value)) throw badRequest("ai_field_value_invalid");
        validateAiField(proposed.key, value as AiValue, fields);
        const key = proposed.key.replace(/^custom\./, "");
        const before =
          proposed.key === "description" ? current.description : current.customFields[key];
        // Automatic fill is restricted to empty values, never replacing a person's work or numeric values.
        if (
          automatic &&
          ((before !== null && before !== undefined && before !== "") ||
            typeof value === "number" ||
            selection.value !== undefined)
        )
          throw badRequest("ai_human_review_required");
        if (proposed.key === "description") description = value as string;
        else customFields[key] = value;
        changes.push({
          index: selection.index, kind: proposed.kind,
          key: proposed.key,
          before: before ?? null,
          after: value,
          evidenceIds: proposed.evidenceIds,
          humanEdited:
            selection.value !== undefined &&
            JSON.stringify(value) !== JSON.stringify(proposed.value),
        });
      }
    }
    if (changes.some((change) => change.kind === "field"))
      await updateLead(
        database,
        lead.id,
        { customFields, description },
        { ...actor, scope: "workspace" },
        { emitAutomationEvents: false },
      );
    if (stageId)
      await moveLead(
        database,
        lead.id,
        { stageId },
        { ...actor, scope: "workspace" },
        {
          runPostMoveEffects: false,
          emitAutomationEvents: false,
          auditMetadata: {
            origin: "communication_ai",
            analysisId: id,
            ruleId: rule.id,
            automatic,
            postMoveEffects: "suppressed",
          },
        },
      );
    if (automatic && output.nextAction)
      await createLeadNote(
        database,
        lead.id,
        {
          body: `AI reconciliation (${output.outcome}, ${(output.confidence * 100).toFixed(0)}%): ${output.nextAction}`,
        },
        { ...actor, scope: "workspace" },
      );
    const remaining = output.proposedChanges.some((_, index) => !alreadyApplied.includes(index) && !input.changes.some((selection) => selection.index === index));
    const nextState = automatic && remaining ? "ready" : "applied";
    const afterLead = await getLead(database, { leadId: lead.id, ...actor, scope: "workspace" });
    const appliedChanges = [...analysis.appliedChanges, ...changes];
    await tx
      .update(aiAnalyses)
      .set({
        state: nextState,
        appliedChanges,
        leadSnapshotHash: aiLeadHash(afterLead),
        errorCode: nextState === "ready" ? "ai_human_review_required" : null,
        reviewedAt: new Date(),
        reviewedByMembershipId: actor.membershipId,
        version: analysis.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(aiAnalyses.id, id));
    await tx
      .update(aiReconciliationItems)
      .set({
        state: nextState === "ready" ? "review" : "applied",
        appliedActions: appliedChanges,
        reviewedByMembershipId: actor.membershipId,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(aiReconciliationItems.analysisId, id),
          eq(aiReconciliationItems.workspaceId, actor.workspaceId),
        ),
      );
    await createAuditLog(database, {
      action: automatic ? "ai.analysis.auto_applied" : "ai.analysis.applied",
      workspaceId: actor.workspaceId,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceType: "lead",
      resourceId: lead.id,
      metadata: {
        analysisId: id,
        ruleId: rule.id,
        ruleVersion: rule.version,
        model: analysis.model,
        promptVersion: analysis.promptVersion,
        changes,
        postMoveEffects: "suppressed",
      },
    });
    return { state: nextState, appliedChanges };
  });
}

export async function getAiLeadPanel(
  database: typeof db,
  leadId: string,
  actor: AiActor,
  runtimeEnabled: boolean,
): Promise<AiLeadPanel> {
  const access = await assertAiActor(database, actor, "read");
  const lead = await getLead(database, { leadId, ...actor, scope: "workspace" });
  const rules = await database
    .select()
    .from(aiRules)
    .where(
      and(eq(aiRules.workspaceId, actor.workspaceId), eq(aiRules.pipelineId, lead.pipelineId)),
    );
  const readable = [];
  for (const rule of rules) {
    try {
      await aiRuleConnections(database, rule, "read");
      readable.push(rule);
    } catch {
      /* Read grants apply to historical AI content as well. */
    }
  }
  const conversations = readable.length
    ? await database
        .select()
        .from(communicationConversations)
        .where(
          and(
            eq(communicationConversations.workspaceId, actor.workspaceId),
            eq(communicationConversations.leadId, lead.id),
            eq(communicationConversations.provider, "quo"),
            inArray(
              communicationConversations.connectorConfigId,
              readable.map((rule) => rule.sourceConnectionId),
            ),
            isNull(communicationConversations.archivedAt),
          ),
        )
    : [];
  const records = readable.length
    ? await database
        .select({
          analysis: aiAnalyses,
          jobState: integrationJobs.state,
          jobError: integrationJobs.lastErrorCode,
        })
        .from(aiAnalyses)
        .innerJoin(integrationJobs, eq(integrationJobs.id, aiAnalyses.jobId))
        .where(
          and(
            eq(aiAnalyses.workspaceId, actor.workspaceId),
            eq(aiAnalyses.leadId, lead.id),
            inArray(
              aiAnalyses.ruleId,
              readable.map((rule) => rule.id),
            ),
            inArray(
              aiAnalyses.conversationId,
              conversations.length
                ? conversations.map((item) => item.id)
                : ["00000000-0000-0000-0000-000000000000"],
            ),
          ),
        )
        .orderBy(desc(aiAnalyses.createdAt))
        .limit(20)
    : [];
  const usages = records.length
    ? await database
        .select()
        .from(aiUsage)
        .where(
          and(
            eq(aiUsage.workspaceId, actor.workspaceId),
            inArray(
              aiUsage.analysisId,
              records.map((item) => item.analysis.id),
            ),
          ),
        )
    : [];
  const analyses: AiAnalysis[] = [];
  for (const { analysis, jobState, jobError } of records) {
    const rule = readable.find((item) => item.id === analysis.ruleId)!;
    const config = aiConfigSchema.parse(rule.config);
    let blockedBy: string | null = null;
    try {
      const { connection, source } = await aiRuleConnections(database, rule, "apply");
      const local = await localAiCommunication(database, {
        workspaceId: actor.workspaceId,
        conversationId: analysis.conversationId,
        leadId,
        sourceConnectionId: rule.sourceConnectionId,
        config,
        since: new Date(analysis.createdAt.getTime() - config.lookbackDays * 86_400_000),
      });
      blockedBy =
        rule.version !== analysis.ruleVersion
          ? "ai_rule_changed"
          : connection.version !== analysis.connectionVersion ||
              source.version !== analysis.sourceConnectionVersion
            ? "integration_changed"
            : aiLeadHash(lead) !== analysis.leadSnapshotHash
              ? "ai_lead_changed"
              : local.revision !== analysis.sourceRevision
                ? "ai_sources_changed"
                : null;
    } catch (error) {
      blockedBy =
        error instanceof Error && /^(ai_|integration_)/.test(error.message)
          ? error.message
          : "ai_source_access_unavailable";
    }
    analyses.push({
      id: analysis.id,
      ruleId: rule.id,
      ruleName: rule.name,
      ruleVersion: analysis.ruleVersion,
      leadId,
      conversationId: analysis.conversationId,
      state: analysis.state as AiAnalysis["state"],
      version: analysis.version,
      model: analysis.model,
      promptVersion: analysis.promptVersion,
      jobId: analysis.jobId,
      jobState,
      errorCode: analysis.errorCode ?? jobError,
      blockedBy,
      output: analysis.output as unknown as AiOutput | null,
      sources: (analysis.context.sources ?? []) as AiSource[],
      warnings: (analysis.context.warnings ?? []) as string[],
      appliedChanges: analysis.appliedChanges,
      createdAt: analysis.createdAt.toISOString(),
      reviewedAt: analysis.reviewedAt?.toISOString() ?? null,
      usage: usages
        .filter((item) => item.analysisId === analysis.id)
        .map(
          ({
            state,
            inputTokens,
            cachedInputTokens,
            outputTokens,
            totalTokens,
            reservedTokens,
            estimatedCostMicrousd,
            pricingVersion,
            providerRequestId,
          }) => ({
            state,
            inputTokens,
            cachedInputTokens,
            outputTokens,
            totalTokens,
            reservedTokens,
            estimatedCostMicrousd,
            pricingVersion,
            providerRequestId,
          }),
        ),
    });
  }
  const stages = await database
    .select({ id: pipelineStages.id, name: pipelineStages.name })
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.workspaceId, actor.workspaceId),
        eq(pipelineStages.pipelineId, lead.pipelineId),
        isNull(pipelineStages.archivedAt),
      ),
    );
  const fields = await aiFieldCatalog(database, actor.workspaceId);
  const editable = await assertLeadAction(database, actor, lead.id, "update")
    .then(() => true)
    .catch(() => false);
  return {
    runtimeEnabled,
    canRun: hasPermission(access.permissions, "ai.analyses.run"),
    canReview: editable && hasPermission(access.permissions, "ai.analyses.apply"),
    rules: readable
      .filter((rule) => rule.enabled)
      .map((rule) => {
        const config = aiConfigSchema.parse(rule.config);
        return { id: rule.id, name: rule.name, channelIds: config.channelIds, mode: config.mode };
      }),
    conversations: conversations.map((conversation) => ({
      id: conversation.id,
      title: conversation.title ?? conversation.id,
      channelId: conversation.channelId,
      bindingConfirmed: conversation.leadLinkSource === "manual",
    })),
    analyses,
    stages,
    fields: [
      { key: "description", label: "Description / Descrição", dataType: "textarea", options: [] },
      ...fields.map(({ key, label, dataType, options }) => ({
        key: `custom.${key}`,
        label,
        dataType,
        options,
      })),
    ],
    canCreateActivity: hasPermission(access.permissions, "activities.create.workspace"),
    canCreateWorkRequest: (await aiPlannerBoards(database, actor)).length > 0,
  };
}
