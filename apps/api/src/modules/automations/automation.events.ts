import { and, count, eq, gte, isNull } from "drizzle-orm";
import { automationEvents, automationFlows, automationRuns, type db } from "@scalyns/db";

import { badRequest, notFound } from "../../shared/http/errors.js";
import { automationDefinitionSchema, definitionFromLegacy, triggerMatches, type AutomationDefinition } from "./automation.definition.js";

export const maxAutomationDepth = 3;

export type AutomationContext = { depth: number; runId: string };
export type AutomationOrigin = { automationContext?: AutomationContext; emitAutomationEvents?: boolean };

export interface AutomationEventInput {
  workspaceId: string;
  type: string;
  resourceType: string;
  resourceId?: string | null;
  dedupeKey: string;
  payload: Record<string, unknown>;
  depth?: number;
  causationRunId?: string | null;
  occurredAt?: Date;
}

export function automationDefinitionForFlow(flow: { actions: Array<Record<string, unknown>>; definition: Record<string, unknown>; triggerConfig: Record<string, unknown>; triggerType: string }): AutomationDefinition | null {
  const stored = automationDefinitionSchema.safeParse(flow.definition);
  if (stored.success) return stored.data;
  return definitionFromLegacy(flow);
}

/** Domain services call this inside their own transaction. Runs are queued atomically with the change. */
export async function emitAutomationEvent(database: typeof db, input: AutomationEventInput): Promise<{ eventId: string | null; queued: number }> {
  const depth = input.depth ?? 0;
  if (depth > maxAutomationDepth) return { eventId: null, queued: 0 };
  const flows = await database.select().from(automationFlows).where(and(
    eq(automationFlows.workspaceId, input.workspaceId),
    eq(automationFlows.triggerType, input.type),
    eq(automationFlows.status, "active"),
    isNull(automationFlows.archivedAt),
  )).limit(100);
  const matching: Array<{ flow: typeof automationFlows.$inferSelect; definition: AutomationDefinition }> = [];
  for (const flow of flows) {
    if (!flow.runAsMembershipId && !flow.createdByMembershipId) continue;
    const definition = automationDefinitionForFlow(flow);
    if (!definition || !triggerMatches(definition.trigger, { type: input.type, payload: input.payload })) continue;
    matching.push({ flow, definition });
  }
  if (matching.length === 0) return { eventId: null, queued: 0 };

  const [event] = await database.insert(automationEvents).values({
    workspaceId: input.workspaceId,
    type: input.type,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    dedupeKey: input.dedupeKey,
    payload: input.payload,
    depth,
    causationRunId: input.causationRunId ?? null,
    occurredAt: input.occurredAt ?? new Date(),
  }).onConflictDoNothing().returning();
  // The unique key protects replays. If it already existed, its runs were created with it.
  if (!event) return { eventId: null, queued: 0 };

  let queued = 0;
  for (const { flow, definition } of matching) {
    const [used] = await database.select({ value: count() }).from(automationRuns).where(and(eq(automationRuns.automationId, flow.id), gte(automationRuns.createdAt, new Date(Date.now() - 86_400_000))));
    if (Number(used?.value ?? 0) >= (definition.limits?.dailyRuns ?? 200)) continue;
    const [run] = await database.insert(automationRuns).values({
      workspaceId: input.workspaceId,
      automationId: flow.id,
      eventId: event.id,
      eventType: input.type,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      status: "queued",
      input: input.payload,
      flowVersion: flow.version,
      definitionSnapshot: definition,
      runAsMembershipId: flow.runAsMembershipId ?? flow.createdByMembershipId,
      dedupeKey: `${event.id}:${flow.id}`,
      causationRunId: input.causationRunId ?? null,
      depth,
      maxAttempts: 3,
    }).onConflictDoNothing().returning({ id: automationRuns.id });
    if (run) queued += 1;
  }
  return { eventId: event.id, queued };
}

/** Explicit manual execution of one active flow for one lead. */
export async function enqueueManualAutomation(database: typeof db, input: { flowId: string; leadId: string; requestId: string; workspaceId: string; membershipId: string }) {
  return database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    const [flow] = await tx.select().from(automationFlows).where(and(eq(automationFlows.id, input.flowId), eq(automationFlows.workspaceId, input.workspaceId), isNull(automationFlows.archivedAt))).for("update");
    if (!flow) throw notFound("automation_not_found");
    if (flow.status !== "active") throw badRequest("automation_not_active");
    const definition = automationDefinitionForFlow(flow);
    if (!definition) throw badRequest("automation_definition_invalid");
    const dedupeKey = `manual:${input.requestId}`;
    const [event] = await database.insert(automationEvents).values({ workspaceId: input.workspaceId, type: "manual", resourceType: "lead", resourceId: input.leadId, dedupeKey, payload: { leadId: input.leadId, requestedByMembershipId: input.membershipId }, depth: 0 }).onConflictDoNothing().returning();
    if (!event) throw badRequest("automation_request_already_used");
    const [run] = await database.insert(automationRuns).values({
      workspaceId: input.workspaceId, automationId: flow.id, eventId: event.id, eventType: "manual", resourceType: "lead", resourceId: input.leadId,
      status: "queued", input: { leadId: input.leadId, manual: true }, flowVersion: flow.version, definitionSnapshot: definition,
      runAsMembershipId: flow.runAsMembershipId ?? flow.createdByMembershipId, dedupeKey: `${event.id}:${flow.id}`, depth: 0, maxAttempts: 3,
    }).returning({ id: automationRuns.id });
    return { runId: run!.id, eventId: event.id };
  });
}

