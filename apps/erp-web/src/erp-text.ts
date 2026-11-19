import { getLocale } from "@scalyns/sdk";

export function erpText(english: string, portuguese: string): string { return getLocale() === "pt-BR" ? portuguese : english; }
