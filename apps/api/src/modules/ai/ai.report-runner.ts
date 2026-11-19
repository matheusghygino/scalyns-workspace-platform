import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { aiReportItems, aiReports, aiReportUsage, type db } from "@scalyns/db";
import type { AiReportCoverage, AiReportFact, AiReportMetrics, AiReportNarrative, AiSource } from "@scalyns/api-contracts";
import type { ApiEnv } from "../../shared/env.js";
import type { Logger } from "../../shared/logger.js";
import { badRequest } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { syncQuoCommunications } from "../communications/communication.service.js";
import { finishIntegrationJob, withIntegrationLease, type ClaimedIntegrationJob } from "../integrations/integration.queue.js";
import type { IntegrationExecution } from "../integrations/integration.execution.js";
import { aiRuleConnections, assertAiActor, findAiRule } from "./ai.policy.js";
import { reserveAiReportUsage, settleAiReportUsage } from "./ai.budget.js";
import { aiConfigSchema, reportModelFallbacks } from "./ai.validators.js";
import { AiProviderError } from "./openai.provider.js";
import { collectReportData, loadReportCallSources } from "./ai.report-data.js";
import { proposeReportActions } from "./ai.report-actions.js";
import { fallbackReportNarrative, noActionReportFact, reportFactInstructions, reportFactJsonSchema, reportNarrativeInstructions, reportNarrativeJsonSchema, reportSourceChunks, validateReportFact, validateReportNarrative } from "./ai.report-model.js";
import { reportRequestBody, requestReportJson } from "./ai.report-provider.js";
import type { ReportRow } from "./ai.report-service.js";
import { saveExecutiveSnapshot } from "./ai.report-executive.service.js";

type Item = typeof aiReportItems.$inferSelect;
type SynthesisEntry = { itemIds: string[]; text: string };
type Synthesis = { level: number; cursor: number; inputs: SynthesisEntry[]; outputs: SynthesisEntry[] };

export function synthesisGroups(inputs: SynthesisEntry[], maxChars = 24000) {
  const groups: SynthesisEntry[][] = [];
  let group: SynthesisEntry[] = [], size = 0;
  for (const input of inputs) {
    if (group.length && size + input.text.length > maxChars) { groups.push(group); group = []; size = 0; }
    group.push(input); size += input.text.length;
  }
  if (group.length) groups.push(group);
  return groups;
}

function synthesisInputs(items: Item[]): SynthesisEntry[] {
  return items.flatMap((item) => (item.outputs as unknown as AiReportFact[]).flatMap((fact) => [
    { itemIds: [item.id], text: JSON.stringify({ itemId: item.id, area: fact.area, summary: fact.summary, topics: fact.topics, outcomes: fact.outcomes, waitingFor: fact.waitingFor, dialogue: fact.dialogue }) },
    ...fact.criticalPoints.map((point) => ({ itemIds: [item.id], text: JSON.stringify({ itemId: item.id, priority: point.priority, criticalPoint: point.text }) })),
    ...fact.actions.map((action) => ({ itemIds: [item.id], text: JSON.stringify({ itemId: item.id, suggestedAction: action.title, priority: action.priority }) })),
  ]));
}

export function reportFindingMetrics(metrics: AiReportMetrics, items: Item[]): AiReportMetrics {
  const dialogue = new Set<string>(), waitingTeam = new Set<string>(), waitingCustomer = new Set<string>();
  const outcomes = new Map<string, Set<string>>();
  const people = new Map<string, Array<{ fact: AiReportFact; at: number }>>();
  for (const item of items) {
    const sources = item.sources as unknown as AiSource[];
    const facts = (item.outputs as unknown as AiReportFact[]).map((fact) => ({ fact, at: Math.max(0, ...fact.evidence.map((entry) => Date.parse(sources.find((source) => source.id === entry.sourceId)?.occurredAt ?? "") || 0)) }));
    people.set(item.personKey, [...(people.get(item.personKey) ?? []), ...facts]);
  }
  for (const [key, entries] of people) {
    const facts = entries.sort((a, b) => a.at - b.at).map((entry) => entry.fact);
    if (facts.some((fact) => fact.dialogue && fact.area !== "spam")) dialogue.add(key);
    const latestWaiting = [...facts].reverse().find((fact) => fact.waitingFor !== "unknown");
    if (latestWaiting?.waitingFor === "team") waitingTeam.add(key);
    if (latestWaiting?.waitingFor === "customer") waitingCustomer.add(key);
    for (const fact of facts) if (fact.area !== "spam") for (const outcome of fact.outcomes) {
      const set = outcomes.get(outcome) ?? new Set<string>(); set.add(key); outcomes.set(outcome, set);
    }
  }
  return { ...metrics, dialogueContacts: dialogue.size, awaitingTeam: waitingTeam.size, awaitingCustomer: waitingCustomer.size, salesOutcomes: Object.fromEntries([...outcomes].map(([key, set]) => [key, set.size])) };
}

