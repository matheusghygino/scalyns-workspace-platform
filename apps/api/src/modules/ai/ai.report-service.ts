import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { aiReportActions, aiReportItems, aiReports, aiReportUsage, aiRules, connectorConfigs, integrationEvents, integrationJobs, leads, pipelines, workspaces, type db } from "@scalyns/db";
import type { AiDailyReport, AiReportAction, AiReportCoverage, AiReportExecutive, AiReportFact, AiReportMetrics, AiReportNarrative, AiSource } from "@scalyns/api-contracts";
import { badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { aiRuleConnections, assertAiActor, findAiRule, type AiActor } from "./ai.policy.js";
import { aiConfigSchema, modelAllowedForProvider } from "./ai.validators.js";
import { addCalendarDays, calendarDateInTimezone, resolveScanWindow } from "./ai.window.js";
import { emptyReportCoverage } from "./ai.report-data.js";
import { getPipeline } from "../pipelines/pipeline.service.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { canActOnResource } from "../../shared/rbac/resource-policy.js";
import { saveExecutiveSnapshot } from "./ai.report-executive.service.js";
import { acquisitionBusinessSummary } from "../acquisition/acquisition-cycle.service.js";

export type ReportRow = typeof aiReports.$inferSelect;
export const terminalReportStates = ["ready", "partial", "failed", "canceled"];

export async function authorizeReport(database: typeof db, report: ReportRow, actor: AiActor, action: "read" | "run" | "apply" = "read") {
  await assertAiActor(database, actor, action, true);
  await getPipeline(database, actor.workspaceId, String(report.config.pipelineId), actor.membershipId);
  await assertIntegrationUse(database, actor.workspaceId, String(report.config.connectionId), action === "read" ? "ai.read" : "ai.analyze", { historical: action === "read" });
  await assertIntegrationUse(database, actor.workspaceId, String(report.config.sourceConnectionId), "communications.read", { historical: action === "read" });
  const access = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const linked = await database.select({ lead: leads, pipeline: pipelines }).from(aiReportItems)
    .innerJoin(leads, and(eq(leads.id, aiReportItems.leadId), eq(leads.workspaceId, actor.workspaceId)))
    .innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, actor.workspaceId)))
    .where(eq(aiReportItems.reportId, report.id));
  const services = report.metrics as unknown as AiReportMetrics | null;
  const serviceLeadIds = services?.services.map((service) => service.leadId).filter((id): id is string => Boolean(id)) ?? [];
  if (serviceLeadIds.length) linked.push(...await database.select({ lead: leads, pipeline: pipelines }).from(leads)
    .innerJoin(pipelines, and(eq(pipelines.id, leads.pipelineId), eq(pipelines.workspaceId, actor.workspaceId)))
    .where(and(eq(leads.workspaceId, actor.workspaceId), inArray(leads.id, serviceLeadIds))));
  if (linked.some((row) => !canActOnResource(access, "leads", "read", row.pipeline, row.lead.ownerMembershipId))) throw forbidden("ai_report_scope_denied");
  for (const connectionId of (report.config.jobberConnectionIds ?? []) as string[]) await assertIntegrationUse(database, actor.workspaceId, connectionId, "jobber.read", { historical: true });
}

export async function findReport(database: typeof db, id: string, actor: AiActor, action: "read" | "run" | "apply" = "read") {
  const [report] = await database.select().from(aiReports).where(and(eq(aiReports.id, id), eq(aiReports.workspaceId, actor.workspaceId)));
  if (!report) throw notFound("ai_report_not_found");
  await authorizeReport(database, report, actor, action);
  return report;
}

