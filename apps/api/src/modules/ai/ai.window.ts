import { safeTimezone } from "../../shared/timezones.js";

export type ScanWindowMode = "yesterday_today" | "last_days" | "custom";

export interface ScanWindowConfig {
  mode: ScanWindowMode;
  days: number;
  from: string | null;
  to: string | null;
}

export interface ResolvedScanWindow {
  end: Date;
  from: string;
  start: Date;
  timezone: string;
  to: string;
}

export const defaultScanWindow: ScanWindowConfig = {
  mode: "yesterday_today",
  days: 2,
  from: null,
  to: null,
};

export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day
  );
}

export function calendarDateInTimezone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: safeTimezone(timezone),
    year: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

export function addCalendarDays(value: string, days: number) {
  if (!isValidCalendarDate(value)) throw new Error("ai_scan_window_invalid");
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day! + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function calendarDayCount(from: string, to: string) {
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) return 0;
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return end < start ? 0 : Math.floor((end - start) / 86_400_000) + 1;
}

export function startOfCalendarDay(value: string, timezone: string) {
  if (!isValidCalendarDate(value)) throw new Error("ai_scan_window_invalid");
  const [year, month, day] = value.split("-").map(Number);
  return zonedMidnight(year!, month!, day!, safeTimezone(timezone));
}

export function endOfCalendarDayExclusive(value: string, timezone: string) {
  return startOfCalendarDay(addCalendarDays(value, 1), timezone);
}

export function resolveScanWindow(
  source: Partial<ScanWindowConfig> | null | undefined,
  timezone: string,
  reference = new Date(),
): ResolvedScanWindow {
  const zone = safeTimezone(timezone);
  const window: ScanWindowConfig = {
    mode: source?.mode ?? defaultScanWindow.mode,
    days: source?.days ?? defaultScanWindow.days,
    from: source?.from ?? null,
    to: source?.to ?? null,
  };
  const today = calendarDateInTimezone(reference, zone);
  let from: string;
  let to: string;
  if (window.mode === "yesterday_today") {
    from = addCalendarDays(today, -1);
    to = today;
  } else if (window.mode === "last_days") {
    if (!Number.isInteger(window.days) || window.days < 1 || window.days > 30)
      throw new Error("ai_scan_window_invalid");
    from = addCalendarDays(today, -(window.days - 1));
    to = today;
  } else {
    if (!isValidCalendarDate(window.from) || !isValidCalendarDate(window.to))
      throw new Error("ai_scan_window_invalid");
    from = window.from;
    to = window.to;
  }
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to) || from > to)
    throw new Error("ai_scan_window_invalid");
  const count = calendarDayCount(from, to);
  if (count < 1 || count > 30) throw new Error("ai_scan_window_invalid");
  return {
    end: endOfCalendarDayExclusive(to, zone),
    from,
    start: startOfCalendarDay(from, zone),
    timezone: zone,
    to,
  };
}

/**
 * Returns the UTC instant for 00:00 of the calendar day before `reference`
 * in the supplied IANA timezone. Kept for legacy reconciliation runs.
 */
export function startOfYesterday(timezone: string, reference = new Date()) {
  const zone = safeTimezone(timezone);
  const today = calendarDateInTimezone(reference, zone);
  return startOfCalendarDay(addCalendarDays(today, -1), zone);
}

function zonedMidnight(year: number, month: number, day: number, timezone: string) {
  const localAsUtc = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  let instant = localAsUtc - timezoneOffsetMs(new Date(localAsUtc), timezone);
  const adjusted = localAsUtc - timezoneOffsetMs(new Date(instant), timezone);
  if (adjusted !== instant) instant = adjusted;
  return new Date(instant);
}

function timezoneOffsetMs(date: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone: timezone,
    year: "numeric",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const zonedAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return zonedAsUtc - date.getTime();
}
