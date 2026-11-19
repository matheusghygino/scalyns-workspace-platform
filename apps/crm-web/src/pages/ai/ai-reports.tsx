import { fetchJson, type AiDailyReport, type AiReportAction, type AiReportItem, type AiSettings } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, Field, Input, Overlay, Select } from "@scalyns/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { crmText as text } from "../../use-crm-locale";
import { aiError, aiRequest } from "./ai-client";
import { ExecutiveReportView } from "./ai-report-executive";

export const reportStateLabel = (state: string) => ({
  queued: text("Queued", "Na fila"), collecting: text("Collecting Quo", "Coletando Quo"),
  analyzing: text("Analyzing conversations", "Analisando atendimentos"), summarizing: text("Writing executive report", "Consolidando relatório"),
  ready: text("Ready", "Pronto"), partial: text("Ready · partial coverage", "Pronto · cobertura parcial"),
  failed: text("Failed", "Falhou"), canceled: text("Canceled", "Cancelado"),
}[state] ?? state);
const terminal = (report: AiDailyReport) => ["ready", "partial", "failed", "canceled"].includes(report.state);
const ready = (report: AiDailyReport) => ["ready", "partial"].includes(report.state);
const tone = (report: AiDailyReport) => report.state === "ready" ? "success" as const : report.state === "partial" ? "warning" as const : report.state === "failed" ? "danger" as const : report.state === "canceled" ? "neutral" as const : "info" as const;
const areaLabel = (area: string) => ({ sales: "Sales", operations: text("Operations", "Operações"), administration: text("Administration", "Administração"), other: text("Other", "Outros"), spam: text("Spam / automated", "Spam / automático") }[area] ?? area);
const waitingLabel = (state: string) => ({ team: text("Waiting for team", "Aguardando equipe"), customer: text("Waiting for customer", "Aguardando cliente"), none: text("No response pending", "Sem resposta pendente"), unknown: text("Not determined", "Não determinado") }[state] ?? state);
const outcomeLabel = (outcome: string) => ({ new_lead: text("New lead", "Novo lead"), qualified: text("Qualified", "Qualificado"), quote_sent: text("Quote sent", "Orçamento enviado"), follow_up: text("Follow-up", "Acompanhamento"), service_booked: text("Service booking identified", "Agendamento identificado"), visit_booked: text("Visit booked", "Visita agendada"), service_completed: text("Completion mentioned", "Conclusão mencionada"), won: text("Explicit win", "Ganho explícito"), lost: text("Explicit loss", "Perda explícita"), customer_issue: text("Customer issue", "Problema de cliente"), other: text("Other", "Outros") }[outcome] ?? outcome);
const reportError = (code: string) => `${aiError(new Error(code))} (${code})`;
const groqModelIds = ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"];
const date = (value: string, timezone: string) => new Date(value).toLocaleString(document.documentElement.lang === "en" ? "en-US" : "pt-BR", { timeZone: timezone });
function localDay(timezone: string, offset = -1) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const value = new Date(`${values.year}-${values.month}-${values.day}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}
function localDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function AiReportsPanel({ settings, workspaceId, mode, permissions, onSettings, onActions }: {
  settings: AiSettings; workspaceId: string; mode: "reports" | "actions"; permissions: string[];
  onSettings: () => void; onActions: () => void;
}) {
  const [reports, setReports] = useState<AiDailyReport[]>([]);
  const [selectedId, setSelectedId] = useState(() => new URL(window.location.href).searchParams.get("reportId") ?? "");
  const [selected, setSelected] = useState<AiDailyReport | null>(null);
  const [resumeModel, setResumeModel] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState("recent");
  const [create, setCreate] = useState<{ ruleId: string; from: string; to: string; requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  const active = reports.some((report) => !terminal(report));
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const result = await aiRequest<{ reports: AiDailyReport[] }>(workspaceId, `/ai/reports${showArchived ? "?archived=true" : ""}`, { signal: controller.signal });
        if (!controller.signal.aborted) { setReports(result.reports); setLoading(false); }
      } catch (failure) { if (!controller.signal.aborted) { setError(aiError(failure)); setLoading(false); } }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, active ? 5000 : 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [workspaceId, showArchived, revision, active]);
  useEffect(() => {
    if (!selectedId && reports.length) setSelectedId(reports[0]!.id);
  }, [reports, selectedId]);
  const selectedActive = selected && !terminal(selected);
  useEffect(() => { setResumeModel(selected?.model ?? ""); }, [selected?.id, selected?.model]);
  useEffect(() => {
    if (!selectedId) { setSelected(null); return; }
    const controller = new AbortController();
    const load = async () => {
      try { const report = await aiRequest<AiDailyReport>(workspaceId, `/ai/reports/${selectedId}`, { signal: controller.signal }); if (!controller.signal.aborted) setSelected(report); }
      catch (failure) { if (!controller.signal.aborted) setError(aiError(failure)); }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, selectedActive ? 5000 : 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [workspaceId, selectedId, revision, selectedActive]);
  useEffect(() => {
    if (!selectedId) return;
    const url = new URL(window.location.href); url.searchParams.set("reportId", selectedId); window.history.replaceState(null, "", url);
  }, [selectedId]);
  function openCreate() {
    const rule = settings.rules.find((entry) => entry.enabled) ?? settings.rules[0];
    if (!rule) { onSettings(); return; }
    const day = localDay(rule.config.reporting?.timezone ?? rule.config.reconciliation.timezone);
    setCreate({ ruleId: rule.id, from: day, to: day, requestId: crypto.randomUUID() }); setError("");
  }
  async function generate() {
    if (!create || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const result = await aiRequest<{ reportId: string }>(workspaceId, "/ai/reports", { method: "POST", body: create });
      setSelected(null); setSelectedId(result.reportId); setCreate(null); refresh();
    } catch (failure) { setError(aiError(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function operation(operation: "cancel" | "archive" | "retry", model?: string) {
    if (!selected || lock.current) return;
    const message = operation === "retry" ? text("Retry this report? Pending and failed items will be processed again with the selected model.", "Retomar este relatório? Itens pendentes e com falha serão processados novamente com o modelo selecionado.") : operation === "archive" ? text("Archive this report from the visible list?", "Arquivar este relatório da lista visível?") : text("Cancel this report?", "Cancelar este relatório?");
    if (!window.confirm(message)) return;
    lock.current = true; setBusy(true); setError("");
    try {
      await aiRequest(workspaceId, `/ai/reports/${selected.id}/state`, { method: "POST", body: { operation, ...(model ? { model } : {}) } });
      if (operation === "archive") { setSelectedId(""); setSelected(null); }
      refresh();
    } catch (failure) { setError(aiError(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function download() {
    if (!selected) return;
    setBusy(true); setError("");
    try {
      const response = await fetchJson(`/ai/reports/${selected.id}/pdf`, { workspaceId });
      if (!response.ok) throw new Error("ai_report_export_failed");
      const href = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a"); anchor.href = href; anchor.download = `daily-report-${selected.from}.pdf`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 5000);
    } catch (failure) { setError(aiError(failure)); }
    finally { setBusy(false); }
  }
  async function refreshExecutive() {
    if (!selected || busy) return;
    setBusy(true); setError("");
    try { await aiRequest(workspaceId, `/ai/reports/${selected.id}/executive`, { method: "POST", body: {} }); refresh(); }
    catch (failure) { setError(aiError(failure)); }
    finally { setBusy(false); }
  }
  if (!settings.canManage) return <Alert tone="info">{text("Executive reports require workspace administrator access to the selected communication sources.", "Relatórios executivos exigem acesso administrativo do workspace às fontes de comunicação selecionadas.")}</Alert>;
  const visibleReports = reports.filter((report) => filter === "all" || (filter === "recent" ? report.state !== "canceled" : filter === "active" ? !terminal(report) : report.state === filter));
  const rule = settings.rules.find((entry) => entry.id === create?.ruleId);
  const selectedRule = settings.rules.find((entry) => entry.id === selected?.ruleId);
  const selectedProvider = settings.connections.find((entry) => entry.id === selectedRule?.connectionId)?.provider;
  const modelOptions = selectedProvider === "groq"
    ? settings.models.filter((entry) => groqModelIds.includes(entry.id))
    : selectedProvider === "deepseek"
      ? settings.models.filter((entry) => entry.id.startsWith("deepseek-"))
      : selectedProvider === "openrouter"
        ? settings.models.filter((entry) => entry.id === "openai/gpt-oss-20b:free")
        : [];
  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-semibold">{mode === "reports" ? text("Executive daily reports", "Relatórios diários executivos") : text("Report action plan", "Plano de ação dos relatórios")}</h2><p className="mt-1 max-w-3xl text-sm text-text-muted">{text("Sales and Operations consolidated from authorized SMS, calls and CRM records. Each finding links back to its source.", "Sales e Operações consolidados a partir de SMS, ligações e registros autorizados do CRM. Cada descoberta tem vínculo com sua origem.")}</p></div>
      <div className="flex flex-wrap gap-2"><Button onClick={refresh}>{text("Refresh", "Atualizar")}</Button><Button variant="primary" disabled={busy || !settings.runtimeEnabled} onClick={openCreate}>{text("Generate report now", "Gerar relatório agora")}</Button></div>
    </div>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!settings.rules.length ? <Card title={text("Start with an AI recipe", "Comece por uma receita de IA")} description={text("Select the Quo numbers, language, model and action permissions in Settings.", "Selecione os números Quo, idioma, modelo e permissões de ações em Configurações.")}><Button onClick={onSettings}>{text("Configure recipe", "Configurar receita")}</Button></Card> : null}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="min-w-0 space-y-3 rounded-xl border border-surface-border bg-surface-panel p-3">
        <Select aria-label={text("Report status", "Estado do relatório")} value={filter} onChange={(event) => setFilter(event.target.value)}><option value="recent">{text("Recent · hide canceled", "Recentes · ocultar cancelados")}</option><option value="active">{text("In progress", "Em andamento")}</option><option value="ready">{text("Ready", "Prontos")}</option><option value="partial">{text("Partial coverage", "Cobertura parcial")}</option><option value="failed">{text("Failed", "Falharam")}</option><option value="canceled">{text("Canceled", "Cancelados")}</option><option value="all">{text("All", "Todos")}</option></Select>
        <label className="flex items-center gap-2 text-xs text-text-muted"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />{text("Include archived", "Incluir arquivados")}</label>
        {loading ? <p className="text-sm text-text-muted">{text("Loading reports⬦", "Carregando relatórios⬦")}</p> : !visibleReports.length ? <p className="py-4 text-sm text-text-muted">{text("No reports in this view.", "Nenhum relatório nesta visualização.")}</p> : visibleReports.map((report) => <button key={report.id} type="button" onClick={() => { setSelected(null); setSelectedId(report.id); }} className={`block w-full min-w-0 space-y-2 rounded-xl border p-3 text-left ${selectedId === report.id ? "border-brand bg-brand/5" : "border-surface-border hover:bg-surface-canvas"}`}>
          <span className="block break-words text-sm font-semibold">{report.from}{report.to !== report.from ? ` → ${report.to}` : ""}</span><span className="block truncate text-xs text-text-muted">{report.ruleName}</span><Badge tone={tone(report)}>{reportStateLabel(report.state)}</Badge><span className="block text-xs text-text-muted">{report.processedItems}/{report.totalItems} {text("conversations", "atendimentos")}{report.failedItems ? ` · ${report.failedItems} ${text("failures", "falhas")}` : ""}{report.archivedAt ? ` · ${text("archived", "arquivado")}` : ""}</span>
        </button>)}
      </aside>
      <div className="min-w-0">
        {selected ? <div className="space-y-4">
          <Card title={selected.name} description={`${selected.from} → ${selected.to} · ${selected.timezone} · ${selected.model}`} actions={<div className="flex flex-wrap gap-2">{ready(selected) ? <Button size="sm" disabled={busy} onClick={() => void download()}>PDF</Button> : null}{!terminal(selected) ? <Button size="sm" variant="dangerSecondary" disabled={busy} onClick={() => void operation("cancel")}>{text("Cancel", "Cancelar")}</Button> : <Button size="sm" disabled={busy} onClick={() => void operation("archive")}>{text("Archive", "Arquivar")}</Button>}{selectedProvider === "groq" && !ready(selected) && modelOptions.length ? <div className="flex flex-wrap items-center gap-2"><Select aria-label={text("Model for retry", "Modelo para retomar")} className="max-w-[220px]" value={resumeModel} onChange={(event) => setResumeModel(event.target.value)}>{modelOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</Select><Button size="sm" disabled={busy || !resumeModel} onClick={() => void operation("retry", resumeModel)}>{resumeModel !== selected.model ? text("Switch model and resume", "Trocar modelo e retomar") : text("Resume report", "Retomar relatório")}</Button></div> : ["partial", "failed", "canceled"].includes(selected.state) || selected.errorCode === "ai_daily_limit_reached" ? <Button size="sm" disabled={busy} onClick={() => void operation("retry")}>{selected.state === "canceled" ? text("Resume report", "Retomar relatório") : text("Resume failed items", "Retomar falhas")}</Button> : null}</div>}>
            <div className="space-y-3"><Badge tone={tone(selected)}>{reportStateLabel(selected.state)}</Badge><ReportProgress report={selected} />
              {selected.errorCode ? <Alert tone="warning">{reportError(selected.errorCode)}</Alert> : null}
              {selected.state === "partial" ? <Alert tone="warning">{text("This report is partial. Findings use the available evidence; collection gaps, missing call content or failed analyses are detailed in Coverage.", "Este relatório é parcial. As descobertas usam as evidências disponíveis; lacunas da coleta, ligações sem conteúdo e análises com falha estão detalhadas em Cobertura.")}</Alert> : null}
            </div>
          </Card>
          {mode === "actions" ? <ReportActions key={selected.id} report={selected} settings={settings} workspaceId={workspaceId} canApply={permissions.includes("ai.analyses.apply")} onChanged={refresh} /> : <>
            <ExecutiveReportView report={selected} busy={busy} onRefresh={() => void refreshExecutive()} onActions={onActions} />
            <details className="rounded-xl border border-surface-border bg-surface-panel p-4"><summary className="cursor-pointer text-sm font-semibold">{text("Internal technical details", "Detalhes técnicos internos")}</summary><div className="mt-4"><ReportContent key={selected.id} report={selected} workspaceId={workspaceId} /></div></details>
          </>}
        </div> : <Card title={text("Choose or generate a report", "Selecione ou gere um relatório")} description={text("Choose a recipe and a period to analyze Sales and Operations, even for conversations without a CRM lead.", "Escolha uma receita e um período para analisar Sales e Operações, inclusive conversas sem lead no CRM.")}><ol className="space-y-2 text-sm text-text-muted"><li>1. {text("Collect the selected period and numbers", "Coletar o período e os números selecionados")}</li><li>2. {text("Analyze conversations and cross-check CRM / Jobber", "Analisar atendimentos e cruzar CRM / Jobber")}</li><li>3. {text("Read the report and apply the action plan", "Consultar o relatório e aplicar o plano de ação")}</li></ol></Card>}
      </div>
    </div>
    {create ? <Overlay open title={text("Generate report now", "Gerar relatório agora")} size="md" closeLabel={text("Close", "Fechar")} onClose={() => { if (!busy) setCreate(null); }} footer={<div className="flex justify-end gap-2"><Button disabled={busy} onClick={() => setCreate(null)}>{text("Cancel", "Cancelar")}</Button><Button variant="primary" disabled={busy || !rule?.enabled || !create.from || !create.to || create.from > create.to} onClick={() => void generate()}>{busy ? text("Queuing⬦", "Enfileirando⬦") : text("Generate now", "Gerar agora")}</Button></div>}>
      <div className="space-y-4">{error ? <Alert tone="danger">{error}</Alert> : null}<Field label={text("AI recipe", "Receita de IA")}><Select value={create.ruleId} onChange={(event) => { const selected = settings.rules.find((entry) => entry.id === event.target.value)!; const day = localDay(selected.config.reporting?.timezone ?? selected.config.reconciliation.timezone); setCreate({ ...create, ruleId: selected.id, from: day, to: day }); }}>{settings.rules.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}{!entry.enabled ? ` · ${text("paused", "pausada")}` : ""}</option>)}</Select></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label={text("From", "De")}><Input type="date" value={create.from} onChange={(event) => setCreate({ ...create, from: event.target.value })} /></Field><Field label={text("To", "Até")}><Input type="date" value={create.to} onChange={(event) => setCreate({ ...create, to: event.target.value })} /></Field></div>
        <p className="text-sm text-text-muted">{text("Full calendar days in", "Dias completos em")} <strong>{rule?.config.reporting?.timezone ?? rule?.config.reconciliation.timezone}</strong>. {text("Queued immediately; no need to wait for the daily schedule.", "Enfileirado imediatamente; não é necessário esperar o horário diário.")}</p>
        <div className="rounded-xl border border-surface-border bg-surface-canvas p-3"><p className="text-sm font-semibold">{text("Quo numbers included", "Números Quo incluídos")}</p><ul className="mt-2 space-y-1 text-sm text-text-muted">{settings.channels.filter((channel) => rule?.config.channelIds.includes(channel.id)).map((channel) => <li key={channel.id}>{channel.label} {channel.address}</li>)}</ul><p className="mt-2 text-xs text-text-muted">{text("The report includes existing customers and unlinked contacts. Action proposals follow this recipe's permissions.", "O relatório inclui clientes existentes e contatos sem vínculo. As propostas de ação seguem as permissões desta receita.")}</p></div>
      </div>
    </Overlay> : null}
  </div>;
}

function ReportProgress({ report }: { report: AiDailyReport }) {
  const stages = ["queued", "collecting", "analyzing", "summarizing", "ready"];
  const index = ready(report) ? 4 : stages.indexOf(report.state);
  const working = report.items?.find((item) => item.state === "analyzing");
  return <div className="space-y-2"><ol className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">{stages.map((state, position) => <li className={`rounded-lg border p-2 ${position <= index ? "border-brand/40 bg-brand/5 text-text-primary" : "border-surface-border text-text-muted"}`} key={state}>{position + 1}. {reportStateLabel(state)}</li>)}</ol><p className="text-xs text-text-muted">{report.processedItems}/{report.totalItems} {text("conversations processed", "atendimentos processados")} · {report.failedItems} {text("failures", "falhas")} · {report.usage.totalTokens.toLocaleString()} {text("known tokens", "tokens conhecidos")}{report.usage.heldTokens ? ` · ${report.usage.heldTokens.toLocaleString()} ${text("reserved", "reservados")}` : ""}</p>{working ? <p className="text-xs text-brand">{working.name} · {text("part", "parte")} {working.nextChunk + 1}/{working.chunkCount || "⬦"}</p> : null}</div>;
}

function ReportContent({ report, workspaceId }: { report: AiDailyReport; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("all");
  const [limit, setLimit] = useState(15);
  const [focus, setFocus] = useState("");
  const items = report.items ?? [];
  const visible = items.filter((item) => {
    const matchesSearch = !search || `${item.name} ${item.outputs.map((fact) => fact.summary).join(" ")}`.toLowerCase().includes(search.toLowerCase());
    const matchesArea = area === "all" || (area === "failed" ? item.state === "failed" : item.outputs.some((fact) => fact.area === area));
    return matchesSearch && matchesArea;
  });
  function openItem(id: string) { setArea("all"); setSearch(""); setLimit(items.length); setFocus(id); window.setTimeout(() => document.getElementById(`ai-report-item-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 100); }
  const m = report.metrics;
  return <div className="space-y-4">
    {m ? <><div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{[[text("Messages", "Mensagens"), m.messages], [text("Calls / missed", "Ligações / não atendidas"), `${m.calls} / ${m.missedCalls}`], [text("External identities", "Identidades externas"), m.externalContacts], [text("Identified human dialogue", "Diálogo humano identificado"), m.dialogueContacts], [text("Waiting for team", "Aguardando equipe"), m.awaitingTeam], [text("Waiting for customer", "Aguardando cliente"), m.awaitingCustomer]].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-surface-border bg-surface-panel p-3"><p className="text-xs text-text-muted">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>)}</div>
      <Card title={text("Volume by Quo number", "Volume por número Quo")}><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-text-muted"><tr><th className="pb-2">{text("Number", "Número")}</th><th>{text("Messages", "Mensagens")}</th><th>{text("Calls", "Ligações")}</th><th>{text("Missed", "Não atendidas")}</th></tr></thead><tbody>{m.byChannel.map((channel) => <tr className="border-t border-surface-border" key={channel.id}><td className="py-2 pr-3">{channel.label}</td><td>{channel.messages}</td><td>{channel.calls}</td><td>{channel.missedCalls}</td></tr>)}</tbody></table></div></Card>
      {Object.keys(m.salesOutcomes).length ? <Card title={text("Outcomes identified in communications", "Resultados identificados nas comunicações")} description={text("Unique contact identities with evidence of each outcome; one contact may have more than one outcome. Bookings are not completed services or revenue.", "Identidades de contato com evidência de cada resultado; um contato pode ter mais de um resultado. Agendamentos não representam serviços concluídos ou receita.")}><div className="flex flex-wrap gap-2">{Object.entries(m.salesOutcomes).filter(([key]) => key !== "other").map(([key, value]) => <Badge key={key}>{outcomeLabel(key)}: {value}</Badge>)}</div></Card> : null}
    </> : null}
    <Card title={text("Stored analytical summary", "Resumo analítico armazenado")}><p className="whitespace-pre-wrap text-sm leading-7 text-text-primary">{report.narrative?.executiveSummary ?? text("The report will appear here after the conversations are analyzed and consolidated.", "O relatório aparecerá aqui após os atendimentos serem analisados e consolidados.")}</p></Card>
    {report.narrative?.sections.map((section, index) => <Card key={index} title={section.title}><ul className="space-y-4">{section.points.map((point, position) => <li key={position} className="space-y-1"><p className="text-sm leading-6">{point.text}</p><div className="flex flex-wrap gap-2">{point.itemIds.map((id) => <button key={id} className="text-xs font-semibold text-brand underline" type="button" onClick={() => openItem(id)}>{items.find((item) => item.id === id)?.name ?? id.slice(0, 8)}</button>)}</div></li>)}</ul></Card>)}
    {m?.services.length ? <Card title={text("Services registered in CRM / Jobber", "Serviços registrados no CRM / Jobber")} description={text("Registered service status, shown separately from completion mentioned in a conversation.", "Estado registrado dos serviços, apresentado separadamente da conclusão mencionada em uma conversa.")}><ul className="divide-y divide-surface-border">{m.services.map((service) => <li key={service.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{service.title}<small className="ml-2 text-text-muted">{service.provider}</small></span><span className="text-xs text-text-muted">{service.status} · {service.scheduledAt ? date(service.scheduledAt, report.timezone) : service.completedAt ? date(service.completedAt, report.timezone) : "—"}</span></li>)}</ul></Card> : null}
    <Card title={text("Conversations and evidence", "Atendimentos e evidências")} description={text("Open each conversation to inspect findings, exact excerpts, errors and CRM links.", "Abra cada atendimento para consultar descobertas, trechos exatos, erros e vínculos com o CRM.")}>
      <div className="mb-3 grid gap-2 sm:grid-cols-2"><Input type="search" placeholder={text("Search contact or summary", "Buscar contato ou resumo")} aria-label={text("Search conversations", "Buscar atendimentos")} value={search} onChange={(event) => { setSearch(event.target.value); setLimit(15); }} /><Select aria-label={text("Report area", "Área do relatório")} value={area} onChange={(event) => { setArea(event.target.value); setLimit(15); }}>{["all", "sales", "operations", "administration", "spam", "failed"].map((value) => <option key={value} value={value}>{value === "all" ? text("All areas", "Todas as áreas") : value === "failed" ? text("Failed items", "Itens com falha") : areaLabel(value)}</option>)}</Select></div>
      <div className="space-y-2">{visible.slice(0, limit).map((item) => <ReportItem key={item.id} item={item} workspaceId={workspaceId} open={focus === item.id} timezone={report.timezone} />)}</div>
      {!visible.length ? <p className="text-sm text-text-muted">{text("No conversations in this view.", "Nenhum atendimento nesta visualização.")}</p> : null}
      {visible.length > limit ? <Button className="mt-3" size="sm" onClick={() => setLimit(limit + 30)}>{text("Show more", "Mostrar mais")} ({visible.length - limit})</Button> : null}
    </Card>
    <Card title={text("Coverage and definitions", "Cobertura e definições")}><div className="space-y-2 text-xs leading-6 text-text-muted"><p>{text("Records accessible in the selected period. This is not a complete export of Quo Analytics. Messages include automated content; human dialogue and outcomes are classified from the analyzed evidence.", "Registros acessíveis no período selecionado. Isto não é uma exportação completa do Quo Analytics. Mensagens incluem conteúdo automático; diálogo humano e resultados são classificados a partir das evidências analisadas.")}</p><p>{text("External identities are grouped by linked contact or normalized participant numbers. Unconfirmed duplicate/tracking numbers may remain separate.", "Identidades externas são agrupadas por contato vinculado ou números normalizados dos participantes. Duplicatas e números de rastreamento sem confirmação podem permanecer separados.")}</p><p>{text("Transcripts available", "Transcrições disponíveis")}: {report.coverage.transcriptsAvailable} · {text("Calls without available content", "Ligações sem conteúdo disponível")}: {report.coverage.unavailableCalls} · {text("Failed conversations", "Atendimentos com falha")}: {report.failedItems}</p><p>{text("Last Quo sync", "Última sincronização Quo")}: {report.coverage.lastSyncAt ? date(report.coverage.lastSyncAt, report.timezone) : "—"}</p>{report.coverage.warnings.map((warning) => <p key={warning}>• {coverageLabel(warning)}</p>)}</div></Card>
  </div>;
}

function coverageLabel(value: string) {
  if (value === "observation_period_still_open") return text("The selected calendar period has not ended yet. The report covers records available at generation time.", "O período de calendário selecionado ainda não terminou. O relatório cobre os registros disponíveis no momento da geração.");
  if (value === "quo_message_text_unavailable") return text("Some message records have no text available for analysis.", "Alguns registros de mensagem não têm texto disponível para análise.");
  if (value === "crm_open_work_context_limited") return text("Existing open-work context exceeded the per-contact lookup window.", "O contexto de trabalho aberto existente excedeu a janela de consulta por contato.");
  if (value === "quo_call_api_key_unavailable_using_cached_content") return text("The Quo key was unavailable; cached call content was used.", "A chave do Quo não estava disponível; foi usado o conteúdo de chamada em cache.");
  if (/^quo_call_(summary|transcript)_/.test(value)) return text("Part of the call content could not be retrieved. Other evidence was preserved.", "Parte do conteúdo da chamada não pôde ser recuperada. As demais evidências foram preservadas.");

  if (value === "ai_evidence_fallback") return text("The AI response could not be fully validated. This item was preserved without CRM actions.", "A resposta da IA não pôde ser validada integralmente. O item foi preservado sem ações de CRM.");
  if (value === "ai_report_narrative_fallback") return text("The executive consolidation could not be validated. The report was built from the validated findings.", "A consolidação executiva não pôde ser validada. O relatório foi montado a partir das descobertas validadas.");  return ({ quo_period_coverage_unverified: text("Full collection coverage could not be confirmed for the period.", "Não foi possível confirmar a cobertura completa da coleta para o período."), quo_sync_in_progress_snapshot: text("Another Quo sync was in progress; the available snapshot was used.", "Outra sincronização Quo estava em andamento; foi utilizado o snapshot disponível."), quo_sync_incomplete_snapshot: text("Quo sync was incomplete; available records were analyzed.", "A sincronização Quo ficou incompleta; foram analisados os registros disponíveis."), quo_call_content_unavailable: text("Some calls have no available transcript or summary.", "Algumas ligações não têm transcrição ou resumo disponível."), quo_unlinked_records_in_metrics: text("Some communication records have no linked conversation and are counted only in volume metrics.", "Alguns registros não têm conversa vinculada e aparecem apenas nas métricas de volume."), quo_archived_conversations_not_analyzed: text("Archived conversations were not analyzed.", "Conversas arquivadas não foram analisadas.") }[value] ?? value);
}

function ReportItem({ item, workspaceId, open, timezone }: { item: AiReportItem; workspaceId: string; open: boolean; timezone: string }) {
  const [expanded, setExpanded] = useState(open);
  useEffect(() => { if (open) setExpanded(true); }, [open]);
  return <details id={`ai-report-item-${item.id}`} open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)} className="rounded-xl border border-surface-border bg-surface-canvas p-3">
    <summary className="cursor-pointer text-sm font-semibold"><span>{item.name}</span><span className="ml-2 text-xs font-normal text-text-muted">{item.state === "failed" ? text("Failed", "Falhou") : item.state === "completed" ? text("Analyzed", "Analisado") : item.state === "analyzing" ? text("Processing", "Processando") : text("Queued", "Na fila")}</span></summary>
    <div className="mt-3 space-y-3">{item.errorCode ? <Alert tone="danger">{reportError(item.errorCode)}</Alert> : null}<div className="flex flex-wrap gap-3 text-xs">{item.conversationId ? <a className="font-semibold text-brand underline" href={`?page=inbox&conversationId=${item.conversationId}&workspaceId=${workspaceId}`}>{text("Open conversation", "Abrir conversa")}</a> : <span className="text-text-muted">{text("Call-only record · no conversation linked", "Registro de chamada · sem conversa vinculada")}</span>}{item.leadId ? <a className="font-semibold text-brand underline" href={`?page=pipeline&leadId=${item.leadId}&workspaceId=${workspaceId}`}>{text("Open lead", "Abrir lead")}</a> : <span className="text-text-muted">{text("No CRM lead linked", "Sem lead vinculado no CRM")}</span>}</div>
      {item.callSources.length ? <details><summary className="cursor-pointer text-xs font-semibold text-text-muted">{text("Quo call content", "Conteúdo das ligações Quo")} ({item.callIds.length})</summary><div className="mt-2 space-y-2">{item.callSources.slice(0, 20).map((source) => <div className="rounded-lg border border-surface-border bg-surface-panel p-2 text-xs leading-5 text-text-muted" key={source.id}><p className="font-semibold text-text-primary">{source.kind === "transcript" ? text("Transcript", "Transcrição") : text("Quo summary", "Resumo Quo")} · {date(source.occurredAt, timezone)}</p><p className="mt-1 whitespace-pre-wrap break-words">{source.text}</p></div>)}</div></details> : null}
      {item.outputs.map((fact, index) => <div key={index} className="space-y-2 border-t border-surface-border pt-3"><div className="flex flex-wrap gap-2"><Badge>{areaLabel(fact.area)}</Badge><Badge>{waitingLabel(fact.waitingFor)}</Badge>{fact.outcomes.filter((outcome) => outcome !== "other").map((outcome) => <Badge key={outcome}>{outcomeLabel(outcome)}</Badge>)}</div><p className="text-sm leading-6">{fact.summary}</p>{fact.topics.length ? <p className="text-xs text-text-muted">{fact.topics.join(" · ")}</p> : null}{fact.criticalPoints.map((point, position) => <p key={position} className="text-sm"><strong>{point.priority.toUpperCase()}</strong> · {point.text}</p>)}<details><summary className="cursor-pointer text-xs font-semibold text-text-muted">{text("Evidence excerpts", "Trechos de evidência")} ({fact.evidence.length})</summary><div className="mt-2 space-y-2">{fact.evidence.map((evidence, position) => { const source = item.evidenceSources.find((entry) => entry.id === evidence.sourceId); return <blockquote key={position} className="border-l-2 border-brand/40 pl-3 text-xs leading-6 text-text-muted"><p>“{evidence.quote}”</p><cite className="break-all text-[11px] not-italic">{evidence.sourceId}{source ? ` · ${date(source.occurredAt, timezone)}` : ""}</cite></blockquote>; })}</div></details></div>)}
      {item.warnings.map((warning) => <p className="text-xs text-warning" key={warning}>{coverageLabel(warning)}</p>)}
    </div>
  </details>;
}

