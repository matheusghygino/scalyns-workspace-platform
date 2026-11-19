import { phonesMatch } from "./phone.js";

/** Provider labels such as "New Call [+1555...]" identify an event, not a person. */
export function isTechnicalContactName(value: string | null | undefined, phone?: string | null): boolean {
  const name = value?.trim();
  if (!name) return true;
  if (/^(new\s+call|unknown\s+caller|jobber\s+client)\b/i.test(name)) return true;
  const fallback = name.replace(/^(cliente|customer)\s+/i, "");
  if (/^\+?[\d\s().-]+$/.test(fallback) && (!phone || phonesMatch(fallback, phone))) return true;
  return false;
}

export function contactFallbackName(phone?: string | null, email?: string | null) {
  return phone ? `Cliente ${phone}` : email ?? "Contato sem nome";
}
