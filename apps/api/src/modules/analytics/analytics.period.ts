import { badRequest } from "../../shared/http/errors.js";
import { endOfCalendarDayExclusive, isValidCalendarDate, startOfCalendarDay } from "../ai/ai.window.js";

export function normalizeAnalyticsFilters(filters: Record<string, unknown>): Record<string, unknown> & { timezone: string; period?: { from?: string; to?: string; endExclusive: boolean } } {
  const timezone = typeof filters.timezone === "string" ? filters.timezone : "America/New_York";
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(); } catch { throw badRequest("invalid_timezone"); }
  const raw = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
  if (!raw) return { ...filters, timezone };
  if ([raw.from, raw.to].some((value) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isValidCalendarDate(value))) throw badRequest("invalid_reporting_period");
  const from = raw.from && isValidCalendarDate(raw.from) ? startOfCalendarDay(raw.from, timezone).toISOString() : raw.from;
  const to = raw.to && isValidCalendarDate(raw.to) ? endOfCalendarDayExclusive(raw.to, timezone).toISOString() : raw.to;
  if (from && !Number.isFinite(Date.parse(from)) || to && !Number.isFinite(Date.parse(to)) || from && to && Date.parse(from) > Date.parse(to)) throw badRequest("invalid_reporting_period");
  return { ...filters, timezone, period: { from, to, endExclusive: raw.endExclusive || Boolean(raw.to && isValidCalendarDate(raw.to)) } };
}
