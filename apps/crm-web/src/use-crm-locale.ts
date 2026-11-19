import { getLocale } from "@scalyns/sdk";
import { useSyncExternalStore } from "react";

/** Subscribe in the shell so translated children update without losing form state. */
export function useCrmLocale() {
  return useSyncExternalStore(getLocale.subscribe, getLocale, getLocale);
}

export function crmText(english: string, portuguese: string) {
  return getLocale() === "pt-BR" ? portuguese : english;
}
