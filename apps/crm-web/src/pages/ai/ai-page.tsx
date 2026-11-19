import type { AiSettings } from "@scalyns/sdk";
import { Alert, Button, EmptyState, PageHeader } from "@scalyns/ui";
import { useCallback, useEffect, useState } from "react";
import { crmText as text } from "../../use-crm-locale";
import { aiError, aiRequest } from "./ai-client";
import { AiAutomations } from "./ai-automations";
import { AiMonitoringPanel } from "./ai-monitoring";
import { AiReportsPanel } from "./ai-reports";

type AiTab = "reports" | "actions" | "executions" | "settings";
export function AiCommunicationPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  const canRead = permissions.includes("ai.analyses.read");
  const [tab, setTab] = useState<AiTab>(() => {
    const value = new URL(window.location.href).searchParams.get("aiTab");
    return ["reports", "actions", "executions", "settings"].includes(value ?? "") ? value as AiTab : "reports";
  });
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!canRead) return;
    try { const data = await aiRequest<AiSettings>(workspaceId, "/ai/settings", { signal }); if (!signal?.aborted) { setSettings(data); setError(""); } }
    catch (failure) { if (!signal?.aborted) setError(aiError(failure)); }
  }, [canRead, workspaceId]);
  useEffect(() => { setSettings(null); }, [workspaceId]);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load, tab]);
  function navigate(value: AiTab) {
    setTab(value);
    const url = new URL(window.location.href); url.searchParams.set("aiTab", value); window.history.replaceState(null, "", url);
  }
  if (!canRead) return <EmptyState title={text("Communication AI access required", "Acesso à IA de comunicação necessário")} description={text("Your current role does not have permission to read AI analyses.", "Seu perfil atual não tem permissão para consultar análises de IA.")} />;
  const tabs: Array<{ value: AiTab; label: string }> = [
    { value: "reports", label: text("Reports", "Relatórios") },
    { value: "actions", label: text("Action plan", "Plano de ação") },
    { value: "executions", label: text("Executions", "Execuções") },
    { value: "settings", label: text("Settings", "Configurações") },
  ];
  return <div className="space-y-5">
    <PageHeader eyebrow={text("Intelligence", "Inteligência")} title={text("Communication AI", "IA de comunicação")} description={text("Turn Quo communication into executive reports, Sales and Operations insights, and evidence-backed CRM actions.", "Transforme a comunicação Quo em relatórios executivos, insights de Sales e Operações e ações no CRM com evidências.")} actions={<Button onClick={() => void load()}>{text("Refresh settings", "Atualizar configurações")}</Button>} />
    <div role="tablist" aria-label={text("Communication AI areas", "Áreas de IA de comunicação")} className="flex flex-wrap gap-2 rounded-xl border border-surface-border bg-surface-panel p-2">
      {tabs.map((entry) => <button type="button" role="tab" aria-selected={tab === entry.value} aria-controls={`ai-panel-${entry.value}`} id={`ai-tab-${entry.value}`} tabIndex={tab === entry.value ? 0 : -1} key={entry.value} onClick={() => navigate(entry.value)} onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault(); const index = tabs.findIndex((item) => item.value === tab); const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        navigate(tabs[next]!.value); document.getElementById(`ai-tab-${tabs[next]!.value}`)?.focus();
      }} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === entry.value ? "bg-action text-white" : "text-text-muted hover:bg-surface-canvas hover:text-text-primary"}`}>{entry.label}</button>)}
    </div>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!settings ? <p className="p-5 text-sm text-text-muted">{text("Loading AI…", "Carregando IA…")}</p> : <div role="tabpanel" id={`ai-panel-${tab}`} aria-labelledby={`ai-tab-${tab}`} className="min-w-0 space-y-5">
      {tab === "reports" || tab === "actions" ? <AiReportsPanel mode={tab} permissions={permissions} settings={settings} workspaceId={workspaceId} onSettings={() => navigate("settings")} onActions={() => navigate("actions")} /> : null}
      {tab === "executions" ? <AiMonitoringPanel settings={settings} workspaceId={workspaceId} view="executions" /> : null}
      {tab === "settings" ? <><AiMonitoringPanel settings={settings} workspaceId={workspaceId} view="connections" /><AiAutomations workspaceId={workspaceId} /></> : null}
    </div>}
  </div>;
}
