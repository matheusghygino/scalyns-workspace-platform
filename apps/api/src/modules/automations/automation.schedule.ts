import { and, asc, count, eq, gte, isNull, lte } from "drizzle-orm";
import { automationFlows, automationRuns, leads, type db } from "@scalyns/db";

import type { AutomationDefinition } from "./automation.definition.js";
import { automationDefinitionForFlow } from "./automation.events.js";

export function isValidTimezone(timezone: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(); return true; }
  catch { return false; }
}

export function nextDailyRunAt(time: string, timezone = "UTC", from = new Date()): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match || !isValidTimezone(timezone)) return null;
  const hour = Number(match[1]); const minute = Number(match[2]);
  const formatter = new Intl.DateTimeFormat("en-US", { hour: "2-digit", hourCycle: "h23", minute: "2-digit", timeZone: timezone });
  const start = Math.ceil(from.getTime() / 60_000) * 60_000 + 60_000;
  const limit = start + 4 * 86_400_000;
  for (let timestamp = start; timestamp <= limit; timestamp += 60_000) {
    const parts = formatter.formatToParts(new Date(timestamp));
    const currentHour = Number(parts.find((part) => part.type === "hour")?.value);
    const currentMinute = Number(parts.find((part) => part.type === "minute")?.value);
    if (currentHour === hour && currentMinute === minute) return new Date(timestamp);
  }
  return null;
}

export function nextAutomationSchedule(definition: AutomationDefinition | null, from = new Date()): Date | null {
  if (!definition || definition.trigger.type !== "schedule.daily" || !definition.trigger.time) return null;
  return nextDailyRunAt(definition.trigger.time, definition.trigger.timezone ?? "UTC", from);
}

export function automationDayKey(date: Date, timezone = "UTC") {
  try { return new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: timezone, year: "numeric" }).format(date); }
  catch { return date.toISOString().slice(0, 10); }
}

export async function automationDailyRunCount(database: typeof db, automationId: string) {
  const [row] = await database.select({ value: count() }).from(automationRuns).where(and(eq(automationRuns.automationId, automationId), gte(automationRuns.createdAt, new Date(Date.now() - 86_400_000))));
  return Number(row?.value ?? 0);
}

/** Daily schedule enumerates leads for the flow pipeline. Conditions are still evaluated by the engine. */
export async function scheduleDueAutomations(database: typeof db, limit = 20) {
  const now = new Date();
  const due = await database.select().from(automationFlows).where(and(
    eq(automationFlows.triggerType, "schedule.daily"),
    eq(automationFlows.status, "active"),
    isNull(automationFlows.archivedAt),
    lte(automationFlows.nextRunAt, now),
  )).orderBy(asc(automationFlows.nextRunAt)).limit(limit);
  let queued = 0;
  for (const flow of due) {
    const definition = automationDefinitionForFlow(flow);
    if (!definition || definition.trigger.type !== "schedule.daily" || !definition.trigger.time) {
      await database.update(automationFlows).set({ nextRunAt: new Date(now.getTime() + 86_400_000) }).where(eq(automationFlows.id, flow.id));
      continue;
    }
    const timezone = definition.trigger.timezone ?? "UTC";
    const limitRuns = definition.limits?.dailyRuns ?? 200;
    const used = await automationDailyRunCount(database, flow.id);
    const remaining = Math.max(0, limitRuns - used);
    const candidates = remaining > 0 ? await database.select({ id: leads.id }).from(leads).where(and(
      eq(leads.workspaceId, flow.workspaceId), isNull(leads.archivedAt), eq(leads.status, "open"),
      ...(definition.trigger.pipelineId ? [eq(leads.pipelineId, definition.trigger.pipelineId)] : []),
    )).orderBy(asc(leads.createdAt)).limit(Math.min(remaining, 500)) : [];
    const day = automationDayKey(now, timezone);
    for (const lead of candidates) {
      const [run] = await database.insert(automationRuns).values({
        workspaceId: flow.workspaceId, automationId: flow.id, eventType: "schedule.daily", resourceType: "lead", resourceId: lead.id,
        status: "queued", input: { leadId: lead.id, scheduleTime: definition.trigger.time, scheduledDay: day, scheduledTimezone: timezone },
        flowVersion: flow.version, definitionSnapshot: definition, runAsMembershipId: flow.runAsMembershipId ?? flow.createdByMembershipId,
        dedupeKey: `schedule:${flow.id}:${day}:${lead.id}`, depth: 0, maxAttempts: 3,
      }).onConflictDoNothing().returning({ id: automationRuns.id });
      if (run) queued += 1;
    }
    await database.update(automationFlows).set({ nextRunAt: nextDailyRunAt(definition.trigger.time, timezone, now) ?? new Date(now.getTime() + 86_400_000) }).where(eq(automationFlows.id, flow.id));
  }
  return { queued, flows: due.length };
}
/** Stage-dwell automations are evaluated continuously by the worker and deduped per stage entry. */
export async function scheduleStageDwellAutomations(database: typeof db, limit = 50) {
  const now = new Date();
  const flows = await database.select().from(automationFlows).where(and(
    eq(automationFlows.triggerType, "lead.stage_dwell"),
    eq(automationFlows.status, "active"),
    isNull(automationFlows.archivedAt),
  )).limit(limit);
  let queued = 0;
  for (const flow of flows) {
    const definition = automationDefinitionForFlow(flow);
    const trigger = definition?.trigger;
    if (!definition || trigger?.type !== "lead.stage_dwell" || !trigger.pipelineId || !trigger.stageId || trigger.days === undefined) continue;
    const limitRuns = definition.limits?.dailyRuns ?? 200;
    const used = await automationDailyRunCount(database, flow.id);
    const remaining = Math.max(0, limitRuns - used);
    if (!remaining) continue;
    const dueAt = new Date(now.getTime() - trigger.days * 86_400_000);
    const candidates = await database.select({ id: leads.id, stageEnteredAt: leads.stageEnteredAt }).from(leads).where(and(
      eq(leads.workspaceId, flow.workspaceId),
      eq(leads.pipelineId, trigger.pipelineId),
      eq(leads.stageId, trigger.stageId),
      isNull(leads.archivedAt),
      lte(leads.stageEnteredAt, dueAt),
    )).orderBy(asc(leads.stageEnteredAt)).limit(Math.min(remaining, 500));
    for (const lead of candidates) {
      const daysInStage = Math.floor((now.getTime() - lead.stageEnteredAt.getTime()) / 86_400_000);
      const [run] = await database.insert(automationRuns).values({
        workspaceId: flow.workspaceId,
        automationId: flow.id,
        eventType: "lead.stage_dwell",
        resourceType: "lead",
        resourceId: lead.id,
        status: "queued",
        input: { leadId: lead.id, pipelineId: trigger.pipelineId, stageId: trigger.stageId, stageEnteredAt: lead.stageEnteredAt.toISOString(), daysInStage },
        flowVersion: flow.version,
        definitionSnapshot: definition,
        runAsMembershipId: flow.runAsMembershipId ?? flow.createdByMembershipId,
        dedupeKey: `stage_dwell:${flow.id}:${lead.id}:${lead.stageEnteredAt.toISOString()}`,
        depth: 0,
        maxAttempts: 3,
      }).onConflictDoNothing().returning({ id: automationRuns.id });
      if (run) queued += 1;
    }
  }
  return { queued, flows: flows.length };
}