export async function enqueueDailyReport(database: typeof db, input: { ruleId: string; from: string; to: string; requestId: string; scheduledDay?: string }, actor: AiActor) {
  await assertAiActor(database, actor, "run", true);
  const rule = await findAiRule(database, actor.workspaceId, input.ruleId);
  await getPipeline(database, actor.workspaceId, rule.pipelineId, actor.membershipId);
  const settings = aiConfigSchema.parse(rule.config);
  const { connection } = await aiRuleConnections(database, rule, "analyze");
  const timezone = settings.reporting.timezone;
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(); } catch { throw badRequest("invalid_timezone"); }
  let window: ReturnType<typeof resolveScanWindow>;
  try { window = resolveScanWindow({ mode: "custom", from: input.from, to: input.to }, timezone); }
  catch { throw badRequest("ai_scan_window_invalid"); }
  const [workspace] = await database.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, actor.workspaceId));
  return database.transaction(async (tx) => {
    // Serialize retries of the same browser request and the daily scheduler.
    await tx.select({ id: connectorConfigs.id }).from(connectorConfigs).where(eq(connectorConfigs.id, rule.connectionId)).for("update");
    const [existing] = await tx.select().from(aiReports).where(and(eq(aiReports.workspaceId, actor.workspaceId), eq(aiReports.requestKey, input.requestId)));
    if (existing) {
      if (existing.ruleId !== rule.id || existing.windowStart.getTime() !== window.start.getTime() || existing.windowEnd.getTime() !== window.end.getTime()) throw conflict("ai_report_request_changed");
      return { reportId: existing.id, coalesced: true };
    }
    const [job] = await tx.insert(integrationJobs).values({ workspaceId: actor.workspaceId, connectorConfigId: connection.id, kind: "ai.report", requestKey: `report:${input.requestId}`, trigger: input.scheduledDay ? "scheduled" : "manual", requestedByMembershipId: actor.membershipId, connectionVersion: connection.version, maxFailures: 3 }).returning();
    const [report] = await tx.insert(aiReports).values({
      workspaceId: actor.workspaceId, ruleId: rule.id, jobId: job!.id, requestedByMembershipId: actor.membershipId,
      requestKey: input.requestId, scheduledDay: input.scheduledDay ?? null,
      name: `${workspace?.name ?? "CRM"} · ${input.from}${input.to !== input.from ? ` → ${input.to}` : ""}`,
      timezone, locale: settings.locale, windowStart: window.start, windowEnd: window.end,
      config: { ruleName: rule.name, workspaceName: workspace?.name, connectionId: rule.connectionId, sourceConnectionId: rule.sourceConnectionId, pipelineId: rule.pipelineId, ruleVersion: rule.version, settings },
      coverage: emptyReportCoverage() as unknown as Record<string, unknown>,
    }).returning();
    await tx.insert(integrationEvents).values({ workspaceId: actor.workspaceId, connectorConfigId: connection.id, jobId: job!.id, provider: connection.connectorKey, type: "integration.analysis.requested", source: input.scheduledDay ? "scheduler" : "crm", resourceType: "ai_report", resourceId: report!.id, correlationId: job!.correlationId, dedupeKey: `report:${report!.id}`, payload: { from: input.from, to: input.to, ruleId: rule.id } });
    await createAuditLog(tx as unknown as typeof db, { action: "ai.report.queued", workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: report!.id, metadata: { from: input.from, to: input.to, channelIds: settings.channelIds } });
    return { reportId: report!.id, coalesced: false };
  });
}

async function reportDto(database: typeof db, report: ReportRow, detail: boolean): Promise<AiDailyReport> {
  const [usage] = await database.select({ requests: sql<number>`count(*)`, totalTokens: sql<number>`coalesce(sum(${aiReportUsage.totalTokens}),0)`, heldTokens: sql<number>`coalesce(sum(case when ${aiReportUsage.state} in ('reserved','unknown') then ${aiReportUsage.reservedTokens} else 0 end),0)`, unknownRequests: sql<number>`count(*) filter(where ${aiReportUsage.state}='unknown')` }).from(aiReportUsage).where(eq(aiReportUsage.reportId, report.id));
  const result: AiDailyReport = {
    id: report.id, ruleId: report.ruleId, ruleName: String(report.config.ruleName), name: report.name,
    model: String((report.config.settings as Record<string, unknown>).model), locale: report.locale, timezone: report.timezone,
    from: calendarDateInTimezone(report.windowStart, report.timezone), to: calendarDateInTimezone(new Date(report.windowEnd.getTime() - 1), report.timezone),
    state: report.state as AiDailyReport["state"], totalItems: report.totalItems, processedItems: report.processedItems, failedItems: report.failedItems,
    metrics: report.metrics as unknown as AiReportMetrics | null, coverage: { ...emptyReportCoverage(), ...report.coverage } as AiReportCoverage,
    narrative: report.narrative as unknown as AiReportNarrative | null, errorCode: report.errorCode,
    executive: report.executive as unknown as AiReportExecutive | null,
    createdAt: report.createdAt.toISOString(), completedAt: report.completedAt?.toISOString() ?? null, archivedAt: report.archivedAt?.toISOString() ?? null,
    usage: { requests: Number(usage?.requests ?? 0), totalTokens: Number(usage?.totalTokens ?? 0), heldTokens: Number(usage?.heldTokens ?? 0), unknownRequests: Number(usage?.unknownRequests ?? 0) },
  };
  if (detail) {
    const items = await database.select().from(aiReportItems).where(eq(aiReportItems.reportId, report.id)).orderBy(asc(aiReportItems.name));
    result.items = items.map((item) => {
      const outputs = item.outputs as unknown as AiReportFact[];
      const evidenceIds = new Set(outputs.flatMap((output) => output.evidence.map((evidence) => evidence.sourceId)));
      const evidenceSources = [
        ...(item.sources as unknown as AiSource[]),
        ...((item.context.callEvidence as AiSource[] | undefined) ?? []),
      ].filter((source, index, all) => all.findIndex((candidate) => candidate.id === source.id) === index);
      return { id: item.id, conversationId: item.conversationId, callIds: item.callIds, leadId: item.leadId, contactId: item.contactId, name: item.name, personKey: item.personKey, state: item.state, nextChunk: item.nextChunk, chunkCount: item.chunkCount, warnings: item.warnings, outputs, errorCode: item.errorCode,
        evidenceSources: evidenceSources.filter((source) => evidenceIds.has(source.id)),
        callSources: (item.context.callEvidence as AiSource[] | undefined) ?? [],
      };
    });
    const actions = await database.select().from(aiReportActions).where(eq(aiReportActions.reportId, report.id)).orderBy(desc(aiReportActions.priority), asc(aiReportActions.title));
    result.actions = actions.map((action): AiReportAction => {
      const item = items.find((entry) => entry.id === action.itemId)!;
      return { id: action.id, reportId: report.id, itemId: action.itemId, conversationId: item.conversationId, leadId: item.leadId, contactId: item.contactId, contactName: item.name,
        kind: action.kind as AiReportAction["kind"], title: action.title, description: action.description, priority: action.priority,
        dueAt: action.dueAt?.toISOString() ?? null, ownerMembershipId: action.ownerMembershipId, state: action.state,
        pipelineName: typeof action.payload.pipelineName === "string" ? action.payload.pipelineName : null, payload: action.payload, evidence: action.evidence,
        resourceId: action.resourceId, resourceType: action.resourceType, errorCode: action.errorCode, version: action.version,
      };
    });
  }
  return result;
}

