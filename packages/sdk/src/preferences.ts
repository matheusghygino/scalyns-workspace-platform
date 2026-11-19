import { fetchJson } from "./api.js";

export interface AccountPreferences {
  theme: "light" | "dark" | "system" | null;
  locale: "en" | "pt-BR" | null;
}

export async function loadAccountPreferences(signal?: AbortSignal): Promise<AccountPreferences> {
  const response = await fetchJson("/account/preferences", { cache: "no-store", signal });
  if (!response.ok) throw new Error("preferences_unavailable");
  const payload = await response.json() as { preferences?: Partial<AccountPreferences> };
  return { theme: payload.preferences?.theme ?? null, locale: payload.preferences?.locale ?? null };
}

export async function saveAccountPreferences(patch: Partial<AccountPreferences>): Promise<AccountPreferences> {
  const response = await fetchJson("/account/preferences", { body: patch, csrf: true, method: "PATCH" });
  if (!response.ok) throw new Error("preferences_save_failed");
  const payload = await response.json() as { preferences?: Partial<AccountPreferences> };
  return { theme: payload.preferences?.theme ?? null, locale: payload.preferences?.locale ?? null };
}
