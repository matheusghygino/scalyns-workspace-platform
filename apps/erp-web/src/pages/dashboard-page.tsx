import type { ErpDashboardAnalytics } from "@scalyns/erp-domain";
import { getLocale } from "@scalyns/sdk";
import { Alert, AppIcon, Badge, Button, EmptyState, Field, Input, Overlay, PageHeader, Select } from "@scalyns/ui";
import { useEffect, useState, type FormEvent } from "react";
import { erpText as text } from "../erp-text";
import { dashboardError, dashboardRequest } from "./dashboard/dashboard-api";
import { dashboardKpis, presetName, sectionName, viewName, type DetailTarget } from "./dashboard/dashboard-copy";
import { DashboardDetails } from "./dashboard/dashboard-details";
import { dashboardCsv, dashboardDate, dashboardMoney, dashboardQuery, defaultDashboardPreferences, periodDates, readDashboardPreferences, validDashboardFilters, type DashboardFilters, type DashboardPreferences, type DashboardView, type PeriodPreset } from "./dashboard/dashboard-model";
import { DashboardKpiCard, DashboardWidget } from "./dashboard/dashboard-widgets";

interface Props { workspaceId: string; permissions: string[]; userId: string; }
export function DashboardPage(props: Props) {
  if (!props.permissions.includes("erp.view_financial_reports")) return <EmptyState description={text("Ask the company administrator for the financial reports permission to view this analysis. Your other ERP areas remain available in the navigation.", "Solicite ao administrador da empresa a permissão de relatórios financeiros para consultar esta análise. As demais áreas do ERP estão disponíveis na navegação.")} title={text("Financial analysis access required", "Acesso à análise financeira necessário")} />;
  return <AnalyticalDashboard key={`${props.workspaceId}:${props.userId}`} {...props} />;
}

