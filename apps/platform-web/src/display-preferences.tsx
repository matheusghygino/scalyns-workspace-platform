import { getLocale, setLocale } from "@scalyns/sdk";
import { AppearanceControls } from "@scalyns/ui";
import { useSyncExternalStore } from "react";
import { workspaceText as text } from "./workspace-copy";

export function DisplayPreferences({ compact = false, inline = false }: { compact?: boolean; inline?: boolean }) {
  const locale = useSyncExternalStore(getLocale.subscribe, getLocale, getLocale);
  return <AppearanceControls compact={compact} inline={inline} locale={locale} onLocaleChange={setLocale}
    labels={{ appearance: text("appearance"), language: text("language"), light: text("light"), dark: text("dark"), system: text("system") }} />;
}