async function checkpoint(database: typeof db, claimed: ClaimedIntegrationJob, stage: string, delayMs = 0) {
  await finishIntegrationJob(database, claimed, { state: "retry", attemptState: "deferred", delayMs, result: { stage } });
}

/** One bounded inference per poll; inputs, cursors and usage are durable across worker restarts. */
export async function executeAiReportJob(database: typeof db, env: ApiEnv, logger: Logger, claimed: ClaimedIntegrationJob) {
  let report: ReportRow | undefined;
  let currentItem: Item | undefined;
  try {
    [report] = await database.select().from(aiReports).where(and(eq(aiReports.workspaceId, claimed.job.workspaceId), eq(aiReports.jobId, claimed.job.id)));
    if (!report) throw badRequest("ai_report_not_found");
    if (["canceled", "ready", "partial"].includes(report.state)) {
      await finishIntegrationJob(database, claimed, { state: report.state === "canceled" ? "dead" : "succeeded", attemptState: "succeeded", code: report.state === "canceled" ? "ai_report_canceled" : undefined }); return;
    }
    if (claimed.job.failures >= claimed.job.maxFailures) throw badRequest("ai_report_retry_exhausted");
    const principal = await resolveMembershipPermissions(database, report.requestedByMembershipId);
    if (!principal) throw badRequest("permission_denied");
    const actor = { workspaceId: report.workspaceId, membershipId: principal.membership.id, userId: principal.membership.userId };
    await assertAiActor(database, actor, "run", true);
    const rule = await findAiRule(database, report.workspaceId, report.ruleId);
    const currentConfig = aiConfigSchema.parse(rule.config);
    const config = aiConfigSchema.parse(report.config.settings);
    if (config.channelIds.some((id) => !currentConfig.channelIds.includes(id))) throw badRequest("ai_channel_not_authorized");
    const { connection, source } = await aiRuleConnections(database, rule, "analyze");
    const reportId = report.id;
    const execution: IntegrationExecution = {
      jobId: claimed.job.id, attempt: claimed.job.attempts, completedEntities: [],
      beforeNetwork: () => withIntegrationLease(database, claimed, async () => undefined),
      persist: (operation) => withIntegrationLease(database, claimed, operation),
      effect: (operation) => withIntegrationLease(database, claimed, operation),
    };
    if (["queued", "collecting"].includes(report.state)) {
      await withIntegrationLease(database, claimed, async (tx) => {
        await tx.update(aiReports).set({ state: "collecting", updatedAt: new Date(), errorCode: null }).where(eq(aiReports.id, reportId));
      });
      const fresh = source.lastSyncAt && Date.now() - source.lastSyncAt.getTime() < 120_000;
      let syncWarning: string | undefined;
      if (!fresh) {
        try { await syncQuoCommunications(database, { connectorConfigId: source.id, contactsPages: 2, limit: 50 }, { ...actor, logger, correlationId: claimed.job.correlationId, secretsEncryptionKey: env.secretsEncryptionKey }, execution); }
        catch (error) {
          if (error instanceof Error && error.message === "integration_lease_lost") throw error;
          syncWarning = error instanceof Error && error.message === "quo_sync_already_running" ? "quo_sync_in_progress_snapshot" : "quo_sync_incomplete_snapshot";
        }
      }
      await execution.beforeNetwork();
      const collected = await collectReportData(database, report, actor, config, execution.beforeNetwork);
      if (syncWarning) { collected.coverage.syncComplete = false; collected.coverage.warnings.push(syncWarning); }
      await withIntegrationLease(database, claimed, async (tx) => {
        for (let start = 0; start < collected.items.length; start += 100) await tx.insert(aiReportItems).values(collected.items.slice(start, start + 100)).onConflictDoNothing();
        await tx.update(aiReports).set({ state: "analyzing", config: { ...report!.config, jobberConnectionIds: collected.jobberConnectionIds }, metrics: collected.metrics as unknown as Record<string, unknown>, coverage: collected.coverage as unknown as Record<string, unknown>, totalItems: collected.items.length, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
      });
      await checkpoint(database, claimed, "analyzing"); return;
    }

    const invoke = async (requestKey: string, instructions: string, context: Record<string, unknown>, schema: Record<string, unknown>, maxOutput = 4096) => {
      const models = reportModelFallbacks(connection.connectorKey, config.model);
      let lastRetryAfterMs = 0;
      const modelErrors: string[] = [];
      for (const model of models) {
        const usageKey = `${requestKey}:${model}`;
        const previous = await database.select().from(aiReportUsage).where(and(eq(aiReportUsage.reportId, reportId), eq(aiReportUsage.requestKey, usageKey))).orderBy(desc(aiReportUsage.attempt));
        if (previous.some((usage) => usage.state !== "rejected")) {
          for (const usage of previous.filter((entry) => entry.state === "reserved")) await settleAiReportUsage(database, usage.id, null, usage.providerRequestId);
          throw new AiProviderError("ai_request_uncertain", false, true);
        }
        const body = reportRequestBody(connection.connectorKey, model, instructions, context, schema);
        if (connection.connectorKey === "openai") Object.assign(body, { max_output_tokens: maxOutput }); else Object.assign(body, { max_tokens: maxOutput });
        const reservation = await withIntegrationLease(database, claimed, (tx) => reserveAiReportUsage(tx, {
          workspaceId: actor.workspaceId, connectionId: connection.id, reportId, requestKey: usageKey, attempt: claimed.job.attempts,
          model, reservedTokens: Buffer.byteLength(JSON.stringify(body), "utf8") + 1024 + maxOutput,
        }));
        try {
          const result = await requestReportJson(connection, body, env.secretsEncryptionKey);
          await settleAiReportUsage(database, reservation.id, result.usage, result.providerRequestId);
          if (result.errorCode) throw badRequest(result.errorCode);
          if (model !== config.model) {
            const nextConfig = { ...config, model };
            await database.update(aiReports).set({ config: { ...report!.config, settings: nextConfig }, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
            config.model = model as typeof config.model;
            report!.config = { ...report!.config, settings: nextConfig };
          }
          return result.result;
        } catch (error) {
          // Retain an unknown reservation for an ambiguous dispatch; never repeat inference silently.
          await settleAiReportUsage(database, reservation.id, null, null, error instanceof AiProviderError && error.retryable && !error.uncertain);
          if (error instanceof AiProviderError && !error.uncertain && ["ai_rate_limited", "ai_model_unavailable"].includes(error.message)) {
            lastRetryAfterMs = Math.max(lastRetryAfterMs, error.retryAfterMs);
            modelErrors.push(`${model}:${error.message}`);
            continue;
          }
          throw error;
        }
      }
      if (modelErrors.length && modelErrors.every((error) => error.endsWith(":ai_model_unavailable")))
        throw new AiProviderError("ai_model_unavailable", false, false);
      throw new AiProviderError("ai_rate_limited", true, false, lastRetryAfterMs, null);
    };

    if (report.state === "analyzing") {
      [currentItem] = await database.select().from(aiReportItems).where(and(eq(aiReportItems.reportId, report.id), inArray(aiReportItems.state, ["pending", "analyzing"]))).orderBy(asc(aiReportItems.id)).limit(1);
      if (currentItem) {
        let item = currentItem;
        let sources = item.sources as unknown as AiSource[];
        if (!item.context.sourcesLoaded) {
          const loaded = await loadReportCallSources(database, report.workspaceId, source, (item.context.calls ?? []) as Parameters<typeof loadReportCallSources>[3], config.callContent, execution.beforeNetwork, env.secretsEncryptionKey);
          sources = [...sources, ...loaded.sources];
          const chunks = reportSourceChunks(sources);
          const coverage = report.coverage as unknown as AiReportCoverage;
          const [updated] = await withIntegrationLease(database, claimed, async (tx) => {
            await tx.update(aiReports).set({ coverage: { ...coverage, warnings: [...new Set([...coverage.warnings, ...loaded.warnings])], transcriptsAvailable: coverage.transcriptsAvailable + loaded.transcriptsAvailable, unavailableCalls: coverage.unavailableCalls + loaded.unavailableCalls }, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
            return tx.update(aiReportItems).set({ state: "analyzing", sources: sources as unknown as Array<Record<string, unknown>>, context: { ...item.context, sourcesLoaded: true, callEvidence: loaded.allSources }, warnings: loaded.warnings, chunkCount: chunks.length, updatedAt: new Date() }).where(eq(aiReportItems.id, item.id)).returning();
          });
          item = updated!; currentItem = item;
        }
        const chunks = reportSourceChunks(sources);
        const chunk = chunks[item.nextChunk];
        let fact: AiReportFact | undefined;
        if (chunk) {
          if (chunk.every((entry) => entry.id.startsWith("metadata:"))) {
            fact = { summary: report.locale === "en" ? "Call records without conversational text; no human dialogue or business outcome inferred." : "Registros de chamadas sem texto de conversa; diálogo humano e resultado comercial não foram inferidos.", area: "other", topics: [], dialogue: false, waitingFor: "unknown", outcomes: [], criticalPoints: [], evidence: [{ sourceId: chunk[0]!.id, quote: chunk[0]!.text }], actions: [] };
          } else {
            const value = await invoke(`item:${item.id}:${item.nextChunk}:r${Number(item.context.retry ?? 0)}`, reportFactInstructions, {
              task: "communication_daily_item", outputLocale: report.locale, analysisGoal: config.instructions,
              observationWindow: { from: report.windowStart.toISOString(), to: report.windowEnd.toISOString(), timezone: report.timezone },
              conversation: { id: item.conversationId, name: item.name, channel: item.context.channelLabel, areaHint: item.context.areaHint },
              crmLead: item.context.lead, openActivities: item.context.openActivities, openWorkRequests: item.context.openWorkRequests,
              crmFields: { lead: config.allowedFields, contact: config.allowedContactFields ?? [] },
              chunkIndex: item.nextChunk, chunkCount: chunks.length, sources: chunk,
            }, reportFactJsonSchema);
            try {
              fact = validateReportFact(value, chunk);
            } catch (error) {
              if (connection.connectorKey !== "deepseek" || !(error instanceof Error) || !["ai_evidence_invalid", "ai_report_output_invalid"].includes(error.message)) throw error;
              fact = noActionReportFact(chunk, report.locale);
              item = { ...item, warnings: [...new Set([...item.warnings, "ai_evidence_fallback"])] };
            }
          }
        }
        const nextChunk = item.nextChunk + (chunk ? 1 : 0);
        const completed = nextChunk >= chunks.length;
        const outputs = [...item.outputs, ...(fact ? [fact as unknown as Record<string, unknown>] : [])];
        const coverageWarnings = item.warnings.filter((warning) => warning === "ai_evidence_fallback");
        await withIntegrationLease(database, claimed, async (tx) => {
          const [updated] = await tx.update(aiReportItems).set({ outputs, nextChunk, state: completed ? "completed" : "analyzing", errorCode: null, warnings: item.warnings, updatedAt: new Date() }).where(eq(aiReportItems.id, item.id)).returning();
          if (completed) await proposeReportActions(tx, report!, updated!, config);
          const [current] = coverageWarnings.length ? await tx.select({ coverage: aiReports.coverage }).from(aiReports).where(eq(aiReports.id, reportId)).for("update") : [];
          const coverage = current?.coverage as Record<string, unknown> | undefined;
          await tx.update(aiReports).set({ processedItems: completed ? sql`${aiReports.processedItems}+1` : sql`${aiReports.processedItems}`, ...(coverage ? { coverage: { ...coverage, warnings: [...new Set([...(coverage.warnings as string[] ?? []), ...coverageWarnings])] } } : {}), errorCode: null, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
        });
        await checkpoint(database, claimed, "analyzing"); return;
      }
      const items = await database.select().from(aiReportItems).where(eq(aiReportItems.reportId, report.id)).orderBy(asc(aiReportItems.id));
      const metrics = reportFindingMetrics(report.metrics as unknown as AiReportMetrics, items);
      const inputs = synthesisInputs(items);
      if (!inputs.length) {
        const coverage = report.coverage as unknown as AiReportCoverage;
        const narrative: AiReportNarrative = { executiveSummary: report.locale === "en" ? "No analyzable communication was available in the selected period. Review collection coverage and item errors before drawing business conclusions." : "Nenhuma comunicação analisável ficou disponível no período selecionado. Consulte a cobertura da coleta e os erros dos itens antes de concluir resultados comerciais ou operacionais.", sections: [] };
        await withIntegrationLease(database, claimed, async (tx) => {
          await tx.update(aiReports).set({ metrics: metrics as unknown as Record<string, unknown>, narrative: narrative as unknown as Record<string, unknown>, state: report!.failedItems || !coverage.syncComplete || coverage.warnings.length ? "partial" : "ready", completedAt: new Date(), updatedAt: new Date() }).where(eq(aiReports.id, reportId));
          await saveExecutiveSnapshot(tx, { reportId, workspaceId: report!.workspaceId, locale: report!.locale, metrics, coverage, narrative });
        });
        await finishIntegrationJob(database, claimed, { state: "succeeded", attemptState: "succeeded" }); return;
      }
      await withIntegrationLease(database, claimed, async (tx) => {
        await tx.update(aiReports).set({ state: "summarizing", metrics: metrics as unknown as Record<string, unknown>, synthesis: { level: 0, cursor: 0, inputs, outputs: [] }, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
      });
      await checkpoint(database, claimed, "summarizing"); return;
    }

    const synthesis = report.synthesis as unknown as Synthesis;
    if (synthesis.level > 8) throw badRequest("ai_report_synthesis_limit");
    const groups = synthesisGroups(synthesis.inputs);
    const group = groups[synthesis.cursor];
    if (!group) throw badRequest("ai_report_output_invalid");
    const ids = new Set(group.flatMap((entry) => entry.itemIds));
    const value = await invoke(`summary:${report.version}:${synthesis.level}:${synthesis.cursor}`, reportNarrativeInstructions, {
      task: "communication_daily_synthesis", outputLocale: report.locale, reportName: report.name,
      observationWindow: { from: report.windowStart.toISOString(), to: report.windowEnd.toISOString(), timezone: report.timezone },
      coverage: report.coverage, metrics: { ...(report.metrics ?? {}), services: undefined },
      findings: group.map((entry) => ({ itemIds: entry.itemIds, content: entry.text })),
      brevity: "Executive summary at most 100 words. Four management sections: strengths, attention points, what to improve, what to maintain. At most 3 short points per section. Aggregate patterns; never enumerate customers/calls.",
    }, reportNarrativeJsonSchema, 2048);
    let narrative: AiReportNarrative;
    try {
      narrative = validateReportNarrative(value, ids);
    } catch (error) {
      if (connection.connectorKey !== "deepseek" || !(error instanceof Error) || !["ai_report_output_invalid", "ai_evidence_invalid"].includes(error.message)) throw error;
      const fallbackItems = await database.select().from(aiReportItems).where(eq(aiReportItems.reportId, reportId));
      narrative = fallbackReportNarrative(report.locale, fallbackItems);
      const coverage = report.coverage as unknown as AiReportCoverage;
      await withIntegrationLease(database, claimed, async (tx) => {
        await tx.update(aiReports).set({ coverage: { ...coverage, warnings: [...new Set([...coverage.warnings, "ai_report_narrative_fallback"])] } as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(aiReports.id, reportId));
      });
      report.coverage = { ...coverage, warnings: [...new Set([...coverage.warnings, "ai_report_narrative_fallback"])] };
    }
    const outputs = [...synthesis.outputs, { itemIds: [...ids], text: JSON.stringify(narrative) }];
    if (groups.length === 1) {
      const coverage = report.coverage as unknown as AiReportCoverage;
      const partial = report.failedItems > 0 || !coverage.syncComplete || coverage.unavailableCalls > 0 || coverage.warnings.length > 0;
      await withIntegrationLease(database, claimed, async (tx) => {
        const [usage] = await tx.select({ count: sql<number>`count(*)` }).from(aiReportUsage).where(and(eq(aiReportUsage.reportId, reportId), eq(aiReportUsage.state, "known")));
        await tx.update(aiReports).set({ state: partial ? "partial" : "ready", narrative: narrative as unknown as Record<string, unknown>, errorCode: null, coverage: { ...coverage, analyzedChunks: Number(usage?.count ?? 0) }, synthesis: {}, completedAt: new Date(), updatedAt: new Date() }).where(eq(aiReports.id, reportId));
        await saveExecutiveSnapshot(tx, { reportId, workspaceId: report!.workspaceId, locale: report!.locale, metrics: report!.metrics as unknown as AiReportMetrics, coverage, narrative });
        await createAuditLog(tx, { action: "ai.report.ready", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: reportId, metadata: { partial, totalItems: report!.totalItems, failedItems: report!.failedItems } });
      });
      await finishIntegrationJob(database, claimed, { state: "succeeded", attemptState: "succeeded", result: { reportId, partial } }); return;
    }
    const next = synthesis.cursor + 1 >= groups.length
      ? { level: synthesis.level + 1, cursor: 0, inputs: outputs, outputs: [] }
      : { ...synthesis, cursor: synthesis.cursor + 1, outputs };
    await withIntegrationLease(database, claimed, async (tx) => { await tx.update(aiReports).set({ synthesis: next, updatedAt: new Date() }).where(eq(aiReports.id, reportId)); });
    await checkpoint(database, claimed, "summarizing");
  } catch (error) {
    const code = error instanceof Error && /^(ai_|permission_|integration_|quo_)/.test(error.message) ? error.message : "ai_report_failed";
    if (code === "integration_lease_lost") return;
    if (code === "ai_daily_limit_reached" && report) {
      await withIntegrationLease(database, claimed, async (tx) => { await tx.update(aiReports).set({ errorCode: code, updatedAt: new Date() }).where(eq(aiReports.id, report!.id)); });
      const nextDay = new Date(); nextDay.setUTCHours(24, 0, 5, 0);
      await checkpoint(database, claimed, "waiting_budget", nextDay.getTime() - Date.now()); return;
    }
    if (error instanceof AiProviderError && error.retryable && !error.uncertain) {
      if (report) await withIntegrationLease(database, claimed, async (tx) => {
        await tx.update(aiReports).set({ errorCode: code, updatedAt: new Date() }).where(eq(aiReports.id, report!.id));
      });
      await checkpoint(database, claimed, "waiting_provider", Math.max(15_000, error.retryAfterMs)); return;
    }
    if (report && currentItem) {
      await withIntegrationLease(database, claimed, async (tx) => {
        await tx.update(aiReportItems).set({ state: "failed", errorCode: code, updatedAt: new Date() }).where(eq(aiReportItems.id, currentItem!.id));
        await tx.update(aiReports).set({ processedItems: sql`${aiReports.processedItems}+1`, failedItems: sql`${aiReports.failedItems}+1`, updatedAt: new Date() }).where(eq(aiReports.id, report!.id));
      });
      logger.error(`AI report ${report.id} item ${currentItem.id}: ${code}`);
      await checkpoint(database, claimed, "analyzing"); return;
    }
    if (report) await database.update(aiReports).set({ state: "failed", errorCode: code, completedAt: new Date(), updatedAt: new Date() }).where(and(eq(aiReports.id, report.id), sql`${aiReports.state}<>'canceled'`));
    await finishIntegrationJob(database, claimed, { state: "dead", attemptState: "failed", code });
    logger.error(`AI report ${report?.id ?? claimed.job.id}: ${code}`);
  }
}


