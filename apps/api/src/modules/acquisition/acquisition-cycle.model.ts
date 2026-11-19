import { createHash } from "node:crypto";

export const acquisitionPolicyVersion = "customer-cycle-v1";
export const acquisitionInactivityDays = 90;

export interface AcquisitionDemand {
  id: string;
  customerKey: string;
  occurredAt: Date | null;
  dateSource: string;
  source: string;
  leadId: string | null;
  contactId: string | null;
  name: string;
  allowReactivation: boolean;
  visible: boolean;
  ambiguousIdentity?: boolean;
  pipelineId?: string | null;
  stageId?: string | null;
  ownerMembershipId?: string | null;
  valueAmount?: string | null;
  valueCurrency?: string | null;
  lostAt?: Date | null;
  lostReason?: string | null;
  tags?: string[];
}

export interface AcquisitionService {
  id: string;
  customerKey: string;
  occurredAt: Date | null;
  leadId: string | null;
  contactId: string | null;
  visible: boolean;
}

export interface AcquisitionCycle {
  id: string;
  customerKey: string;
  contactId: string | null;
  name: string;
  kind: "initial" | "reactivated" | "historical";
  acquiredAt: Date | null;
  dateSource: string;
  source: string;
  firstServiceAt: Date | null;
  lastServiceAt: Date | null;
  previousServiceAt: Date | null;
  lostAt: Date | null;
  lostReason: string | null;
  leadIds: string[];
  demandIds: string[];
  serviceIds: string[];
  visible: boolean;
  pipelineId: string | null;
  stageId: string | null;
  ownerMembershipId: string | null;
  valueAmount: string | null;
  valueCurrency: string | null;
  tags: string[];
}

export interface AcquisitionDecision {
  demand: AcquisitionDemand;
  cycleId: string | null;
  reason: "initial" | "reactivated" | "same_cycle" | "recurring" | "historical_card" | "unknown_date" | "ambiguous_identity" | "future_event";
  previousServiceAt: Date | null;
}

function calendarDay(value: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)) / 86_400_000;
}