function AnalyticalDashboard({ workspaceId, userId }: Props) {
  const storageKey = `scalyns.erp.dashboard.v1.${workspaceId}.${userId}`;
  const [preferences, setPreferences] = useState<DashboardPreferences>(() => { try { return readDashboardPreferences(localStorage.getItem(storageKey)); } catch { return defaultDashboardPreferences(); } });
  const [filters, setFilters] = useState<DashboardFilters>(() => ({ ...periodDates("month"), currency: "", grain: "auto" }));
  const [applied, setApplied] = useState(filters);
  const [preset, setPreset] = useState<PeriodPreset>("month");
  const [data, setData] = useState<ErpDashboardAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [validationError, setValidationError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [guide, setGuide] = useState(false);
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const query = dashboardQuery(applied);

  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Personal preferences are optional. */ } }, [preferences, storageKey]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    void dashboardRequest<{ dashboard: ErpDashboardAnalytics }>(`/erp/dashboard/analytics?${query}`, workspaceId, controller.signal)
      .then((response) => { if (!controller.signal.aborted) { if (response.dashboard.workspaceId !== workspaceId || !response.dashboard.current || !response.dashboard.snapshot) throw new Error("invalid_dashboard_context"); setData(response.dashboard); } })
      .catch((failure) => { if (!controller.signal.aborted) { setData(null); setError(dashboardError(failure)); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [workspaceId, query, refresh]);
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") setRefresh((value) => value + 1); }, 60_000);
    return () => window.clearInterval(interval);
  }, [autoRefresh]);

  function apply(event: FormEvent) {
    event.preventDefault();
    if (!validDashboardFilters(filters)) { setValidationError(true); return; }
    setValidationError(false); setApplied({ ...filters }); setDetail(null);
    if (dashboardQuery(filters) === query) setRefresh((value) => value + 1);
  }
  function chooseView(view: DashboardView) { setPreferences({ ...defaultDashboardPreferences(view), compare: preferences.compare }); }
  function exportCsv() {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([dashboardCsv(data, getLocale())], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `erp-analysis-${workspaceId}-${data.currency}-${data.period.from}-${data.period.to}.csv`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  const money = (value: string) => dashboardMoney(value, data?.currency ?? "BRL", getLocale());
  const date = (value: string) => dashboardDate(value, getLocale());
  const metrics = dashboardKpis(preferences.view);
  const pendingFilters = dashboardQuery(filters) !== query;
  const columns = { half: "xl:col-span-6", wide: "xl:col-span-8", narrow: "xl:col-span-4", full: "xl:col-span-12" };

  return <div className="space-y-5" data-erp-dashboard="analytics">
    <PageHeader actions={<><Button onClick={() => setGuide(true)} size="sm">{text("How to analyze", "Como analisar")}</Button><Button disabled={!data || loading} onClick={exportCsv} size="sm">{text("Export analysis", "Exportar análise")}</Button><Button disabled={loading} onClick={() => setRefresh((value) => value + 1)} size="sm" variant="primary"><AppIcon name="refresh" />{text("Refresh", "Atualizar")}</Button></>} className="erp-dashboard-header" description={text("Financial, sales and inventory intelligence — with traceable KPIs, trends and current commitments.", "Inteligência financeira, comercial e de estoque — com KPIs rastreáveis, tendências e compromissos atuais.")} eyebrow={text("Scalyns ERP · Analytics", "Scalyns ERP · Inteligência de gestão")} title={text("Business dashboard", "Dashboard de gestão")} />

    <section className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm" aria-label={text("Dashboard filters", "Filtros do dashboard")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-4"><div className="flex flex-wrap gap-1.5">{(["overview", "finance", "sales", "inventory"] as DashboardView[]).map((view) => <button aria-pressed={preferences.view === view} className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${preferences.view === view ? "border-transparent bg-action text-white" : "border-surface-border text-text-muted hover:bg-surface-canvas"}`} key={view} onClick={() => chooseView(view)} type="button">{viewName(view)}</button>)}</div><Button onClick={() => setCustomizing(true)} size="sm"><AppIcon name="settings" />{text("Customize", "Personalizar")}</Button></div>
      <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[1.3fr_1fr_1fr_0.8fr_0.8fr_auto]" onSubmit={apply}>
        <Field label={text("Period", "Período")}><Select aria-label={text("Period", "Período")} onChange={(event) => { const next = event.target.value as PeriodPreset; setPreset(next); if (next !== "custom") setFilters((current) => ({ ...current, ...periodDates(next) })); }} value={preset}>{(["month", "7d", "30d", "quarter", "year", "custom"] as PeriodPreset[]).map((value) => <option key={value} value={value}>{presetName(value)}</option>)}</Select></Field>
        <Field label={text("From", "De")}><Input aria-label={text("From", "De")} max={filters.to || undefined} onChange={(event) => { setPreset("custom"); setFilters((current) => ({ ...current, from: event.target.value })); }} required type="date" value={filters.from} /></Field>
        <Field label={text("To", "Até")}><Input aria-label={text("To", "Até")} min={filters.from || undefined} onChange={(event) => { setPreset("custom"); setFilters((current) => ({ ...current, to: event.target.value })); }} required type="date" value={filters.to} /></Field>
        <Field label={text("Currency", "Moeda")}><Select aria-label={text("Currency", "Moeda")} onChange={(event) => setFilters((current) => ({ ...current, currency: event.target.value }))} value={filters.currency}><option value="">{text("Company default", "Padrão da empresa")}</option>{[...new Set([...(data?.currencies ?? []), "BRL", "USD"])].map((currency) => <option key={currency} value={currency}>{currency}</option>)}</Select></Field>
        <Field label={text("Group by", "Agrupar por")}><Select aria-label={text("Group by", "Agrupar por")} onChange={(event) => setFilters((current) => ({ ...current, grain: event.target.value as DashboardFilters["grain"] }))} value={filters.grain}><option value="auto">{text("Automatic", "Automático")}</option><option value="day">{text("Day", "Dia")}</option><option value="week">{text("Week", "Semana")}</option><option value="month">{text("Month", "Mês")}</option></Select></Field>
        <Button disabled={loading} type="submit" variant="primary">{text("Apply", "Aplicar")}</Button>
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-x-5 gap-y-3 text-xs text-text-muted"><label className="flex cursor-pointer items-center gap-2"><input checked={preferences.compare} className="accent-indigo-600" onChange={(event) => setPreferences((current) => ({ ...current, compare: event.target.checked }))} type="checkbox" />{text("Compare period KPIs", "Comparar KPIs do período")}</label><label className="flex cursor-pointer items-center gap-2"><input checked={autoRefresh} className="accent-indigo-600" onChange={(event) => setAutoRefresh(event.target.checked)} type="checkbox" />{text("Auto refresh · 1 min", "Atualização automática · 1 min")}</label></div><span className="text-[11px] text-text-subtle">{pendingFilters ? text("Filters changed — apply to update the analysis.", "Filtros alterados — aplique para atualizar a análise.") : text("Business dates in UTC · currencies are never combined", "Datas de negócio em UTC · moedas nunca são somadas")}</span></div>
      {validationError ? <Alert className="mt-3" tone="danger">{text("Choose a valid period between 1 and 366 days.", "Escolha um período válido entre 1 e 366 dias.")}</Alert> : null}
    </section>

    {error ? <Alert tone="danger"><p>{error}</p><Button className="mt-3" onClick={() => setRefresh((value) => value + 1)} size="sm">{text("Try again", "Tentar novamente")}</Button></Alert> : null}
    {loading && !data ? <div aria-label={text("Loading analysis", "Carregando análise")} className="space-y-4" role="status"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div className="h-40 animate-pulse rounded-panel bg-surface-panel-muted" key={index} />)}</div><div className="h-80 animate-pulse rounded-panel bg-surface-panel-muted" /></div> : null}
    {data ? <div aria-busy={loading} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><Badge tone="info">{data.currency}</Badge><span className="text-xs font-semibold text-text-primary">{date(data.period.from)} – {date(data.period.to)}</span>{preferences.compare ? <span className="text-[11px] text-text-muted">{text("vs.", "vs.")} {date(data.previousPeriod.from)} – {date(data.previousPeriod.to)}</span> : null}</div><span aria-live="polite" className="text-[11px] text-text-subtle">{loading ? text("Updating…", "Atualizando…") : `${text("Updated", "Atualizado")} ${new Date(data.generatedAt).toLocaleTimeString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { hour: "2-digit", minute: "2-digit" })}`}</span></div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map((metric) => <DashboardKpiCard compare={preferences.compare} data={data} key={metric.key} metric={metric} onInspect={setDetail} />)}</div>
      <div className="grid gap-3 rounded-panel border border-surface-border bg-surface-panel px-4 py-3 text-xs sm:grid-cols-2 xl:grid-cols-4"><Summary label={text("Average invoice", "Ticket médio faturado")} value={money(data.current.averageInvoice)} /><Summary label={text("Invoices / customers billed", "Cobranças / clientes faturados")} value={`${data.current.invoiceCount} / ${data.current.activeCustomers}`} /><Summary label={text("Quote decisions accepted", "Decisões de orçamento aceitas")} value={data.current.approvalRate === null ? text("No decisions", "Sem decisões") : `${data.current.approvalRate.toLocaleString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { maximumFractionDigits: 1 })}% (${data.current.quotesAccepted}/${data.current.quotesAccepted + data.current.quotesRejected})`} /><Summary label={text("Current balances as of", "Posição atual em")} value={`${date(data.asOf)} · UTC`} /></div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">{preferences.sections.filter((section) => section.visible).map((section) => <section className={`min-w-0 ${columns[section.size]}`} data-widget={section.id} key={section.id}><DashboardWidget data={data} id={section.id} onInspect={setDetail} /></section>)}</div>
      {!preferences.sections.some((section) => section.visible) ? <EmptyState action={<Button onClick={() => setCustomizing(true)}>{text("Choose widgets", "Escolher widgets")}</Button>} title={text("Choose your analysis widgets", "Escolha os widgets da sua análise")} /> : null}
      <p className="rounded-xl border border-surface-border bg-surface-panel p-4 text-xs leading-6 text-text-muted">{text("Period KPIs use business dates. Receivables, payables, order backlog and stock show the current position across all dates in the selected currency. Billed minus expenses is not net profit; scheduled commitments are not a bank balance.", "KPIs de período usam datas de negócio. Contas a receber/pagar, carteira de pedidos e estoque mostram a posição atual de todas as datas, na moeda selecionada. Faturamento menos despesas não é lucro líquido; compromissos previstos não são saldo bancário.")}</p>
    </div> : null}

    {customizing ? <Customize onChange={setPreferences} onClose={() => setCustomizing(false)} preferences={preferences} /> : null}
    {guide ? <Methodology onClose={() => setGuide(false)} /> : null}
    {detail && data ? <DashboardDetails data={data} key={JSON.stringify(detail)} onClose={() => setDetail(null)} target={detail} /> : null}
  </div>;
}
function Summary({ label, value }: { label: string; value: string }) { return <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1"><span className="text-text-muted">{label}</span><span className="font-semibold text-text-primary tabular-nums">{value}</span></div>; }
function Customize({ preferences, onChange, onClose }: { preferences: DashboardPreferences; onChange: (preferences: DashboardPreferences) => void; onClose: () => void }) {
  function move(index: number, direction: number) { const sections = [...preferences.sections]; [sections[index], sections[index + direction]] = [sections[index + direction]!, sections[index]!]; onChange({ ...preferences, sections }); }
  return <Overlay closeLabel={text("Close", "Fechar")} description={text("Choose visibility, width and order. Saved for your user and this company in this browser.", "Escolha visibilidade, largura e ordem. Salvo para seu usuário e esta empresa neste navegador.")} footer={<div className="flex flex-wrap justify-between gap-3"><Button onClick={() => onChange(defaultDashboardPreferences(preferences.view))}>{text("Restore view", "Restaurar visão")}</Button><Button onClick={onClose} variant="primary">{text("Done", "Concluir")}</Button></div>} onClose={onClose} open size="md" title={text("Customize dashboard", "Personalizar dashboard")}><div className="space-y-2">{preferences.sections.map((section, index) => <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-border p-3" key={section.id}><label className="flex min-w-0 cursor-pointer items-center gap-3 text-sm font-medium"><input checked={section.visible} className="accent-indigo-600" onChange={(event) => onChange({ ...preferences, sections: preferences.sections.map((entry) => entry.id === section.id ? { ...entry, visible: event.target.checked } : entry) })} type="checkbox" />{sectionName(section.id)}</label><div className="flex items-center gap-1"><Select aria-label={`${text("Width", "Largura")} · ${sectionName(section.id)}`} className="w-28 text-xs" onChange={(event) => onChange({ ...preferences, sections: preferences.sections.map((entry) => entry.id === section.id ? { ...entry, size: event.target.value as typeof entry.size } : entry) })} value={section.size}><option value="narrow">{text("Narrow", "Compacto")}</option><option value="half">{text("Half", "Metade")}</option><option value="wide">{text("Wide", "Largo")}</option><option value="full">{text("Full", "Total")}</option></Select><Button aria-label={`${text("Move up", "Mover para cima")} · ${sectionName(section.id)}`} disabled={index === 0} onClick={() => move(index, -1)} size="sm">↑</Button><Button aria-label={`${text("Move down", "Mover para baixo")} · ${sectionName(section.id)}`} disabled={index === preferences.sections.length - 1} onClick={() => move(index, 1)} size="sm">↓</Button></div></div>)}</div></Overlay>;
}
function Methodology({ onClose }: { onClose: () => void }) {
  const metrics = (["overview", "finance", "sales", "inventory"] as DashboardView[]).flatMap(dashboardKpis).filter((entry, index, rows) => rows.findIndex((other) => other.key === entry.key) === index);
  return <Overlay closeLabel={text("Close", "Fechar")} description={text("Understand the dates, scope and formulas before interpreting a change.", "Entenda as datas, o escopo e as fórmulas antes de interpretar uma variação.")} onClose={onClose} open size="lg" title={text("How to analyze this dashboard", "Como analisar este dashboard")}><div className="space-y-4"><Alert tone="info">{text("Period metrics compare against the immediately preceding window with the same number of days. Current-position metrics are not period-filtered. All amounts are filtered to one currency; there is no exchange-rate conversion.", "Indicadores do período comparam com a janela imediatamente anterior de igual duração. Indicadores de posição atual não são filtrados pelo período. Valores são filtrados por uma moeda; não há conversão cambial.")}</Alert><p className="text-sm leading-6 text-text-muted">{text("Business dates use UTC days. Invoice dates fall back to issue timestamp, then creation; expenses fall back to creation. Stock is measured at current catalog cost, not historical or average cost. Outgoing payment history is not yet a complete ledger, so expense totals are not presented as cash outflow.", "Datas de negócio usam dias UTC. Cobranças usam a data de emissão, com fallback para instante de emissão e criação; despesas usam criação como fallback. Estoque é medido ao custo atual do catálogo, não histórico/médio. O histórico de pagamentos de saída ainda não é um ledger completo, por isso despesas não são apresentadas como saída de caixa.")}</p><dl className="space-y-3">{metrics.map((metric) => <div className="rounded-xl border border-surface-border p-4" key={metric.key}><dt className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">{metric.label}<Badge>{metric.scope === "period" ? text("Period", "Período") : text("Current", "Atual")}</Badge></dt><dd className="mt-2 text-sm leading-6 text-text-muted">{metric.definition}</dd></div>)}</dl><p className="text-xs leading-6 text-text-muted">{text("Click a KPI with an arrow to inspect its source records. Export analysis downloads this exact snapshot, including filters, previous-period KPIs, current balances, trend data and rankings. Personal layouts are saved only in this browser, per user and company.", "Clique em um KPI com seta para consultar os registros de origem. Exportar análise baixa este snapshot com filtros, KPIs anteriores, saldos atuais, evolução e rankings. Layouts pessoais são salvos apenas neste navegador, por usuário e empresa.")}</p></div></Overlay>;
}
