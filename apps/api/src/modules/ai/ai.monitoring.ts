import { and, desc, eq, inArray } from "drizzle-orm";
import {
  aiAnalyses,
  aiRules,
  aiUsage,
  connectorConfigs,
  integrationJobs,
  leads,
  type db,
} from "@scalyns/db";
import type {
  AiMonitoring,
  AiMonitoringAnalysis,
  AiMonitoringUsage,
} from "@scalyns/api-contracts";
import { assertAiActor, type AiActor } from "./ai.policy.js";
import { listAiReconciliationRuns } from "./ai.service.js";
import { integrationQueueStatus } from "../integrations/integration.status.js";

const AI_JOB_KINDS = ["openai.analyze", "deepseek.analyze", "groq.analyze", "openrouter.analyze", "ai.reconciliation", "ai.report"];

export async function getAiMonitoring(database: typeof db, actor: AiActor): Promise<AiMonitoring> {
  await assertAiActor(database, actor, "read");
  const workspaceId = actor.workspaceId;
  const [scans, analyses, jobRows, sources] = await Promise.all([
    listAiReconciliationRuns(database, workspaceId),
    database
      .select({
        id: aiAnalyses.id,
        leadId: aiAnalyses.leadId,
        leadTitle: leads.title,
        ruleId: aiAnalyses.ruleId,
        ruleName: aiRules.name,
        state: aiAnalyses.state,
        model: aiAnalyses.model,
        errorCode: aiAnalyses.errorCode,
        jobId: aiAnalyses.jobId,
        jobState: integrationJobs.state,
        jobErrorCode: integrationJobs.lastErrorCode,
        createdAt: aiAnalyses.createdAt,
      })
      .from(aiAnalyses)
      .innerJoin(
        aiRules,
        and(eq(aiRules.id, aiAnalyses.ruleId), eq(aiRules.workspaceId, aiAnalyses.workspaceId)),
      )
      .innerJoin(
        leads,
        and(eq(leads.id, aiAnalyses.leadId), eq(leads.workspaceId, aiAnalyses.workspaceId)),
      )
      .leftJoin(
        integrationJobs,
        and(eq(integrationJobs.id, aiAnalyses.jobId), eq(integrationJobs.workspaceId, aiAnalyses.workspaceId)),
      )
      .where(eq(aiAnalyses.workspaceId, workspaceId))
      .orderBy(desc(aiAnalyses.createdAt))
      .limit(30),
    database
      .select({
        id: integrationJobs.id,
        kind: integrationJobs.kind,
        state: integrationJobs.state,
        errorCode: integrationJobs.lastErrorCode,
        createdAt: integrationJobs.createdAt,
      })
      .from(integrationJobs)
      .where(and(eq(integrationJobs.workspaceId, workspaceId), inArray(integrationJobs.kind, AI_JOB_KINDS)))
      .orderBy(desc(integrationJobs.createdAt))
      .limit(60),
    database
      .select({
        id: connectorConfigs.id,
        label: connectorConfigs.label,
        provider: connectorConfigs.connectorKey,
        status: connectorConfigs.status,
        lastSyncAt: connectorConfigs.lastSyncAt,
        lastError: connectorConfigs.lastError,
        lastTestedAt: connectorConfigs.lastTestedAt,
        lastTestError: connectorConfigs.lastTestError,
      })
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "quo")))
      .orderBy(desc(connectorConfigs.updatedAt)),
  ]);

  const usageRows = analyses.length
    ? await database
        .select()
        .from(aiUsage)
        .where(
          and(
            eq(aiUsage.workspaceId, workspaceId),
            inArray(
              aiUsage.analysisId,
              analyses.map((analysis) => analysis.id),
            ),
          ),
        )
    : [];
  const usageByAnalysis = new Map<string, AiMonitoringUsage>();
  for (const usage of usageRows) {
    const current = usageByAnalysis.get(usage.analysisId) ?? {
      requests: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      reservedTokens: 0,
      unknownRequests: 0,
      pendingRequests: 0,
      estimatedCostMicrousd: 0,
    };
    current.requests += 1;
    current.inputTokens += usage.inputTokens ?? 0;
    current.cachedInputTokens += usage.cachedInputTokens ?? 0;
    current.outputTokens += usage.outputTokens ?? 0;
    current.totalTokens += usage.totalTokens ?? 0;
    current.reservedTokens += usage.reservedTokens ?? 0;
    current.estimatedCostMicrousd += usage.estimatedCostMicrousd ?? 0;
    if (usage.state === "unknown") current.unknownRequests += 1;
    if (usage.state === "reserved" || usage.state === "unknown") current.pendingRequests += 1;
    usageByAnalysis.set(usage.analysisId, current);
  }

  const ruleNames = new Map(
    (
      await database
        .select({ id: aiRules.id, name: aiRules.name })
        .from(aiRules)
        .where(eq(aiRules.workspaceId, workspaceId))
    ).map((rule) => [rule.id, rule.name]),
  );
  const jobCounts = { failed: 0, pending: 0, retry: 0, running: 0, succeeded: 0 };
  for (const job of jobRows) {
    if (job.errorCode === "ai_reconciliation_canceled") continue;
    if (job.state === "pending") jobCounts.pending += 1;
    else if (job.state === "running") jobCounts.running += 1;
    else if (job.state === "retry") jobCounts.retry += 1;
    else if (job.state === "succeeded") jobCounts.succeeded += 1;
    else jobCounts.failed += 1;
  }

  const mappedAnalyses: AiMonitoringAnalysis[] = analyses.map((analysis) => ({
    ...analysis,
    createdAt: analysis.createdAt.toISOString(),
    jobState: analysis.jobState ?? null,
    jobErrorCode: analysis.jobErrorCode ?? null,
    ruleName: analysis.ruleName || ruleNames.get(analysis.ruleId) || "AI recipe",
    usage: usageByAnalysis.get(analysis.id) ?? {
      requests: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      reservedTokens: 0,
      unknownRequests: 0,
      pendingRequests: 0,
      estimatedCostMicrousd: 0,
    },
  }));

  return {
    generatedAt: new Date().toISOString(),
    analyses: mappedAnalyses,
    scans: scans.map((run) => ({
      appliedActions: run.appliedActions,
      completedAt: run.completedAt,
       createdAt: run.createdAt,
       archivedAt: run.archivedAt,
      createdLeads: run.createdLeads,
      day: run.day,
      errorCode: run.errorCode,
      id: run.id,
      items: run.items.map((item) => ({
        analysisId: item.analysisId,
        conversationId: item.conversationId,
        createdAt: item.createdAt,
        errorCode: item.errorCode,
        id: item.id,
        leadId: item.leadId,
        state: item.state,
         updatedAt: item.updatedAt,
         analysisState: item.analysisState,
         jobState: item.jobState,
         leadTitle: item.leadTitle,
      })),
      processedItems: run.processedItems,
      reviewItems: run.reviewItems,
      ruleId: run.ruleId,
      ruleName: ruleNames.get(run.ruleId) ?? "Deleted recipe",
      startedAt: run.startedAt,
       state: run.state,
       analysisCounts: {
         queued: run.items.filter((item) => item.analysisState === "pending" && item.jobState !== "running").length,
         running: run.items.filter((item) => item.analysisState === "pending" && item.jobState === "running").length,
         ready: run.items.filter((item) => item.analysisState === "ready").length,
         applied: run.items.filter((item) => item.analysisState === "applied").length,
         failed: run.items.filter((item) => item.state === "failed" || item.analysisState === "failed").length,
         discarded: run.items.filter((item) => item.analysisState === "discarded").length,
       },
      timezone: run.timezone,
      totalItems: run.totalItems,
      windowEnd: run.windowEnd,
      windowStart: run.windowStart,
    })),
    jobs: {
      ...jobCounts,
      recentFailures: jobRows
        .filter(
          (job) =>
            job.errorCode !== "ai_reconciliation_canceled" &&
            job.state !== "succeeded" &&
            job.state !== "pending" &&
            job.state !== "running" &&
            job.state !== "retry",
        )
        .slice(0, 8)
        .map((job) => ({
          createdAt: job.createdAt.toISOString(),
          errorCode: job.errorCode,
          id: job.id,
          kind: job.kind,
          state: job.state,
        })),
    },
    sources: sources.map((source) => ({
      ...source,
      lastError: source.lastError ?? null,
      lastSyncAt: source.lastSyncAt?.toISOString() ?? null,
      lastTestError: source.lastTestError ?? null,
      lastTestedAt: source.lastTestedAt?.toISOString() ?? null,
    })),
    worker: {
      running: integrationQueueStatus.running,
      lastStartedAt: integrationQueueStatus.lastStartedAt?.toISOString() ?? null,
      lastCompletedAt: integrationQueueStatus.lastCompletedAt?.toISOString() ?? null,
      lastProcessed: integrationQueueStatus.lastProcessed,
      lastError: integrationQueueStatus.lastError,
    },
  };
}

