import { getLocale, saveAccountPreferences, setLocale, t } from "@scalyns/sdk";
import type { Locale } from "@scalyns/sdk";
import { Card, Field, PageHeader, Select, Tabs } from "@scalyns/ui";
import { useState } from "react";
import { CalendarSettings } from "./calendar-settings";
import { crmText as text, useCrmLocale } from "../use-crm-locale";
import { setCrmTheme, useCrmTheme, type CrmThemeChoice } from "../use-crm-theme";

export function PreferencesPage({ workspaceId, demo = false }: { workspaceId: string; demo?: boolean }) {
  useCrmLocale();
  const { choice } = useCrmTheme();
  const [tab, setTab] = useState<"personal" | "calendar">("personal");
  return <div className="space-y-5">
    <PageHeader eyebrow={text("Personal", "Pessoal")} title={t("nav.preferences")} description={text("Theme, language and calendar settings for your own account.", "Tema, idioma e configurações de agenda da sua própria conta.")} />
    <Tabs value={tab} onChange={setTab} items={[{ value: "personal", label: text("Appearance", "Aparência") }, ...(!demo ? [{ value: "calendar" as const, label: text("My calendar", "Minha agenda") }] : [])]} />
    {tab === "personal" ? <div className="space-y-5">
      <Card title={text("Theme", "Tema")} description={text("Choose how the CRM looks. Applied immediately and saved to your account for every Scalyns application.", "Escolha como o CRM aparece. Aplicado imediatamente e salvo na sua conta para todos os aplicativos Scalyns.")}>
        <Field className="max-w-sm" label={text("Interface theme", "Tema da interface")}>
          <Select value={choice} onChange={(event) => { const theme = event.target.value as CrmThemeChoice; setCrmTheme(theme); if (!demo) void saveAccountPreferences({ theme }).catch(() => {}); }}>
            <option value="light">{text("Light (default)", "Claro (padrão)")}</option>
            <option value="dark">{text("Dark", "Escuro")}</option>
            <option value="system">{text("Follow system", "Seguir o sistema")}</option>
          </Select>
        </Field>
      </Card>
      <Card title={t("common.language")} description={text("Applied immediately, without reloading the page. Saved to your account.", "Aplicado imediatamente, sem recarregar a página. Salvo na sua conta.")}>
        <Field className="max-w-sm" label={text("Interface language", "Idioma da interface")}><Select value={getLocale()} onChange={(event) => { const locale = event.target.value as Locale; setLocale(locale); if (!demo) void saveAccountPreferences({ locale }).catch(() => {}); }}><option value="en">English</option><option value="pt-BR">Português (Brasil)</option></Select></Field>
      </Card>
      <Card title={t("common.language")} description={text("Applied immediately, without reloading the page. Saved in this browser.", "Aplicado imediatamente, sem recarregar a página. Salvo neste navegador.")}>
        <Field className="max-w-sm" label={text("Interface language", "Idioma da interface")}><Select value={getLocale()} onChange={(event) => setLocale(event.target.value as Locale)}><option value="en">English</option><option value="pt-BR">Português (Brasil)</option></Select></Field>
      </Card>
    </div> : <CalendarSettings workspaceId={workspaceId} />}
  </div>;
}
