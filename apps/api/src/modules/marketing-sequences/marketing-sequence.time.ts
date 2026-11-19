export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone: timezone,
    year: "numeric",
  }).formatToParts(date);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { day: value("day"), hour: value("hour"), minute: value("minute"), month: value("month"), second: value("second"), year: value("year") };
}

export function zonedDateTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timezone: string): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = target;
  for (let index = 0; index < 3; index += 1) {
    const parts = zonedParts(new Date(guess), timezone);
    const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const difference = asIfUtc - target;
    if (difference === 0) break;
    guess -= difference;
  }
  return new Date(guess);
}

export function addCalendarDaysAt(date: Date, days: number, timezone: string, hour: number, minute: number): Date {
  const parts = zonedParts(date, timezone);
  const calendar = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days, 12));
  return zonedDateTimeToUtc(calendar.getUTCFullYear(), calendar.getUTCMonth() + 1, calendar.getUTCDate(), hour, minute, timezone);
}

export function dayKey(date: Date, timezone: string): string {
  const parts = zonedParts(date, timezone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function nextLocalDayAt(date: Date, timezone: string, hour: number, minute: number): Date {
  let candidate = addCalendarDaysAt(date, 1, timezone, hour, minute);
  if (candidate.getTime() <= date.getTime()) candidate = addCalendarDaysAt(date, 2, timezone, hour, minute);
  return candidate;
}

export function isSameLocalDay(left: Date, right: Date, timezone: string): boolean {
  return dayKey(left, timezone) === dayKey(right, timezone);
}

export function localDayNumber(date: Date, timezone: string): number {
  const parts = zonedParts(date, timezone);
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000);
}

export function localDaysBetween(start: Date, end: Date, timezone: string): number {
  return localDayNumber(end, timezone) - localDayNumber(start, timezone);
}
