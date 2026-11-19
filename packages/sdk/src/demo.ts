import { setLocale } from "./i18n.js";

export interface DemoInfo {
  appKey: "crm" | "erp";
  expiresAt: string;
  locale: "en" | "pt-BR";
  currency: "BRL" | "USD";
  restricted: boolean;
}

export function hasDemoMarker(): boolean {
  return typeof document !== "undefined" && document.cookie.split("; ").some((cookie) => cookie.startsWith("scalyns_demo="));
}

/** Only a fresh demo entry sets the locale; later manual language changes are preserved. */
export function consumeDemoEntryLocale(): void {
  const url = new URL(window.location.href);
  const locale = url.searchParams.get("locale");
  if (url.searchParams.get("demo") !== "1" || (locale !== "en" && locale !== "pt-BR")) return;
  setLocale(locale);
  url.searchParams.delete("demo"); url.searchParams.delete("locale");
  window.history.replaceState(null, "", url);
}
