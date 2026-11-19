import { setTheme, useTheme } from "./theme";
import type { ThemeChoice } from "./theme";

export interface AppearanceControlsProps {
  compact?: boolean;
  inline?: boolean;
  locale: "en" | "pt-BR";
  onLocaleChange: (locale: "en" | "pt-BR") => void;
  onThemeChange?: (theme: ThemeChoice) => void;
  labels: { appearance: string; language: string; light: string; dark: string; system: string };
}

/** Shared preference presentation; locale persistence belongs to the consuming app/SDK. */
export function AppearanceControls({ compact = false, inline = false, locale, onLocaleChange, onThemeChange, labels }: AppearanceControlsProps) {
  const { choice } = useTheme();
  const selectClass = `w-full rounded-lg border border-surface-border bg-surface-panel py-2 text-xs text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${compact ? "px-0.5" : "px-2"}`;
  return <div className={inline ? "grid grid-cols-2 gap-2" : "space-y-2"}>
    <label className="block min-w-0 text-xs font-medium text-text-muted" title={labels.appearance}>
      <span className={compact ? "sr-only" : "mb-1 block"}>{labels.appearance}</span>
      <select aria-label={labels.appearance} className={selectClass} value={choice} onChange={(event) => { const next = event.target.value as ThemeChoice; setTheme(next); onThemeChange?.(next); }}>
        <option value="light">{labels.light}</option><option value="dark">{labels.dark}</option><option value="system">{labels.system}</option>
      </select>
    </label>
    <label className="block min-w-0 text-xs font-medium text-text-muted" title={labels.language}>
      <span className={compact ? "sr-only" : "mb-1 block"}>{labels.language}</span>
      <select aria-label={labels.language} className={selectClass} value={locale} onChange={(event) => onLocaleChange(event.target.value as "en" | "pt-BR")}>
        <option value="en">{compact ? "EN" : "English"}</option><option value="pt-BR">{compact ? "PT" : "Português (Brasil)"}</option>
      </select>
    </label>
  </div>;
}

export interface AppearanceFooterControlsProps {
  compact?: boolean;
  locale: "en" | "pt-BR";
  onLocaleChange: (locale: "en" | "pt-BR") => void;
  onThemeChange?: (theme: ThemeChoice) => void;
  labels: { light: string; dark: string; switchToLight: string; switchToDark: string; language: string };
}

/** CRM-style theme button plus language selector, shared by every product shell. */
export function AppearanceFooterControls({ compact = false, locale, onLocaleChange, onThemeChange, labels }: AppearanceFooterControlsProps) {
  const { resolved } = useTheme();
  const dark = resolved === "dark";
  const label = dark ? labels.switchToLight : labels.switchToDark;
  function toggle() {
    const next: ThemeChoice = dark ? "light" : "dark";
    setTheme(next);
    onThemeChange?.(next);
  }
  return <div className="space-y-2">
    <button aria-label={label} aria-pressed={dark} className="flex w-full items-center justify-center gap-2 rounded-lg border border-surface-border px-3 py-2 text-xs font-medium text-text-muted transition hover:bg-surface-panel-muted hover:text-text-primary" onClick={toggle} title={label} type="button">
      {dark
        ? <svg aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2m8.5-9.5h2m-19 0h2m14.6-6.1 1.4-1.4M3.5 20.5l1.4-1.4m0-14.2L3.5 3.5m17 17-1.4-1.4" /></svg>
        : <svg aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg>}
      {compact ? null : <span>{dark ? labels.light : labels.dark}</span>}
    </button>
    <label className="block min-w-0 text-xs font-medium text-text-muted" title={labels.language}>
      <span className="sr-only">{labels.language}</span>
      <select aria-label={labels.language} className={`w-full rounded-lg border border-surface-border bg-surface-panel py-2 text-xs text-text-primary ${compact ? "px-0.5" : "px-2"}`} value={locale} onChange={(event) => onLocaleChange(event.target.value as "en" | "pt-BR")}>
        <option value="en">{compact ? "EN" : "English"}</option><option value="pt-BR">{compact ? "PT" : "Português (Brasil)"}</option>
      </select>
    </label>
  </div>;
}
