/** Falls back to UTC when the provided IANA timezone is missing or invalid. */
export function safeTimezone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "UTC";
  const candidate = value.trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate }).format();
    return candidate;
  } catch {
    return "UTC";
  }
}
