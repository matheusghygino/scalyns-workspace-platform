import { and, eq, inArray, sql } from "drizzle-orm";
import { aiUsage, aiReportUsage, assistantUsage, connectorConfigs, type db } from "@scalyns/db";
import type { AiBudget } from "@scalyns/api-contracts";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { aiBudgetSchema, aiModel, aiPricingVersion } from "./ai.validators.js";
import type { OpenAiUsage } from "./openai.provider.js";

export function aiBudget(config: Record<string, unknown>): AiBudget {
  const parsed = aiBudgetSchema.safeParse(config.aiBudget);
  return parsed.success ? parsed.data : { dailyTokenLimit: 500_000, dailyRequestLimit: 50 };
}
export async function aiUsageDay(database: typeof db) {
  const result = await database.execute(sql`select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD') as day`) as unknown as { rows: Array<{ day: string }> };
  return result.rows[0]!.day;
}
export async function aiUsageSummary(database: typeof db, workspaceId: string, connectionId: string, day?: string) {
  day ??= await aiUsageDay(database);
  const [row] = await database.select({
    requests: sql<number>`count(*)`,
    knownTokens: sql<number>`coalesce(sum(case when ${aiUsage.state}='known' then ${aiUsage.totalTokens} else 0 end),0)`,
    heldTokens: sql<number>`coalesce(sum(case when ${aiUsage.state} in ('reserved','unknown') then ${aiUsage.reservedTokens} else 0 end),0)`,
    unknownRequests: sql<number>`count(*) filter (where ${aiUsage.state}='unknown')`,
    estimatedCostMicrousd: sql<number>`coalesce(sum(${aiUsage.estimatedCostMicrousd}),0)`,
  }).from(aiUsage).where(and(eq(aiUsage.workspaceId, workspaceId), eq(aiUsage.connectionId, connectionId), eq(aiUsage.day, day)));
  const [report] = await database.select({
    requests: sql<number>`count(*)`,
    knownTokens: sql<number>`coalesce(sum(case when ${aiReportUsage.state}='known' then ${aiReportUsage.totalTokens} else 0 end),0)`,
    heldTokens: sql<number>`coalesce(sum(case when ${aiReportUsage.state} in ('reserved','unknown') then ${aiReportUsage.reservedTokens} else 0 end),0)`,
    unknownRequests: sql<number>`count(*) filter(where ${aiReportUsage.state}='unknown')`,
  }).from(aiReportUsage).where(and(eq(aiReportUsage.workspaceId, workspaceId), eq(aiReportUsage.connectionId, connectionId), eq(aiReportUsage.day, day)));
  const [chat] = await database.select({ requests: sql<number>`count(*)`, knownTokens: sql<number>`coalesce(sum(case when ${assistantUsage.state}='known' then ${assistantUsage.totalTokens} else 0 end),0)`, heldTokens: sql<number>`coalesce(sum(case when ${assistantUsage.state} in ('reserved','unknown') then ${assistantUsage.reservedTokens} else 0 end),0)`, unknownRequests: sql<number>`count(*) filter(where ${assistantUsage.state}='unknown')` }).from(assistantUsage).where(and(eq(assistantUsage.workspaceId, workspaceId), eq(assistantUsage.connectionId, connectionId), eq(assistantUsage.day, day)));
  return { day, requests: Number(row?.requests ?? 0) + Number(report?.requests ?? 0) + Number(chat?.requests ?? 0), knownTokens: Number(row?.knownTokens ?? 0) + Number(report?.knownTokens ?? 0) + Number(chat?.knownTokens ?? 0), heldTokens: Number(row?.heldTokens ?? 0) + Number(report?.heldTokens ?? 0) + Number(chat?.heldTokens ?? 0), unknownRequests: Number(row?.unknownRequests ?? 0) + Number(report?.unknownRequests ?? 0) + Number(chat?.unknownRequests ?? 0), estimatedCostMicrousd: Number(row?.estimatedCostMicrousd ?? 0) };
}
/** Call in the lease transaction. The connection lock serializes all recipes' shared daily budget. */
export async function reserveAiUsage(database: typeof db, input: { workspaceId: string; connectionId: string; analysisId: string; attempt: number; reservedTokens: number }) {
  const [connection] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.id, input.connectionId), eq(connectorConfigs.workspaceId, input.workspaceId))).for("update");
  if (!connection) throw notFound("connector_config_not_found");
  const summary = await aiUsageSummary(database, input.workspaceId, input.connectionId); const budget = aiBudget(connection.config);
  if (summary.requests >= budget.dailyRequestLimit || summary.knownTokens + summary.heldTokens + input.reservedTokens > budget.dailyTokenLimit) throw badRequest("ai_daily_limit_reached");
  return (await database.insert(aiUsage).values({ ...input, day: summary.day, model: aiModel, pricingVersion: aiPricingVersion }).returning())[0]!;
}
export async function settleAiUsage(database: typeof db, id: string, usage: OpenAiUsage | null, providerRequestId: string | null, rejected = false) {
  const values = usage ? { ...usage, estimatedCostMicrousd: Math.ceil((usage.inputTokens - usage.cachedInputTokens) * 0.75 + usage.cachedInputTokens * 0.075 + usage.outputTokens * 4.5) } : {};
  // Accounting can finish after a pause/lease loss. It never authorizes publication or CRM effects.
  await database.update(aiUsage).set({ ...values, state: usage ? "known" : rejected ? "rejected" : "unknown", providerRequestId, completedAt: new Date() }).where(and(eq(aiUsage.id, id), inArray(aiUsage.state, ["reserved", "unknown"])));
}

export async function reserveAiReportUsage(database: typeof db, input: {
  workspaceId: string; connectionId: string; reportId: string; requestKey: string;
  model: string; attempt: number; reservedTokens: number;
}) {
  const [connection] = await database.select().from(connectorConfigs).where(and(
    eq(connectorConfigs.id, input.connectionId), eq(connectorConfigs.workspaceId, input.workspaceId),
  )).for("update");
  if (!connection) throw notFound("connector_config_not_found");
  const summary = await aiUsageSummary(database, input.workspaceId, input.connectionId);
  const budget = aiBudget(connection.config);
  if (summary.requests >= budget.dailyRequestLimit || summary.knownTokens + summary.heldTokens + input.reservedTokens > budget.dailyTokenLimit)
    throw badRequest("ai_daily_limit_reached");
  return (await database.insert(aiReportUsage).values({ ...input, day: summary.day }).returning())[0]!;
}

export async function settleAiReportUsage(database: typeof db, id: string, usage: OpenAiUsage | null, providerRequestId: string | null, rejected = false) {
  await database.update(aiReportUsage).set({
    ...(usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, totalTokens: usage.totalTokens } : {}),
    state: usage ? "known" : rejected ? "rejected" : "unknown", providerRequestId, completedAt: new Date(),
  }).where(and(eq(aiReportUsage.id, id), inArray(aiReportUsage.state, ["reserved", "unknown"])));
}
