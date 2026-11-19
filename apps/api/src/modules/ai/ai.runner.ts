import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  activities,
  aiAnalyses,
  aiReconciliationItems,
  aiReconciliationRuns,
  aiRules,
  aiUsage,
  communicationConversations,
  connectorConfigs,
  pipelineStages,
  workRequests,
  type db,
} from "@scalyns/db";
import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { hasPermission, resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { getLead } from "../pipelines/pipeline.service.js";
import {
  finishIntegrationJob,
  withIntegrationLease,
  type ClaimedIntegrationJob,
} from "../integrations/integration.queue.js";
import { aiLeadHash, gatherAiSources, localAiCommunication } from "./ai.context.js";
import { reserveAiUsage, settleAiUsage } from "./ai.budget.js";
import { aiRuleConnections, assertAiActor } from "./ai.policy.js";
import { aiFieldCatalog } from "./ai.service.js";
import { reviewAiAnalysis, validateAiOutput } from "./ai.review.js";
import { aiConfigSchema, aiMaxOutputTokens, aiOutputSchema } from "./ai.validators.js";
import { automaticAiIndexes } from "./ai.planner.js";
import { isOperationalLead } from "../pipelines/pipeline.lifecycle.js";
import { AiProviderError, openAiBody, readOpenAiKey, requestOpenAi } from "./openai.provider.js";
import { deepSeekBody, readDeepSeekKey, requestDeepSeek } from "./deepseek.provider.js";
import { compatibleBody, readCompatibleKey, requestCompatible } from "./compatible.provider.js";

async function guardAiAnalysis(database: typeof db, claimed: ClaimedIntegrationJob) {
  const [analysis] = await database
    .select()
    .from(aiAnalyses)
    .where(
      and(
        eq(aiAnalyses.jobId, claimed.job.id),
        eq(aiAnalyses.workspaceId, claimed.job.workspaceId),
      ),
    )
    .limit(1);
  if (!analysis) throw notFound("ai_analysis_not_found");
  const [rule] = await database
    .select()
    .from(aiRules)
    .where(and(eq(aiRules.id, analysis.ruleId), eq(aiRules.workspaceId, analysis.workspaceId)))
    .for("update");
  if (!rule || rule.version !== analysis.ruleVersion) throw conflict("ai_rule_changed");
  await database
    .select({ id: connectorConfigs.id })
    .from(connectorConfigs)
    .where(
      and(
        eq(connectorConfigs.id, rule.sourceConnectionId),
        eq(connectorConfigs.workspaceId, rule.workspaceId),
      ),
    )
    .for("update");
  const { connection, source } = await aiRuleConnections(database, rule, "analyze");
  if (
    connection.version !== analysis.connectionVersion ||
    source.version !== analysis.sourceConnectionVersion
  )
    throw conflict("integration_changed");
  const principal = await resolveMembershipPermissions(database, analysis.requestedByMembershipId);
  if (!principal || principal.membership.workspaceId !== analysis.workspaceId)
    throw forbidden("permission_denied");
  const actor = {
    workspaceId: analysis.workspaceId,
    membershipId: principal.membership.id,
    userId: principal.membership.userId,
  };
  await assertAiActor(database, actor, "run");
  if (
    claimed.job.trigger === "scheduled" &&
    (!rule.scheduleEnabled ||
      !principal.isAdmin ||
      rule.runAsMembershipId !== actor.membershipId ||
      !hasPermission(principal.permissions, "integrations.manage.workspace"))
  )
    throw forbidden("ai_rule_disabled");
  if (claimed.job.trigger === "reconciliation") {
    const [origin] = await database
      .select({ state: aiReconciliationRuns.state })
      .from(aiReconciliationItems)
      .innerJoin(aiReconciliationRuns, and(
        eq(aiReconciliationRuns.id, aiReconciliationItems.runId),
        eq(aiReconciliationRuns.workspaceId, analysis.workspaceId),
      ))
      .where(and(
        eq(aiReconciliationItems.workspaceId, analysis.workspaceId),
        eq(aiReconciliationItems.analysisId, analysis.id),
      ))
      .limit(1);
    if (!origin || origin.state === "canceled") throw forbidden("ai_reconciliation_canceled");
  }
  await database
    .select({ id: communicationConversations.id })
    .from(communicationConversations)
    .where(
      and(
        eq(communicationConversations.id, analysis.conversationId),
        eq(communicationConversations.workspaceId, analysis.workspaceId),
      ),
    )
    .for("update");
  const lead = await getLead(database, { ...actor, scope: "workspace", leadId: analysis.leadId });
  if (
    aiLeadHash(lead) !== analysis.leadSnapshotHash ||
    !isOperationalLead(lead) ||
    lead.pipelineId !== rule.pipelineId
  )
    throw conflict("ai_lead_changed");
  const config = aiConfigSchema.parse(rule.config);
  const local = await localAiCommunication(database, {
    workspaceId: actor.workspaceId,
    conversationId: analysis.conversationId,
    leadId: lead.id,
    sourceConnectionId: rule.sourceConnectionId,
    config,
    since: analysis.sourceStart ?? new Date(analysis.createdAt.getTime() - config.lookbackDays * 86_400_000),
    until: analysis.sourceEnd ?? undefined,
  });
  if (local.revision !== analysis.sourceRevision) throw conflict("ai_sources_changed");
  return { analysis, rule, config, lead, actor, local, connection };
}

export async function executeAiJob(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  claimed: ClaimedIntegrationJob,
) {
  let reservationId: string | undefined;
  try {
    const [existing] = await database
      .select()
      .from(aiAnalyses)
      .where(
        and(
          eq(aiAnalyses.jobId, claimed.job.id),
          eq(aiAnalyses.workspaceId, claimed.job.workspaceId),
        ),
      )
      .limit(1);
    if (!existing) throw notFound("ai_analysis_not_found");
    if (existing.state === "failed") {
      await finishIntegrationJob(database, claimed, {
        state: "dead",
        attemptState: "failed",
        code: existing.errorCode ?? "ai_processing_failed",
      });
      return;
    }
    if (existing.state === "pending") {
      const previous = await database
        .select()
        .from(aiUsage)
        .where(eq(aiUsage.analysisId, existing.id));
      // A crash after dispatch cannot prove whether the provider billed/completed it. Never infer twice silently.
      if (previous.some((usage) => usage.state !== "rejected")) {
        for (const usage of previous.filter((item) => item.state === "reserved"))
          await settleAiUsage(database, usage.id, null, usage.providerRequestId);
        throw new AiProviderError("ai_request_uncertain", false, true);
      }
      const current = await withIntegrationLease(database, claimed, (database) =>
        guardAiAnalysis(database, claimed),
      );
      const beforeNetwork = () =>
        withIntegrationLease(database, claimed, async (database) => {
          await guardAiAnalysis(database, claimed);
        });
      const gathered = await gatherAiSources(database, current.local, {
        workspaceId: current.actor.workspaceId,
        sourceConnectionId: current.rule.sourceConnectionId,
        config: current.config,
        secretsEncryptionKey: env.secretsEncryptionKey,
        beforeNetwork,
      });
      if (!gathered.sources.length) throw badRequest("ai_no_content_available");
      const fields = (await aiFieldCatalog(database, current.actor.workspaceId)).filter((field) =>
        current.config.allowedFields.includes(`custom.${field.key}`),
      );
      const stages = await database
        .select({ id: pipelineStages.id, name: pipelineStages.name })
        .from(pipelineStages)
        .where(
          and(
            eq(pipelineStages.workspaceId, current.actor.workspaceId),
            eq(pipelineStages.pipelineId, current.rule.pipelineId),
          ),
        );
      const selectedValues = Object.fromEntries(
        current.config.allowedFields.map((key) => [
          key,
          key === "description"
            ? current.lead.description
            : (current.lead.customFields[key.replace(/^custom\./, "")] ?? null),
        ]),
      );
      const [openActivities, openWorkRequests] = await Promise.all([
        current.config.planner?.activities
          ? database.select({ dueAt: activities.dueAt, id: activities.id, priority: activities.priority, status: activities.status, title: activities.title, type: activities.type }).from(activities).where(and(eq(activities.workspaceId, current.actor.workspaceId), eq(activities.leadId, current.lead.id), inArray(activities.status, ["pending"]), isNull(activities.archivedAt))).orderBy(activities.dueAt).limit(20)
          : Promise.resolve([]),
        current.config.planner?.workRequests
          ? database.select({ dueDate: workRequests.dueDate, id: workRequests.id, priority: workRequests.priority, relatedProjectRef: workRequests.relatedProjectRef, status: workRequests.status, title: workRequests.title, waitingReason: workRequests.waitingReason }).from(workRequests).where(and(eq(workRequests.workspaceId, current.actor.workspaceId), isNull(workRequests.archivedAt), inArray(workRequests.status, ["new", "todo", "in_progress", "waiting"]), or(eq(workRequests.relatedProjectRef, `lead:${current.lead.id}`), sql`${workRequests.customFields}->>'leadId' = ${current.lead.id}`, current.lead.primaryContactId ? eq(workRequests.contactId, current.lead.primaryContactId) : undefined))).orderBy(workRequests.dueDate).limit(20)
          : Promise.resolve([]),
      ]);
      const context = {
        analysisGoal: current.config.instructions,
        outputLocale: current.config.locale,
        mode: current.config.mode,
        planner: current.config.planner,
        analysisTime: current.analysis.createdAt.toISOString(),
        observationWindow: current.analysis.sourceStart && current.analysis.sourceEnd ? { start: current.analysis.sourceStart.toISOString(), end: current.analysis.sourceEnd.toISOString() } : null,
        timezone: current.config.reconciliation.timezone,
        mappedOutcomeStages: current.config.reconciliation.enabled ? current.config.reconciliation.stageMappings : [],
        lead: {
          title: current.lead.title,
          currentStageId: current.lead.stageId,
          recordKind: current.lead.recordKind,
          status: current.lead.status,
          scheduledAt: current.lead.scheduledAt?.toISOString() ?? null,
          firstServiceAt: current.lead.firstServiceAt?.toISOString() ?? null,
          nextServiceAt: current.lead.nextServiceAt?.toISOString() ?? null,
          completedServiceCount: current.lead.completedServiceCount,
          selectedFields: selectedValues,
        },
        openActivities,
        openWorkRequests,
        allowedFields: current.config.allowedFields,
        fieldDefinitions: fields.map(({ key, label, dataType, options }) => ({
          key: `custom.${key}`,
          label,
          dataType,
          options,
        })),
        allowedTransitions: current.config.transitions
          .filter((transition) => transition.fromStageId === current.lead.stageId)
          .map((transition) => ({
            ...transition,
            toStageName: stages.find((stage) => stage.id === transition.toStageId)?.name,
          })),
        sources: gathered.sources,
        warnings: gathered.warnings,
      };
      const body =
        current.connection.connectorKey === "deepseek"
          ? deepSeekBody(context, current.config.model)
          : ["groq", "openrouter"].includes(current.connection.connectorKey)
            ? compatibleBody(context, current.config.model)
            : openAiBody(context, current.config.model);
      const reservation = await withIntegrationLease(database, claimed, async (database) => {
        await guardAiAnalysis(database, claimed);
        // UTF-8 bytes are a deliberately conservative text-token ceiling, plus schema/message overhead and bounded output.
        return reserveAiUsage(database, {
          workspaceId: current.actor.workspaceId,
          connectionId: current.connection.id,
          analysisId: current.analysis.id,
          attempt: claimed.job.attempts,
          reservedTokens:
            Buffer.byteLength(JSON.stringify(body), "utf8") + 1024 + aiMaxOutputTokens,
        });
      });
      reservationId = reservation.id;
      const response =
        current.connection.connectorKey === "deepseek"
          ? await requestDeepSeek(
              readDeepSeekKey(current.connection.config, env.secretsEncryptionKey),
              body as ReturnType<typeof deepSeekBody>,
            )
          : ["groq", "openrouter"].includes(current.connection.connectorKey)
            ? await requestCompatible(
                current.connection.connectorKey as "groq" | "openrouter",
                readCompatibleKey(
                  current.connection.connectorKey as "groq" | "openrouter",
                  current.connection.config,
                  env.secretsEncryptionKey,
                ),
                body as ReturnType<typeof compatibleBody>,
              )
            : await requestOpenAi(
                readOpenAiKey(current.connection.config, env.secretsEncryptionKey),
                body as ReturnType<typeof openAiBody>,
              );
      await settleAiUsage(database, reservation.id, response.usage, response.providerRequestId);
      reservationId = undefined;
      if (response.errorCode) throw badRequest(response.errorCode);
      const output = await validateAiOutput(database, response.result, {
        workspaceId: current.actor.workspaceId,
        pipelineId: current.lead.pipelineId,
        stageId: current.lead.stageId,
        config: current.config,
        sources: gathered.sources,
        warnings: gathered.warnings,
      });
      await withIntegrationLease(database, claimed, async (database) => {
        await guardAiAnalysis(database, claimed);
        await database
          .update(aiAnalyses)
          .set({
            state: "ready",
            output: output as unknown as Record<string, unknown>,
            context: { sources: gathered.sources, warnings: gathered.warnings, originalStageId: current.lead.stageId },
            version: current.analysis.version + 1,
            updatedAt: new Date(),
            errorCode: null,
          })
          .where(and(eq(aiAnalyses.id, current.analysis.id), eq(aiAnalyses.state, "pending")));
        await database
          .update(aiReconciliationItems)
          .set({
            state: output.requiresReview ? "review" : "pending",
            classification: output.outcome,
            confidence: String(output.confidence),
            summary: output.summary,
            evidence: output.evidenceReferences.map((reference) => ({
              sourceId: reference.sourceId,
              quote: reference.quote,
            })),
            proposedActions: output.proposedChanges,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(aiReconciliationItems.analysisId, current.analysis.id),
              eq(aiReconciliationItems.workspaceId, current.actor.workspaceId),
            ),
          );
        await createAuditLog(database, {
          action: "ai.analysis.ready",
          workspaceId: current.actor.workspaceId,
          actorMembershipId: current.actor.membershipId,
          resourceType: "lead",
          resourceId: current.lead.id,
          metadata: {
            analysisId: current.analysis.id,
            ruleId: current.rule.id,
            sourceCount: gathered.sources.length,
            warningCount: gathered.warnings.length,
            proposalCount: output.proposedChanges.length,
          },
        });
      });
    }
    const [ready] = await database.select().from(aiAnalyses).where(eq(aiAnalyses.id, existing.id));
    if (ready?.state === "ready" && ready.output) {
      const [rule] = await database.select().from(aiRules).where(eq(aiRules.id, ready.ruleId));
      const principal = rule
        ? await resolveMembershipPermissions(database, rule.runAsMembershipId)
        : null;
      const output = aiOutputSchema.parse(ready.output);
      const config = rule ? aiConfigSchema.parse(rule.config) : null;
      const appliedIndexes = (ready.appliedChanges as Array<{ index?: number }>).map((change) => change.index);
      const indexes = config ? automaticAiIndexes(output, config, ready.context.sources as import("@scalyns/api-contracts").AiSource[], ready.context.warnings as string[]).filter((index) => !appliedIndexes.includes(index)) : [];
      if (
        principal &&
        indexes.length
      ) {
        try {
          await withIntegrationLease(
            database,
            claimed,
            (database) =>
              reviewAiAnalysis(
                database,
                ready.id,
                {
                  expectedVersion: ready.version,
                  action: "apply",
                  changes: indexes.map((index) => ({ index })),
                },
                {
                  workspaceId: ready.workspaceId,
                  membershipId: principal.membership.id,
                  userId: principal.membership.userId,
                },
                true,
              ),
            "ai.apply",
          );
        } catch (error) {
          if (error instanceof Error && error.message === "integration_lease_lost") throw error;
          // A bounded automatic recipe falls back to explicit review; it never silently broadens its authority.
          await withIntegrationLease(database, claimed, async (database) => {
            await database
              .update(aiAnalyses)
              .set({ errorCode: "ai_human_review_required" })
              .where(and(eq(aiAnalyses.id, ready.id), eq(aiAnalyses.state, "ready")));
          });
        }
      }
    }
    await finishIntegrationJob(database, claimed, {
      state: "succeeded",
      attemptState: "succeeded",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "integration_lease_lost") return;
    const provider = error instanceof AiProviderError ? error : null;
    if (reservationId)
      await settleAiUsage(
        database,
        reservationId,
        null,
        provider?.providerRequestId ?? null,
        Boolean(provider && !provider.uncertain),
      );
    const safeCodes =
      /^(ai_(?:[a-z_]+)|integration_(?:changed|paused|disconnected|capability_denied|credential_test_required)|permission_denied|quo_api_key_required)$/;
    const code =
      error instanceof Error && safeCodes.test(error.message)
        ? error.message
        : "ai_processing_failed";
    const retry = Boolean(
      provider?.retryable &&
      !provider.uncertain &&
      claimed.job.failures + 1 < claimed.job.maxFailures,
    );
    await finishIntegrationJob(database, claimed, {
      state: retry ? "retry" : "dead",
      attemptState: "failed",
      code,
      failure: true,
      delayMs: Math.max(
        provider?.retryAfterMs ?? 0,
        15_000 * 2 ** Math.min(claimed.job.failures, 6),
      ),
    });
    logger.error(`AI job ${claimed.job.id} attempt ${claimed.job.attempts}: ${code}`);
  }
}

