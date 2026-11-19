import { businessPeriodContains, type AcquisitionCycle } from "../acquisition/acquisition-cycle.model.js";
import { cycleStatus, normalizeAcquisitionSource, visibleAcquisitionCycles, visibleSourceArrivals, type AcquisitionModel } from "../acquisition/acquisition-cycle.service.js";

export const cycleMetrics = new Set([
  "total_leads", "won_leads", "lost_leads", "leads_created_over_time", "leads_by_source", "leads_by_owner", "won_leads_by_owner",
  "won_revenue", "average_ticket", "won_value_by_owner", "won_revenue_by_period", "won_lost_by_period", "source_win_rates", "lost_reasons",
  "conversion_rate", "win_rate", "cohort_conversion_rate", "average_sales_cycle_days", "avg_leads_per_day", "reactivated_leads", "returning_customers", "recurring_customers",
  "service_funnel", "jobber_leads_won", "jobber_closed_value", "jobber_average_ticket", "jobber_won_over_time", "jobber_conversion_rate",
  "acquisition_leads_arrived", "acquisition_leads_closed", "acquisition_match_rate", "acquisition_closed_rate", "acquisition_by_source",
]);
function dateLabel(at: Date, grain: string, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = new Date(`${fields.year}-${fields.month}-${fields.day}T12:00:00Z`);
  if (grain === "month") date.setUTCDate(1);
  if (grain === "week") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}
function groups(rows: AcquisitionCycle[], label: (cycle: AcquisitionCycle) => string, grain?: string, amount = false) {
  const values = new Map<string, Record<string, unknown> & { value: number; count: number }>();
  for (const cycle of rows) {
    const display = label(cycle), currency = cycle.valueCurrency ?? "USD";
    const key = `${display}:${amount ? currency : ""}:${grain === "status" ? cycleStatus(cycle) : ""}`;
    const entry = values.get(key) ?? { label: display, ...(amount ? { currency } : {}), ...(grain === "status" ? { status: cycleStatus(cycle) } : {}), value: 0, count: 0 };
    entry.value += amount ? Number(cycle.valueAmount ?? 0) || 0 : 1; entry.count++;
    values.set(key, entry);
  }
  return [...values.values()];
}