export async function getDailyReport(database: typeof db, id: string, actor: AiActor) {
  return reportDto(database, await findReport(database, id, actor), true);
}

export async function refreshDailyReportExecutive(database: typeof db, id: string, actor: AiActor) {
  const report = await findReport(database, id, actor, "run");
  if (!["ready", "partial"].includes(report.state)) throw conflict("ai_report_not_ready");
  const { summary } = await acquisitionBusinessSummary(database, { ...actor, scope: "workspace" }, { timezone: report.timezone, period: { from: report.windowStart.toISOString(), to: report.windowEnd.toISOString(), endExclusive: true } });
  return database.transaction(async (tx) => {
    const [current] = await tx.select().from(aiReports).where(and(eq(aiReports.id, id), eq(aiReports.workspaceId, actor.workspaceId))).for("update");
    if (!current || !["ready", "partial"].includes(current.state)) throw conflict("ai_report_not_ready");
    const metrics = { ...(current.metrics as unknown as AiReportMetrics), business: summary };
    await tx.update(aiReports).set({ metrics: metrics as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(aiReports.id, id));
    const executive = await saveExecutiveSnapshot(tx as unknown as typeof db, { reportId: id, workspaceId: actor.workspaceId, locale: current.locale, metrics, coverage: current.coverage as unknown as AiReportCoverage, narrative: null });
    await createAuditLog(tx as unknown as typeof db, { action: "ai.report.executive.refreshed", ...actor, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: id, metadata: { revision: executive.revision, policyVersion: summary.policyVersion } });
    return { saved: true, revision: executive.revision };
  });
}

export async function listDailyReports(database: typeof db, actor: AiActor, archived = false) {
  await assertAiActor(database, actor, "read", true);
  const reports = await database.select().from(aiReports).where(and(eq(aiReports.workspaceId, actor.workspaceId), archived ? undefined : isNull(aiReports.archivedAt))).orderBy(desc(aiReports.createdAt)).limit(40);
  const visible: AiDailyReport[] = [];
  for (const report of reports) {
    try { await authorizeReport(database, report, actor); visible.push(await reportDto(database, report, false)); }
    catch (error) { if (!(error && typeof error === "object" && "status" in error && [403, 404].includes(Number(error.status)))) throw error; }
  }
  return { reports: visible };
}

export async function changeDailyReport(database: typeof db, id: string, operation: "cancel" | "archive" | "retry", actor: AiActor, model?: string) {
  const initial = await findReport(database, id, actor, "run");
  return database.transaction(async (tx) => {
    const [connection] = await tx.select().from(connectorConfigs).where(eq(connectorConfigs.id, String(initial.config.connectionId))).for("update");
    const [job] = await tx.select().from(integrationJobs).where(eq(integrationJobs.id, initial.jobId)).for("update");
    const [report] = await tx.select().from(aiReports).where(eq(aiReports.id, id)).for("update");
    if (!connection || !job || !report) throw notFound("ai_report_not_found");
    const now = new Date();
    if (operation === "archive") {
      if (!terminalReportStates.includes(report.state)) throw conflict("ai_scan_still_running");
      await tx.update(aiReports).set({ archivedAt: now, updatedAt: now }).where(eq(aiReports.id, id));
    } else if (operation === "cancel") {
      if (terminalReportStates.includes(report.state) && report.state !== "canceled") throw conflict("ai_reconciliation_not_cancelable");
      await tx.update(aiReports).set({ state: "canceled", completedAt: now, updatedAt: now }).where(eq(aiReports.id, id));
      await tx.update(integrationJobs).set({ state: "dead", lastErrorCode: "ai_report_canceled", leaseToken: null, leaseUntil: null, completedAt: now, updatedAt: now, version: job.version + 1 }).where(eq(integrationJobs.id, job.id));
      if (job.leaseToken && connection.runtimeLeaseToken === job.leaseToken) await tx.update(connectorConfigs).set({ runtimeLeaseToken: null, runtimeLeaseUntil: null }).where(eq(connectorConfigs.id, connection.id));
    } else {
      if (
        !["failed", "partial", "canceled"].includes(report.state) &&
        report.errorCode !== "ai_daily_limit_reached" &&
        !(model && ["queued", "collecting", "analyzing", "summarizing"].includes(report.state))
      )
        throw conflict("ai_report_not_retryable");
      const settings = aiConfigSchema.parse(report.config.settings);
      if (model && !modelAllowedForProvider(connection.connectorKey, model)) throw badRequest("ai_model_provider_mismatch");
      const nextSettings = model ? { ...settings, model } : settings;
      const retryable = await tx.select().from(aiReportItems).where(and(eq(aiReportItems.reportId, id), inArray(aiReportItems.state, ["pending", "analyzing", "failed"])));
      for (const item of retryable) await tx.update(aiReportItems).set({ state: "pending", nextChunk: 0, outputs: [], errorCode: null, context: { ...item.context, retry: Number(item.context.retry ?? 0) + 1 }, updatedAt: now }).where(eq(aiReportItems.id, item.id));
      const [completed] = await tx.select({ value: sql<number>`count(*)` }).from(aiReportItems).where(and(eq(aiReportItems.reportId, id), eq(aiReportItems.state, "completed")));
      await tx.update(aiReports).set({ state: report.metrics ? "analyzing" : "collecting", processedItems: Number(completed?.value ?? 0), failedItems: 0, errorCode: null, narrative: null, synthesis: {}, config: { ...report.config, settings: nextSettings }, completedAt: null, archivedAt: null, version: report.version + 1, updatedAt: now }).where(eq(aiReports.id, id));
      await tx.update(integrationJobs).set({ state: "pending", failures: 0, lastErrorCode: null, leaseToken: null, leaseUntil: null, runAfter: now, completedAt: null, updatedAt: now, version: job.version + 1 }).where(eq(integrationJobs.id, job.id));
    }
    await createAuditLog(tx as unknown as typeof db, { action: `ai.report.${operation}`, workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceType: "ai_report", resourceId: id, metadata: { model: model ?? null } });
    return { saved: true };
  });
}

export async function scheduleDailyReports(database: typeof db, limit = 3) {
  const rules = await database.select().from(aiRules).where(eq(aiRules.enabled, true));
  let queued = 0;
  for (const rule of rules) {
    if (queued >= limit) break;
    const config = aiConfigSchema.parse(rule.config);
    if (!config.reporting.enabled) continue;
    try {
      const now = new Date();
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: config.reporting.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
      if (time < config.reporting.runAt) continue;
      const day = calendarDateInTimezone(now, config.reporting.timezone);
      const [existing] = await database.select({ id: aiReports.id }).from(aiReports).where(and(eq(aiReports.ruleId, rule.id), eq(aiReports.scheduledDay, day)));
      if (existing) continue;
      const principal = await resolveMembershipPermissions(database, rule.runAsMembershipId);
      if (!principal?.isAdmin) continue;
      const previous = addCalendarDays(day, -1);
      await enqueueDailyReport(database, { ruleId: rule.id, from: previous, to: previous, requestId: `daily:${rule.id}:${day}`, scheduledDay: day }, { workspaceId: rule.workspaceId, membershipId: principal.membership.id, userId: principal.membership.userId });
      queued++;
    } catch { /* Connection/grants/timezone changes are reported by the manual test and next eligible poll. */ }
  }
  return { queued };
}