function ReportActions({ report, settings, workspaceId, canApply, onChanged }: { report: AiDailyReport; settings: AiSettings; workspaceId: string; canApply: boolean; onChanged: () => void }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState("suggested");
  const [kindFilter, setKindFilter] = useState("all");
  const [edits, setEdits] = useState<Record<string, { owner?: string; due?: string; board?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const kindGroup = (kind: string) => kind.startsWith("contact") ? "contact" : kind.startsWith("lead") ? "lead" : kind;
  const actions = (report.actions ?? []).filter((action) => (filter === "all" || action.state === filter) && (kindFilter === "all" || kindGroup(action.kind) === kindFilter));
  const kindLabel = (kind: string) => kind === "contact_create" ? text("Create contact", "Criar contato") : kind === "contact_update" ? text("Update contact", "Atualizar contato") : kind === "lead_create" ? text("Create lead", "Criar lead") : kind === "lead_update" ? text("Update lead", "Atualizar lead") : kind === "lead_reopen" ? text("Reopen lead", "Reabrir lead") : kind === "stage" ? text("Lead stage", "Etapa do lead") : kind === "activity" ? text("Activity", "Atividade") : text("Work request", "Solicitação de trabalho");
  const kindRank = (kind: string) => kind === "stage" ? 0 : kind.startsWith("contact") ? 1 : kind.startsWith("lead") ? 2 : kind === "activity" ? 3 : 4;
  const crmFields = (action: AiReportAction) => {
    const value = action.kind.startsWith("contact") ? action.payload.contact : action.payload.lead;
    return value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>).filter(([key]) => key !== "description") : [];
  };
  const suggested = actions.filter((action) => action.state === "suggested").slice(0, 500);
  const rule = settings.rules.find((entry) => entry.id === report.ruleId);
  async function review(operation: "apply" | "discard", ids?: string[]) {
    const targetIds = ids ?? selected;
    if (!targetIds.length || busy) return;
    setBusy(true); setErrors({}); setMessage("");
    try {
      const changes = (report.actions ?? []).filter((action) => targetIds.includes(action.id) && action.state === "suggested").sort((left, right) => kindRank(left.kind) - kindRank(right.kind)).slice(0, 500).map((action) => {
        const edit = edits[action.id];
        return { id: action.id, expectedVersion: action.version, action: operation, ...(edit?.owner !== undefined ? { ownerMembershipId: edit.owner || null } : {}), ...(edit?.due !== undefined ? { dueAt: edit.due ? new Date(edit.due).toISOString() : null } : {}), ...(edit?.board ? { boardId: edit.board } : {}) };
      });
      const response = await aiRequest<{ results: Array<{ id: string; state: string; errorCode?: string }> }>(workspaceId, `/ai/reports/${report.id}/actions`, { method: "POST", body: { changes } });
      const failed = response.results.filter((result) => result.errorCode);
      setErrors(Object.fromEntries(failed.map((result) => [result.id, reportError(result.errorCode!)])));
      setMessage(text(`${response.results.length - failed.length} action(s) updated; ${failed.length} error(s).`, `${response.results.length - failed.length} ação(ões) atualizada(s); ${failed.length} erro(s).`));
      setSelected(failed.filter((result) => result.state === "suggested").map((result) => result.id)); onChanged();
    } catch (failure) { setMessage(aiError(failure)); }
    finally { setBusy(false); }
  }
  function resourceLink(action: AiReportAction) {
    return action.resourceType === "lead" ? `?page=pipeline&leadId=${action.resourceId}&workspaceId=${workspaceId}` : action.resourceType === "contact" ? `?page=contacts&contactId=${action.resourceId}&workspaceId=${workspaceId}` : action.resourceType === "activity" ? `?page=activities&activityId=${action.resourceId}&workspaceId=${workspaceId}` : `?page=work-requests&requestId=${action.resourceId}&workspaceId=${workspaceId}`;
  }
  return <Card title={text("Suggested CRM actions", "Ações sugeridas para o CRM")} description={text("Review priorities, owners and deadlines. Applying an action creates or updates the CRM record and keeps the evidence and report link. Previously applied actions are reused on repeat approval.", "Revise prioridades, responsáveis e prazos. Ao aplicar, o registro é criado ou atualizado com vínculo às evidências e ao relatório. Ações já aplicadas são reutilizadas em uma nova aprovação.")}>
    <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-2"><Select aria-label={text("Action status", "Estado da ação")} className="max-w-xs" value={filter} onChange={(event) => setFilter(event.target.value)}>{[["suggested", text("Suggested", "Sugeridas")], ["applied", text("Applied", "Aplicadas")], ["discarded", text("Discarded", "Descartadas")], ["all", text("All", "Todas")]].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</Select><Select aria-label={text("Action kind", "Tipo de ação")} className="max-w-xs" value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>{[["all", text("All types", "Todos os tipos")], ["contact", text("Contacts", "Contatos")], ["lead", text("Leads", "Leads")], ["activity", text("Activities", "Atividades")], ["work_request", text("Work requests", "Solicitações")], ["stage", text("Stages", "Etapas")]].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</Select><div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => setSelected(suggested.map((action) => action.id))}>{text("Select all", "Selecionar todas")}</Button><Button size="sm" disabled={busy || !selected.length || !canApply || !ready(report)} onClick={() => void review("discard")}>{text("Discard selected", "Descartar selecionadas")}</Button><Button size="sm" variant="primary" disabled={busy || !selected.length || !canApply || !ready(report)} onClick={() => void review("apply")}>{busy ? text("Applying...", "Aplicando...") : text("Apply selected", "Aplicar selecionadas")} ({selected.length})</Button><Button size="sm" variant="primary" disabled={busy || !suggested.length || !canApply || !ready(report)} onClick={() => void review("apply", suggested.map((action) => action.id))}>{busy ? text("Applying...", "Aplicando...") : text("Apply all suggested", "Aplicar todas as sugeridas")} ({suggested.length})</Button></div></div>
      {message ? <Alert tone={Object.keys(errors).length ? "warning" : "info"}>{message}</Alert> : null}
      {!ready(report) ? <Alert tone="info">{text("The action plan becomes available when the report is ready.", "O plano de ação fica disponível quando o relatório estiver pronto.")}</Alert> : null}
      {!actions.length ? <p className="py-4 text-sm text-text-muted">{text("No actions in this view. To propose activities and work requests, enable the planner in the recipe and use a review execution mode.", "Nenhuma ação nesta visualização. Para propor atividades e solicitações, habilite o planner na receita e use um modo de execução com revisão.")}</p> : actions.map((action) => <article key={action.id} className="space-y-3 rounded-xl border border-surface-border bg-surface-canvas p-4">
        <div className="flex items-start gap-3">{action.state === "suggested" ? <input className="mt-1" aria-label={`${text("Select", "Selecionar")} ${action.title}`} type="checkbox" checked={selected.includes(action.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, action.id] : selected.filter((id) => id !== action.id))} /> : null}<div className="min-w-0 flex-1"><div className="flex flex-wrap gap-2"><Badge tone={action.priority === "urgent" ? "danger" : action.priority === "high" ? "warning" : "neutral"}>{action.priority}</Badge><Badge>{kindLabel(action.kind)}</Badge><Badge tone={action.state === "applied" ? "success" : "neutral"}>{action.state === "applied" ? text("Applied", "Aplicada") : action.state === "discarded" ? text("Discarded", "Descartada") : text("Suggested", "Sugerida")}</Badge></div><h3 className="mt-2 break-words text-sm font-semibold">{action.title}</h3><p className="mt-1 text-xs text-text-muted">{action.contactName}{action.pipelineName ? ` · ${action.pipelineName}` : ""}</p></div></div>
        <p className="text-sm leading-6">{action.description}</p>
        {crmFields(action).length ? <div className="grid gap-2 rounded-lg border border-surface-border bg-surface-panel p-3 text-xs sm:grid-cols-2">{crmFields(action).map(([key, value]) => <div key={key}><span className="font-semibold">{key}</span><span className="ml-2 text-text-muted">{Array.isArray(value) ? value.join(", ") : String(value)}</span></div>)}</div> : null}
        {action.state === "suggested" && ["activity", "work_request"].includes(action.kind) ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Field label={text("Owner", "Responsável")}><Select value={edits[action.id]?.owner ?? action.ownerMembershipId ?? ""} onChange={(event) => setEdits({ ...edits, [action.id]: { ...edits[action.id], owner: event.target.value } })}><option value="">{text("Person applying the action", "Pessoa que aplicar a ação")}</option>{settings.members?.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</Select></Field><Field label={text("Deadline (browser timezone)", "Prazo (fuso do navegador)")}><Input type="datetime-local" value={edits[action.id]?.due ?? localDateTime(action.dueAt)} onChange={(event) => setEdits({ ...edits, [action.id]: { ...edits[action.id], due: event.target.value } })} /></Field>{action.kind === "work_request" ? <Field label={text("Destination board", "Quadro de destino")}><Select value={edits[action.id]?.board ?? rule?.config.planner?.workRequestBoardId ?? ""} onChange={(event) => setEdits({ ...edits, [action.id]: { ...edits[action.id], board: event.target.value } })}><option value="">{text("Choose board", "Escolha o quadro")}</option>{settings.workRequestBoards?.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}</Select></Field> : null}</div> : null}
        <details><summary className="cursor-pointer text-xs font-semibold text-text-muted">{text("Evidence", "Evidências")} ({action.evidence.length})</summary><div className="mt-2 space-y-2">{action.evidence.map((evidence, index) => <blockquote className="border-l-2 border-brand/40 pl-3 text-xs leading-6 text-text-muted" key={index}>“{evidence.quote}”<small className="block break-all">{evidence.sourceId}</small></blockquote>)}</div></details>
        <div className="flex flex-wrap gap-3 text-xs">{action.conversationId ? <a className="text-brand underline" href={`?page=inbox&conversationId=${action.conversationId}&workspaceId=${workspaceId}`}>{text("Open conversation", "Abrir conversa")}</a> : null}{action.leadId ? <a className="text-brand underline" href={`?page=pipeline&leadId=${action.leadId}&workspaceId=${workspaceId}`}>{text("Open lead", "Abrir lead")}</a> : null}{action.resourceId ? <a className="font-semibold text-brand underline" href={resourceLink(action)}>{text("Open applied record", "Abrir registro aplicado")}</a> : null}</div>
        {errors[action.id] || action.errorCode ? <Alert tone="danger">{errors[action.id] ?? reportError(action.errorCode!)}</Alert> : null}
      </article>)}
    </div>
  </Card>;
}