export function acquisitionCycleMetric(model: AcquisitionModel, metric: string, filters: Record<string, unknown>, grain: string, limit: number): Array<Record<string, unknown>> {
  const range = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
  const cycles = visibleAcquisitionCycles(model, { ...filters, status: undefined });
  const acquired = cycles.filter((cycle) => businessPeriodContains(cycle.acquiredAt, range));
  const won = cycles.filter((cycle) => businessPeriodContains(cycle.firstServiceAt, range));
  const convertedInRange = (cycle: AcquisitionCycle) => Boolean(cycle.firstServiceAt && businessPeriodContains(cycle.firstServiceAt, range));
  const lost = cycles.filter((cycle) => !cycle.firstServiceAt && businessPeriodContains(cycle.lostAt, range));
  const closed = [...won, ...lost];
  const owner = (cycle: AcquisitionCycle) => model.owners.find((row) => row.id === cycle.ownerMembershipId)?.name ?? "Unassigned";
  const atLabel = (at: Date | null) => dateLabel(at!, grain, model.timezone);
  const trim = (rows: Array<Record<string, unknown>>) => rows.slice(0, limit);
  const sourceArrivals = visibleSourceArrivals(model, filters);
  if (metric === "acquisition_leads_arrived") return [{ value: sourceArrivals.length }];
  if (metric === "acquisition_by_source") return trim([...new Set(sourceArrivals.map((arrival) => normalizeAcquisitionSource(arrival.source)))].map((source) => ({ label: source, value: sourceArrivals.filter((arrival) => normalizeAcquisitionSource(arrival.source) === source).length })).sort((a, b) => b.value - a.value));
  if (metric === "acquisition_match_rate") {
    const matched = new Set(model.demands.filter((demand) => demand.contactId || demand.leadId).map((demand) => demand.id));
    return [{ value: sourceArrivals.length ? sourceArrivals.filter((arrival) => matched.has(`arrival:${arrival.id}`)).length / sourceArrivals.length : 0 }];
  }
  if (metric === "acquisition_leads_closed") return [{ value: won.filter((cycle) => cycle.demandIds.some((id) => id.startsWith("arrival:"))).length }];
  if (metric === "acquisition_closed_rate") {
    const arrivalCycles = new Set(model.decisions.filter((decision) => sourceArrivals.some((arrival) => decision.demand.id === `arrival:${arrival.id}`)).map((decision) => decision.cycleId));
    const cohort = acquired.filter((cycle) => arrivalCycles.has(cycle.id));
    return [{ value: cohort.length ? cohort.filter(convertedInRange).length / cohort.length : 0 }];
  }
  if (metric === "total_leads") return [{ value: acquired.filter((cycle) => !filters.status || cycleStatus(cycle) === filters.status).length }];
  if (metric === "reactivated_leads") return [{ value: acquired.filter((cycle) => cycle.kind === "reactivated").length }];
  if (metric === "won_leads") return [{ value: won.length }];
  if (metric === "lost_leads") return [{ value: lost.length }];
  if (metric === "conversion_rate" || metric === "win_rate") return [{ value: closed.length ? won.length / closed.length : 0 }];
  if (metric === "cohort_conversion_rate") return [{ value: acquired.length ? acquired.filter(convertedInRange).length / acquired.length : 0 }];
  if (metric === "average_sales_cycle_days") {
    const measured = won.filter((cycle) => cycle.acquiredAt && cycle.firstServiceAt! >= cycle.acquiredAt);
    return [{ value: measured.length ? measured.reduce((sum, cycle) => sum + (cycle.firstServiceAt!.getTime() - cycle.acquiredAt!.getTime()) / 86_400_000, 0) / measured.length : 0 }];
  }
  if (metric === "avg_leads_per_day") {
    const end = range?.to ? new Date(Date.parse(range.to) - (range.endExclusive ? 1 : 0)) : model.asOf;
    const start = range?.from ? new Date(range.from) : acquired[0]?.acquiredAt ?? end;
    const days = Math.max(1, Math.round((Date.parse(dateLabel(end, "day", model.timezone)) - Date.parse(dateLabel(start, "day", model.timezone))) / 86_400_000) + 1);
    return [{ value: acquired.length / days }];
  }
  if (metric === "leads_created_over_time") return trim(groups(acquired, (cycle) => atLabel(cycle.acquiredAt)).sort((a, b) => String(a.label).localeCompare(String(b.label))));
  if (metric === "leads_by_source") return trim(groups(acquired, (cycle) => cycle.source).sort((a, b) => b.value - a.value));
  if (metric === "leads_by_owner") return trim(groups(acquired, owner).sort((a, b) => b.value - a.value));
  if (metric === "won_leads_by_owner") return trim(groups(won, owner).sort((a, b) => b.value - a.value));
  if (metric === "won_lost_by_period") return trim(groups(closed, (cycle) => atLabel(cycle.firstServiceAt ?? cycle.lostAt), "status").sort((a, b) => String(a.label).localeCompare(String(b.label))));
  if (metric === "lost_reasons") return trim(groups(lost, (cycle) => cycle.lostReason || "No reason").sort((a, b) => b.value - a.value));
  if (metric === "won_revenue" || metric === "average_ticket") {
    const rows = groups(won.filter((cycle) => cycle.valueAmount !== null), (cycle) => cycle.valueCurrency ?? "USD", undefined, true);
    return rows.map((row) => ({ ...row, value: metric === "average_ticket" ? row.value / row.count : row.value }));
  }
  if (metric === "won_value_by_owner") return trim(groups(won.filter((cycle) => cycle.valueAmount !== null), owner, undefined, true));
  if (metric === "won_revenue_by_period") return trim(groups(won.filter((cycle) => cycle.valueAmount !== null), (cycle) => atLabel(cycle.firstServiceAt), undefined, true).sort((a, b) => String(a.label).localeCompare(String(b.label))));
  if (metric === "source_win_rates") return trim([...new Set(closed.map((cycle) => cycle.source))].map((source) => {
    const denominator = closed.filter((cycle) => cycle.source === source).length, numerator = won.filter((cycle) => cycle.source === source).length;
    return { label: source, won: numerator, closed: denominator, value: denominator ? numerator / denominator : 0 };
  }));
  if (metric === "returning_customers" || metric === "recurring_customers") {
    const initialServices = new Set(model.cycles.map((cycle) => cycle.serviceIds[0]).filter(Boolean));
    const selectedServices = new Set(cycles.flatMap((cycle) => cycle.serviceIds));
    return [{ value: new Set(model.completedServices.filter((service) => service.visible && selectedServices.has(service.id) && businessPeriodContains(service.occurredAt, range) && !initialServices.has(service.id)).map((service) => service.customerKey)).size }];
  }
  if (metric === "service_funnel") return [
    { label: "received", value: acquired.length },
    { label: "scheduled", value: acquired.filter((cycle) => convertedInRange(cycle) || model.serviceRows.some((service) => service.countsAsService && service.status !== "cancelled" && service.scheduledAt && businessPeriodContains(service.scheduledAt, range) && cycle.acquiredAt && service.scheduledAt >= cycle.acquiredAt && (service.contactId === cycle.contactId && Boolean(service.contactId) || cycle.leadIds.includes(service.leadId ?? "")))).length },
    { label: "first_service", value: acquired.filter(convertedInRange).length },
  ];
  const jobber = won.filter((cycle) => /^jobber$/i.test(cycle.source) || model.serviceRows.some((service) => cycle.serviceIds[0] === service.id && service.provider === "jobber"));
  if (metric === "jobber_leads_won") return [{ value: jobber.length }];
  if (metric === "jobber_won_over_time") return trim(groups(jobber, (cycle) => atLabel(cycle.firstServiceAt)).sort((a, b) => String(a.label).localeCompare(String(b.label))));
  if (metric === "jobber_closed_value" || metric === "jobber_average_ticket") return groups(jobber.filter((cycle) => cycle.valueAmount !== null), (cycle) => cycle.valueCurrency ?? "USD", undefined, true).map((row) => ({ ...row, value: metric === "jobber_average_ticket" ? row.value / row.count : row.value }));
  if (metric === "jobber_conversion_rate") { const cohort = acquired.filter((cycle) => /^jobber$/i.test(cycle.source)); return [{ value: cohort.length ? cohort.filter(convertedInRange).length / cohort.length : 0 }]; }
  return [];
}
