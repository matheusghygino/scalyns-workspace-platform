/** Generic customer-lifecycle model. Providers feed service events; the engine
 * classifies them into native pipelines without any vertical-specific assumption. */

export type ServiceEventKind = "scheduled" | "completed" | "invoiced" | "paid" | "contact";

export interface ServiceEvent {
  occurredAt: Date;
  kind: ServiceEventKind;
  provider: string;
  amount?: number;
  currency?: string;
  /** Value-only events (a recurring job's total) do not inflate the service count. */
  countAsService?: boolean;
  recurring?: boolean;
}

export interface LifecycleConfig {
  inactiveDays: number;
  cadenceToleranceDays: number;
  recurringIntervalMinDays: number;
  recurringIntervalMaxDays: number;
}

export const defaultLifecycleConfig: LifecycleConfig = {
  inactiveDays: 90,
  cadenceToleranceDays: 7,
  recurringIntervalMinDays: 7,
  recurringIntervalMaxDays: 70,
};

export interface LifecycleFacts {
  firstServiceAt: string | null;
  lastServiceAt: string | null;
  nextServiceAt: string | null;
  lastContactAt: string | null;
  serviceCount: number;
  completedValue: number;
  currency: string | null;
  recurring: boolean;
  hasScheduledService: boolean;
  inactive: boolean;
  isClient: boolean;
}

export type LifecycleDecision = { pipelineKey: "sales" | "follow_up" | "re_engagement"; stageKey: string; reason: string };

function iso(value: Date | null | undefined) { return value ? value.toISOString() : null; }

export function computeLifecycleFacts(events: ServiceEvent[], now: Date, config: LifecycleConfig): LifecycleFacts {
  const completed = events.filter((event) => event.kind === "completed" && event.countAsService !== false).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const scheduled = events.filter((event) => event.kind === "scheduled" && event.occurredAt.getTime() > now.getTime()).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const contacts = events.filter((event) => event.kind === "contact");
  const lastContact = contacts.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];

  const firstServiceAt = completed[0]?.occurredAt ?? null;
  const lastServiceAt = completed.at(-1)?.occurredAt ?? null;
  const nextServiceAt = scheduled[0]?.occurredAt ?? null;
  const isClient = completed.length > 0;

  const currency = events.map((event) => event.currency).find(Boolean) ?? null;
  const completedValue = events.filter((event) => event.kind === "completed" && event.amount != null && (event.currency ?? null) === currency).reduce((sum, event) => sum + (event.amount ?? 0), 0);
  const serviceDates = [...new Set(completed.map((event) => Date.UTC(event.occurredAt.getUTCFullYear(), event.occurredAt.getUTCMonth(), event.occurredAt.getUTCDate())))].slice(-7);
  const intervals = serviceDates.slice(1).map((time, index) => (time - serviceDates[index]!) / 86_400_000);
  const median = [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)];
  const recurring = isClient && (events.some((event) => event.recurring) || median !== undefined && median >= config.recurringIntervalMinDays && median <= config.recurringIntervalMaxDays);

  const reference = lastServiceAt ?? lastContact?.occurredAt ?? null;
  const hasFutureScheduled = Boolean(nextServiceAt);
  const inactive = isClient && !hasFutureScheduled && reference !== null && (now.getTime() - new Date(reference).getTime()) / 86_400_000 >= config.inactiveDays;

  return {
    firstServiceAt: iso(firstServiceAt),
    lastServiceAt: iso(lastServiceAt),
    nextServiceAt: iso(nextServiceAt),
    lastContactAt: iso(lastContact?.occurredAt),
    serviceCount: completed.length,
    completedValue,
    currency,
    recurring,
    hasScheduledService: hasFutureScheduled,
    inactive,
    isClient,
  };
}

export function classifyLifecycle(facts: LifecycleFacts): LifecycleDecision {
  if (facts.isClient) {
    if (facts.inactive) return { pipelineKey: "re_engagement", stageKey: "eligible", reason: "inactive_client" };
    if (facts.recurring) return { pipelineKey: "follow_up", stageKey: "recurring", reason: "recurring_client" };
    if (facts.hasScheduledService) return { pipelineKey: "follow_up", stageKey: "service_scheduled", reason: "scheduled_client" };
    return { pipelineKey: "follow_up", stageKey: "active", reason: "active_client" };
  }
  if (facts.hasScheduledService) return { pipelineKey: "sales", stageKey: "service_scheduled", reason: "scheduled_prospect" };
  return { pipelineKey: "sales", stageKey: "new", reason: "no_commercial_evidence" };
}