/** Classification runs on the entire history BEFORE applying a reporting period. */
export function computeAcquisitionCycles(demands: AcquisitionDemand[], services: AcquisitionService[], options: { timezone: string; asOf?: Date }) {
  const asOf = options.asOf ?? new Date();
  const cycles: AcquisitionCycle[] = [], decisions: AcquisitionDecision[] = [];
  const current = new Map<string, AcquisitionCycle>();
  const lastService = new Map<string, Date>();
  const unknownServiceHistory = new Set(services.filter((service) => !service.occurredAt).map((service) => service.customerKey));
  const cycleId = (key: string, eventId: string) => createHash("sha256").update(`${acquisitionPolicyVersion}:${key}:${eventId}`).digest("hex").slice(0, 32);
  const timeline = [
    ...demands.filter((demand) => demand.occurredAt && !demand.ambiguousIdentity).map((demand) => ({ at: demand.occurredAt!, demand, service: null as AcquisitionService | null })),
    ...services.filter((service) => service.occurredAt && service.occurredAt <= asOf).map((service) => ({ at: service.occurredAt!, demand: null as AcquisitionDemand | null, service })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || Number(Boolean(b.demand)) - Number(Boolean(a.demand)) || (a.demand?.id ?? a.service!.id).localeCompare(b.demand?.id ?? b.service!.id));
  const makeCycle = (key: string, eventId: string, demand: AcquisitionDemand | null, previous: Date | null): AcquisitionCycle => {
    const visible = demand?.visible ? demand : null;
    const cycle: AcquisitionCycle = {
      id: cycleId(key, eventId), customerKey: key, contactId: visible?.contactId ?? null, name: visible?.name ?? "Customer",
      kind: demand ? previous ? "reactivated" : "initial" : "historical", acquiredAt: demand?.occurredAt ?? null,
      dateSource: demand ? visible?.dateSource ?? "restricted_history" : "completed_service", source: visible?.source ?? "No source",
      firstServiceAt: null, lastServiceAt: null, previousServiceAt: previous, lostAt: visible?.lostAt && visible.occurredAt && visible.lostAt >= visible.occurredAt && visible.lostAt <= asOf ? visible.lostAt : null,
      lostReason: visible?.lostReason ?? null, leadIds: [], demandIds: [], serviceIds: [], visible: Boolean(visible),
      pipelineId: visible?.pipelineId ?? null, stageId: visible?.stageId ?? null, ownerMembershipId: visible?.ownerMembershipId ?? null,
      valueAmount: previous ? null : visible?.valueAmount ?? null, valueCurrency: previous ? null : visible?.valueCurrency ?? null, tags: visible?.tags ?? [],
    };
    cycles.push(cycle); current.set(key, cycle); return cycle;
  };
  for (const event of timeline) {
    if (event.demand) {
      const demand = event.demand, previous = lastService.get(demand.customerKey) ?? null;
      if (event.at > asOf) { decisions.push({ demand, cycleId: null, reason: "future_event", previousServiceAt: previous }); continue; }
      let cycle = current.get(demand.customerKey);
      let reason: AcquisitionDecision["reason"] = "same_cycle";
      if (!cycle && !unknownServiceHistory.has(demand.customerKey)) {
        cycle = makeCycle(demand.customerKey, demand.id, demand, null); reason = "initial";
      } else if (previous) {
        const elapsedDays = calendarDay(event.at, options.timezone) - calendarDay(previous, options.timezone);
        // A pending reacquisition stays ONE lead, even if several calls/requests arrive before the cleaning.
        const pending = cycle && !cycle.firstServiceAt && cycle.acquiredAt && cycle.acquiredAt >= previous;
        if (elapsedDays > acquisitionInactivityDays && demand.allowReactivation && !pending) {
          cycle = makeCycle(demand.customerKey, demand.id, demand, previous); reason = "reactivated";
        } else reason = demand.allowReactivation ? pending ? "same_cycle" : "recurring" : "historical_card";
      } else if (!cycle) reason = "historical_card";
      if (cycle) {
        cycle.demandIds.push(demand.id);
        if (demand.leadId && !cycle.leadIds.includes(demand.leadId)) cycle.leadIds.push(demand.leadId);
        // Restricted history still prevents duplicate acquisition, without copying private card details.
        if (demand.visible) {
          if (!cycle.visible || cycle.name === "Customer") cycle.name = demand.name;
          cycle.visible = true;
          cycle.contactId ??= demand.contactId;
          cycle.pipelineId ??= demand.pipelineId ?? null; cycle.stageId ??= demand.stageId ?? null;
          cycle.ownerMembershipId ??= demand.ownerMembershipId ?? null;
          if (cycle.kind !== "reactivated") { cycle.valueAmount ??= demand.valueAmount ?? null; cycle.valueCurrency ??= demand.valueCurrency ?? null; }
          cycle.tags = [...new Set([...cycle.tags, ...(demand.tags ?? [])])];
          if (demand.lostAt && demand.lostAt <= asOf && (!cycle.acquiredAt || demand.lostAt >= cycle.acquiredAt) && (!cycle.lostAt || demand.lostAt > cycle.lostAt)) { cycle.lostAt = demand.lostAt; cycle.lostReason = demand.lostReason ?? null; }
          // Source arrivals can enrich attribution, but do not manufacture a second acquisition.
          if (cycle.source === "No source" || /^google_(local_services|ads)$/.test(demand.source) && /^(Quo AI|Quo|Historical service|Lifecycle)$/i.test(cycle.source)) cycle.source = demand.source;
        }
      }
      decisions.push({ demand, cycleId: cycle?.id ?? null, reason, previousServiceAt: previous });
    } else {
      const service = event.service!;
      const cycle = current.get(service.customerKey) ?? makeCycle(service.customerKey, service.id, null, null);
      cycle.firstServiceAt ??= event.at; cycle.lastServiceAt = event.at;
      if (service.visible) cycle.contactId ??= service.contactId;
      cycle.visible ||= service.visible;
      if (service.leadId && !cycle.leadIds.includes(service.leadId)) cycle.leadIds.push(service.leadId);
      cycle.serviceIds.push(service.id);
      lastService.set(service.customerKey, event.at);
    }
  }
  for (const demand of demands.filter((demand) => !demand.occurredAt || demand.ambiguousIdentity)) decisions.push({ demand, cycleId: null, reason: demand.ambiguousIdentity ? "ambiguous_identity" : "unknown_date", previousServiceAt: lastService.get(demand.customerKey) ?? null });
  return { cycles, decisions, unknownServiceHistory: [...unknownServiceHistory] };
}

export function businessPeriodContains(value: Date | null, period?: { from?: string; to?: string; endExclusive?: boolean }) {
  if (!value) return false;
  const at = value.getTime();
  return (!period?.from || at >= Date.parse(period.from)) && (!period?.to || (period.endExclusive ? at < Date.parse(period.to) : at <= Date.parse(period.to)));
}
