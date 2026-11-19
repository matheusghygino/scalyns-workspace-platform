import { fetchJson } from "@scalyns/sdk";
import { Alert, Button, Overlay, PageHeader } from "@scalyns/ui";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { HowToGuideButton } from "../../components/how-to-guide";
import { dashboardGuide } from "../../guides";
import { crmText as text } from "../../use-crm-locale";
import { ReportsModal } from "./reports";
import { defaultFilterState, dashboardQuery, widgetSpan, type AnalyticsDataset, type DashboardFilterState, type DashboardPayload, type DashboardSummary, type DashboardWidget, type InsightItem } from "./types";
import { WidgetCard, WidgetModal, formatValue, metricFormat } from "./widgets";
import { AcquisitionAudit } from "./acquisition-audit";

const AUTO_REFRESH_MS = 60_000;
const LAST_DASHBOARD_KEY = "scalyns.crm.dashboard.last";

export function DashboardPage(props: { permissions: string[]; workspaceId: string }) {
  const canManageDashboards = props.permissions.includes("analytics.edit_dashboard");
  const [dashboards, setDashboards] = useState<DashboardSummary[]>([]);
  const [datasets, setDatasets] = useState<AnalyticsDataset[]>([]);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [filters, setFilters] = useState<DashboardFilterState>(defaultFilterState);
  const [comparePeriod, setComparePeriod] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [acquisitionAuditOpen, setAcquisitionAuditOpen] = useState(false);
  const [widgetModal, setWidgetModal] = useState<{ widget?: DashboardWidget } | null>(null);
  const [dashboardModal, setDashboardModal] = useState<{ mode: "create" | "rename"; dashboard?: DashboardSummary } | null>(null);
  const [dataTarget, setDataTarget] = useState<DashboardWidget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DashboardSummary | null>(null);
  const [dragId, setDragId] = useState("");
  const [busy, setBusy] = useState(false);
  const [sectionView, setSectionView] = useState("all");
  const timerRef = useRef<number | null>(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const compareRef = useRef(comparePeriod);
  compareRef.current = comparePeriod;

  const selectedDashboard = payload?.dashboard ?? dashboards.find((dashboard) => dashboard.id === currentDashboardId()) ?? null;
  const canEdit = Boolean(selectedDashboard?.canEdit);
  const activeWidgetDatasets = useMemo(() => datasets.filter((dataset) => dataset.status === "available" && dataset.metrics.length > 0), [datasets]);
  const filterQuery = useMemo(() => dashboardQuery(filters, { comparePeriod }), [comparePeriod, filters]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(""), 4000);
    return () => window.clearTimeout(timer);
  }, [success]);

  useEffect(() => { void bootstrap(); }, [props.workspaceId]);
  useEffect(() => {
    timerRef.current = window.setInterval(() => { void loadDashboard({ silent: true }); }, AUTO_REFRESH_MS);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId]);

  async function bootstrap() {
    setLoading(true);
    setError("");
    try {
      const [dashboardsResult, datasetsResult] = await Promise.all([
        apiGet<{ dashboards: DashboardSummary[] }>("/dashboards"),
        apiGet<{ datasets: AnalyticsDataset[] }>("/analytics/datasets"),
      ]);
      setDashboards(dashboardsResult.dashboards ?? []);
      setDatasets(datasetsResult.datasets ?? []);
      const stored = window.localStorage.getItem(LAST_DASHBOARD_KEY) ?? "";
      const initial = dashboardsResult.dashboards.find((dashboard) => dashboard.id === stored)
        ?? dashboardsResult.dashboards.find((dashboard) => dashboard.isDefault)
        ?? dashboardsResult.dashboards[0];
      const initialFilters = initial ? storedFilters(initial.id) : defaultFilters();
      setFilters(initialFilters);
      await loadDashboard({ dashboardId: initial?.id, filtersOverride: initialFilters });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not load the dashboard.", "Não foi possível carregar o dashboard."));
      setLoading(false);
    }
  }

  async function loadDashboard(options: { dashboardId?: string; filtersOverride?: DashboardFilterState; silent?: boolean } = {}) {
    if (!options.silent) setLoading(true);
    setError("");
    try {
      const dashboardId = options.dashboardId ?? payload?.dashboard.id ?? currentDashboardId();
      const query = dashboardQuery(options.filtersOverride ?? filtersRef.current, { comparePeriod: compareRef.current, dashboardId });
      const result = await apiGet<DashboardPayload>(`/dashboard?${query}`);
      setPayload(result);
      setDashboards(result.dashboards ?? []);
      if (result.dashboard) {
        window.localStorage.setItem(LAST_DASHBOARD_KEY, result.dashboard.id);
        saveFilters(result.dashboard.id, options.filtersOverride ?? filtersRef.current);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not load the dashboard.", "Não foi possível carregar o dashboard."));
    } finally {
      if (!options.silent) setLoading(false);
    }
  }

  async function switchDashboard(dashboardId: string) {
    const nextFilters = storedFilters(dashboardId);
    setFilters(nextFilters);
    setEditMode(false);
    await loadDashboard({ dashboardId, filtersOverride: nextFilters });
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (payload?.dashboard) saveFilters(payload.dashboard.id, filters);
    void loadDashboard();
  }

  async function createDashboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await apiPost<{ dashboard: DashboardSummary }>("/dashboards", {
        name: String(form.get("name") ?? "").trim(),
        template: String(form.get("template") ?? "sales"),
        visibility: String(form.get("visibility") ?? "personal"),
      });
      setDashboardModal(null);
      setSuccess(text("Dashboard created.", "Painel criado."));
      await bootstrap();
      await loadDashboard({ dashboardId: result.dashboard.id, filtersOverride: storedFilters(result.dashboard.id) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not create the dashboard.", "Não foi possível criar o painel."));
    } finally {
      setBusy(false);
    }
  }

  async function renameDashboard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dashboardModal?.dashboard) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await apiPatch(`/dashboards/${dashboardModal.dashboard.id}`, { name: String(form.get("name") ?? "").trim() });
      setDashboardModal(null);
      setSuccess(text("Dashboard renamed.", "Painel renomeado."));
      await loadDashboard();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not rename the dashboard.", "Não foi possível renomear o painel."));
    } finally {
      setBusy(false);
    }
  }

  async function setDefaultDashboard() {
    if (!payload?.dashboard) return;
    setBusy(true);
    try {
      await apiPatch(`/dashboards/${payload.dashboard.id}`, { isDefault: true });
      setSuccess(text("Dashboard set as the workspace default.", "Painel definido como padrão do workspace."));
      await loadDashboard();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not update the dashboard.", "Não foi possível atualizar o painel."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteDashboard(dashboard: DashboardSummary) {
    setBusy(true);
    try {
      await fetchJson(`/dashboards/${dashboard.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      setDeleteTarget(null);
      setSuccess(text("Dashboard deleted.", "Painel excluído."));
      window.localStorage.removeItem(LAST_DASHBOARD_KEY);
      await bootstrap();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not delete the dashboard.", "Não foi possível excluir o painel."));
    } finally {
      setBusy(false);
    }
  }

  async function resetLayout() {
    if (!payload?.dashboard) return;
    if (!window.confirm(text("Restore the default widget layout? Current widgets will be replaced.", "Restaurar o layout padrão? Os widgets atuais serão substituídos."))) return;
    setBusy(true);
    try {
      await apiPost("/dashboard/reset", { dashboardId: payload.dashboard.id });
      setSuccess(text("Default layout restored.", "Layout padrão restaurado."));
      await loadDashboard();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not reset the dashboard.", "Não foi possível restaurar o painel."));
    } finally {
      setBusy(false);
    }
  }

  async function submitWidget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!payload?.dashboard) return;
    const form = new FormData(event.currentTarget);
    const datasetKey = String(form.get("datasetKey") ?? "");
    const metricKey = String(form.get("metricKey") ?? "");
    const body = {
      config: { dimensions: [], timeGrain: String(form.get("timeGrain") ?? "month") },
      dashboardId: payload.dashboard.id,
      datasetKey,
      metricKey,
      size: { cols: Number(String(form.get("cols") ?? 3)), rows: 1 },
      title: String(form.get("title") ?? "").trim(),
      type: String(form.get("type") ?? "kpi"),
    };
    setBusy(true);
    try {
      if (widgetModal?.widget) await apiPatch(`/dashboard/widgets/${widgetModal.widget.id}`, body);
      else await apiPost("/dashboard/widgets", body);
      setWidgetModal(null);
      await loadDashboard({ silent: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not save the widget.", "Não foi possível salvar o widget."));
    } finally {
      setBusy(false);
    }
  }

  async function removeWidget(widget: DashboardWidget) {
    if (!window.confirm(text("Remove this widget?", "Remover este widget?"))) return;
    try {
      await fetchJson(`/dashboard/widgets/${widget.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      await loadDashboard({ silent: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not remove the widget.", "Não foi possível remover o widget."));
    }
  }

  async function resizeWidget(widget: DashboardWidget, cols: number) {
    setPayload((current) => current ? { ...current, widgets: current.widgets.map((item) => item.id === widget.id ? { ...item, size: { ...item.size, cols } } : item) } : current);
    try {
      await apiPatch(`/dashboard/widgets/${widget.id}`, { size: { cols, rows: 1 } });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not resize the widget.", "Não foi possível redimensionar o widget."));
    }
  }

  async function dropWidget(targetId: string) {
    if (!dragId || dragId === targetId || !payload) return;
    const widgets = [...payload.widgets];
    const fromIndex = widgets.findIndex((widget) => widget.id === dragId);
    const toIndex = widgets.findIndex((widget) => widget.id === targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    const [moved] = widgets.splice(fromIndex, 1);
    if (!moved) return;
    widgets.splice(toIndex, 0, moved);
    setPayload({ ...payload, widgets });
    setDragId("");
    try {
      await Promise.all(widgets.map((widget, index) => apiPatch(`/dashboard/widgets/${widget.id}`, { position: { order: index } })));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not reorder widgets.", "Não foi possível reordenar os widgets."));
    }
  }

  async function apiGet<T>(path: string): Promise<T> {
    const response = await fetchJson(path, { workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessage(payload));
    return payload as T;
  }
  async function apiPost<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchJson(path, { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessage(payload));
    return payload as T;
  }
  async function apiPatch<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchJson(path, { body, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessage(payload));
    return payload as T;
  }

  if (loading && !payload) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-panel bg-surface-panel-muted" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => <div className="h-28 animate-pulse rounded-2xl bg-surface-panel-muted" key={index} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <HowToGuideButton guide={dashboardGuide} />
            <Button disabled={!payload?.widgets.length} onClick={() => setReportsOpen(true)}>{text("Generate report", "Gerar relatório")}</Button>
            <Button onClick={() => setDashboardModal({ mode: "create" })} variant="primary">+ {text("New dashboard", "Novo painel")}</Button>
          </div>
        )}
        description={text("Sales, operations and marketing indicators with explainable numbers and exportable reports.", "Indicadores de vendas, operação e marketing com números explicáveis e relatórios exportáveis.")}
        eyebrow={text("Analytics", "Análise de dados")}
        title={text("Dashboards", "Painéis")}
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-surface-border bg-surface-panel p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <select className="h-9 min-w-52 rounded-lg border border-surface-border bg-surface-panel px-3 text-sm font-medium text-text-primary" value={payload?.dashboard.id ?? ""} onChange={(event) => void switchDashboard(event.target.value)}>
            {dashboards.map((dashboard) => <option key={dashboard.id} value={dashboard.id}>{dashboard.name}{dashboard.isDefault ? ` · ${text("default", "padrão")}` : ""}{dashboard.visibility === "personal" ? ` · ${text("personal", "pessoal")}` : ""}</option>)}
          </select>
          {selectedDashboard?.visibility === "personal" ? <span className="rounded-full border border-surface-border bg-surface-canvas px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">{text("Personal", "Pessoal")}</span> : null}
          {selectedDashboard?.isDefault ? <span className="rounded-full border border-emerald-200 bg-success-soft px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-success">{text("Default", "Padrão")}</span> : null}
          {canEdit ? (
            <>
              <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text-primary" type="button" onClick={() => setDashboardModal({ dashboard: selectedDashboard ?? undefined, mode: "rename" })}>{text("Rename", "Renomear")}</button>
              {canManageDashboards && selectedDashboard?.visibility === "workspace" && !selectedDashboard.isDefault ? (
                <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text-primary" type="button" onClick={() => void setDefaultDashboard()}>{text("Set as default", "Definir como padrão")}</button>
              ) : null}
              <button className="rounded-lg border border-surface-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text-primary" type="button" onClick={() => void resetLayout()}>{text("Restore layout", "Restaurar layout")}</button>
              {!selectedDashboard?.isDefault ? <button className="rounded-lg border border-danger px-2.5 py-1.5 text-xs text-danger" type="button" onClick={() => selectedDashboard && setDeleteTarget(selectedDashboard)}>{text("Delete", "Excluir")}</button> : null}
              <button className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${editMode ? "border-transparent bg-action text-white" : "border-surface-border text-text-primary"}`} type="button" onClick={() => setEditMode((value) => !value)}>{editMode ? text("Done editing", "Concluir edição") : text("Customize", "Personalizar")}</button>
            </>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          {payload?.lastRefreshedAt ? <span>{text("Updated", "Atualizado")} {new Date(payload.lastRefreshedAt).toLocaleTimeString()}</span> : null}
          <button className="rounded-lg border border-surface-border px-3 py-1.5 text-text-primary" type="button" onClick={() => void loadDashboard()}>{text("Refresh", "Atualizar")}</button>
        </div>
      </div>

      <form className="grid gap-2 rounded-2xl border border-surface-border bg-surface-panel p-3 shadow-sm md:grid-cols-2 xl:grid-cols-7" onSubmit={applyFilters}>
        <label className="block text-xs font-medium text-text-primary">
          {text("From", "De")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("To", "Até")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Pipeline", "Pipeline")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" value={filters.pipelineId} onChange={(event) => setFilters({ ...filters, pipelineId: event.target.value })}>
            <option value="">{text("All", "Todos")}</option>
            {(payload?.filters.pipelines ?? []).map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Owner", "Responsável")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" value={filters.ownerMembershipId} onChange={(event) => setFilters({ ...filters, ownerMembershipId: event.target.value })}>
            <option value="">{text("All", "Todos")}</option>
            {(payload?.filters.owners ?? []).map((owner) => <option key={owner.id} value={owner.id}>{owner.name || owner.email || owner.id}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Source", "Origem")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" value={filters.source} onChange={(event) => setFilters({ ...filters, source: event.target.value })}>
            <option value="">{text("All", "Todas")}</option>
            {(payload?.filters.sources ?? []).map((source) => <option key={source} value={source}>{source}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {text("Tag", "Tag")}
          <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs" value={filters.tag} onChange={(event) => setFilters({ ...filters, tag: event.target.value })}>
            <option value="">{text("All", "Todas")}</option>
            {[...(payload?.filters.leadTags ?? []).map((item) => item.tag), ...(payload?.filters.contactTags ?? []).map((item) => item.tag)].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button className="rounded-lg bg-action px-3 py-1.5 text-xs font-semibold text-white" type="submit">{text("Apply", "Aplicar")}</button>
          <button className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-primary" type="button" onClick={() => { const fresh = defaultFilters(); setFilters(fresh); if (payload?.dashboard) saveFilters(payload.dashboard.id, fresh); setTimeout(() => void loadDashboard({ filtersOverride: fresh }), 0); }}>{text("Clear", "Limpar")}</button>
          <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-text-primary">
            <input checked={comparePeriod} type="checkbox" onChange={(event) => { setComparePeriod(event.target.checked); setTimeout(() => void loadDashboard(), 0); }} />
            {text("Compare previous", "Comparar anterior")}
          </label>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
        <label>{text("Business timezone", "Fuso dos indicadores")} <select className="rounded-lg border border-surface-border bg-surface-panel px-2 py-1" value={filters.timezone ?? "America/New_York"} onChange={(event) => setFilters({ ...filters, timezone: event.target.value })}>{["America/New_York", "America/Sao_Paulo", "America/Chicago", "America/Los_Angeles", "UTC"].map((zone) => <option key={zone}>{zone}</option>)}</select></label>
        <Button size="sm" onClick={() => setAcquisitionAuditOpen(true)}>{text("Check lead count", "Conferir contagem de leads")}</Button>
        <span>{text("New leads = unique customer cycles; wins = first completed cleaning.", "Novos leads = ciclos únicos de clientes; ganhos = primeira limpeza concluída.")}</span>
      </div>

      <InsightsCard items={payload?.insights.items ?? []} />

      {!payload?.widgets.length ? (
        <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-10 text-center">
          <p className="text-sm font-semibold text-text-primary">{text("No widgets in this dashboard", "Nenhum widget neste painel")}</p>
          <p className="mt-1 text-sm text-text-muted">{text("Add indicators or restore the default layout.", "Adicione indicadores ou restaure o layout padrão.")}</p>
          {canEdit ? <div className="mt-4 flex justify-center gap-2"><Button onClick={() => setWidgetModal({})} variant="primary">{text("Add widget", "Adicionar widget")}</Button><Button onClick={() => void resetLayout()}>{text("Restore layout", "Restaurar layout")}</Button></div> : null}
        </div>
      ) : (
        <div className="space-y-6">
          <nav className="flex flex-wrap gap-2" aria-label={text("Dashboard sections", "Áreas do Dashboard")}>{[{ key: "all", label: text("Overview", "Visão geral") }, { key: "commercial", label: text("Sales", "Comercial") }, { key: "customers", label: text("Customers & services", "Clientes e serviços") }, { key: "marketing", label: text("Campaigns & acquisition", "Campanhas e aquisição") }].map((section) => <Button key={section.key} size="sm" variant={sectionView === section.key ? "primary" : "ghost"} onClick={() => setSectionView(section.key)}>{section.label}</Button>)}</nav>
          {(editMode ? ["layout"] : ["commercial", "customers", "marketing"].filter((key) => sectionView === "all" || sectionView === key)).map((section) => <section className="space-y-3" key={section}>
          {section !== "layout" ? <header><h2 className="text-lg font-semibold">{section === "commercial" ? text("Sales performance", "Desempenho comercial") : section === "customers" ? text("Customer portfolio and service delivery", "Carteira de clientes e serviços") : text("Campaigns and acquisition", "Campanhas e aquisição")}</h2><p className="mt-1 text-xs leading-5 text-text-muted">{section === "commercial" ? text("Unique commercial opportunities and original sale values/dates.", "Oportunidades comerciais únicas, com valor e data da venda de origem.") : section === "customers" ? text("Current portfolio, service history and 30-day repeat cohorts with complete observation.", "Carteira atual, histórico de serviços e repetição em coortes com 30 dias completos de observação.") : text("Acquisition and Google Ads performance. Campaign revenue requires explicit attribution links.", "Aquisição e desempenho do Google Ads. Receita por campanha depende de vínculos de atribuição.")}</p></header> : null}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-6 [@media(min-width:1800px)]:grid-cols-12">
          {payload.widgets.filter((widget) => section === "layout" || dashboardSection(widget) === section).map((widget) => (
            <div className={widgetSpan(widget.size.cols)} key={widget.id}>
              <WidgetCard
                dragging={dragId === widget.id}
                editMode={editMode && canEdit}
                format={metricFormat(datasets, widget)}
                onData={() => setDataTarget(widget)}
                onDragEnd={() => setDragId("")}
                onDragStart={() => setDragId(widget.id)}
                onDrop={() => void dropWidget(widget.id)}
                onEdit={() => setWidgetModal({ widget })}
                onRemove={() => void removeWidget(widget)}
                onResize={(cols) => void resizeWidget(widget, cols)}
                widget={widget}
              />
            </div>
          ))}
          </div></section>)}
          {editMode && canEdit ? (
            <button className="flex min-h-32 items-center justify-center rounded-2xl border border-dashed border-surface-border bg-surface-canvas text-sm font-medium text-text-muted transition hover:border-surface-border-strong hover:text-text-primary xl:col-span-2 [@media(min-width:1800px)]:col-span-3" type="button" onClick={() => setWidgetModal({})}>
              + {text("Add widget", "Adicionar widget")}
            </button>
          ) : null}
        </div>
      )}

      <p className="text-[11px] leading-5 text-text-subtle">
        {text("Monetary indicators are grouped by currency and never summed across currencies. Open deals and overdue activities represent the current stock, not the selected period.", "Indicadores monetários são agrupados por moeda e nunca somados entre moedas. Negócios abertos e atividades em atraso representam o saldo atual, não o período selecionado.")}
      </p>

      {reportsOpen ? <ReportsModal filterQuery={filterQuery} onClose={() => setReportsOpen(false)} open workspaceId={props.workspaceId} /> : null}
      {acquisitionAuditOpen ? <AcquisitionAudit filterQuery={filterQuery} onClose={() => setAcquisitionAuditOpen(false)} workspaceId={props.workspaceId} /> : null}
      {widgetModal ? <WidgetModal datasets={activeWidgetDatasets} onClose={() => setWidgetModal(null)} onSubmit={submitWidget} widget={widgetModal.widget} /> : null}
      {dashboardModal ? (
        <Overlay footer={null} onClose={() => setDashboardModal(null)} open size="sm" title={dashboardModal.mode === "create" ? text("New dashboard", "Novo painel") : text("Rename dashboard", "Renomear painel")}>
          <form className="space-y-3" onSubmit={dashboardModal.mode === "create" ? createDashboard : renameDashboard}>
            <label className="block text-xs font-medium text-text-primary">
              {text("Name", "Nome")}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={dashboardModal.dashboard?.name ?? ""} name="name" required />
            </label>
            {dashboardModal.mode === "create" ? (
              <>
                <label className="block text-xs font-medium text-text-primary">
                  {text("Template", "Modelo")}
                  <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" name="template">
                    <option value="sales">{text("Sales and conversion", "Vendas e conversão")}</option>
                    <option value="operations">{text("Operations and productivity", "Operação e produtividade")}</option>
                    <option value="minimal">{text("Minimal", "Mínimo")}</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-text-primary">
                  {text("Visibility", "Visibilidade")}
                  <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" name="visibility">
                    <option value="personal">{text("Personal (only me)", "Pessoal (somente eu)")}</option>
                    {canManageDashboards ? <option value="workspace">{text("Shared with the workspace", "Compartilhado com o workspace")}</option> : null}
                  </select>
                </label>
              </>
            ) : null}
            <button className="w-full rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="submit">{busy ? text("Saving...", "Salvando...") : text("Save", "Salvar")}</button>
          </form>
        </Overlay>
      ) : null}
      {dataTarget ? (
        <Overlay footer={null} onClose={() => setDataTarget(null)} open size="lg" title={`${dataTarget.title} — ${text("data", "dados")}`}>
          <WidgetDataTable format={metricFormat(datasets, dataTarget)} widget={dataTarget} />
        </Overlay>
      ) : null}
      {deleteTarget ? (
        <Overlay footer={(
          <div className="flex justify-end gap-2">
            <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary" type="button" onClick={() => setDeleteTarget(null)}>{text("Cancel", "Cancelar")}</button>
            <button className="rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="button" onClick={() => void deleteDashboard(deleteTarget)}>{text("Delete", "Excluir")}</button>
          </div>
        )} onClose={() => setDeleteTarget(null)} open size="sm" title={text("Delete dashboard?", "Excluir painel?")}>
          <p className="text-sm text-text-muted">{text("The dashboard and its widgets will be removed. This cannot be undone.", "O painel e seus widgets serão removidos. Esta ação não pode ser desfeita.")}</p>
        </Overlay>
      ) : null}
    </div>
  );
}

function dashboardSection(widget: DashboardWidget) {
  if (typeof widget.config.section === "string") return widget.config.section;
  if (["customer_portfolio", "service_operations", "activities_summary"].includes(widget.datasetKey)) return "customers";
  if (widget.datasetKey === "acquisition_funnel" || widget.datasetKey.startsWith("google_ads")) return "marketing";
  return "commercial";
}

function InsightsCard(props: { items: InsightItem[] }) {
  if (!props.items.length) return null;
  return (
    <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{text("Points of attention", "Pontos de atenção")}</h3>
        <span className="text-[11px] text-text-subtle">{text("based on the current filters", "com base nos filtros atuais")}</span>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {props.items.map((item) => (
          <div className={`rounded-xl border p-3 ${item.severity === "danger" ? "border-red-200 bg-danger-soft" : item.severity === "warning" ? "border-amber-200 bg-warning-soft" : item.severity === "success" ? "border-emerald-200 bg-success-soft" : "border-surface-border bg-surface-canvas"}`} key={item.key}>
            <div className={`text-xs font-semibold ${item.severity === "danger" ? "text-danger" : item.severity === "warning" ? "text-warning" : item.severity === "success" ? "text-success" : "text-text-primary"}`}>{insightLabel(item)}</div>
            <div className="mt-1 text-xs text-text-muted">{insightDetail(item)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function insightLabel(item: InsightItem) {
  if (item.key === "stale_leads") return text("Stale open leads", "Leads abertos sem atualização");
  if (item.key === "overdue_activities") return text("Overdue activities", "Atividades em atraso");
  if (item.key === "win_rate_down") return text("Win rate dropped", "Taxa de ganho caiu");
  if (item.key === "win_rate_up") return text("Win rate improved", "Taxa de ganho melhorou");
  if (item.key === "top_lost_reason") return text("Main lost reason", "Principal motivo de perda");
  if (item.key === "low_conversion_source") return text("Low conversion source", "Origem com baixa conversão");
  return item.key;
}

function insightDetail(item: InsightItem) {
  if (item.key === "stale_leads") return `${formatValue(Number(item.value ?? 0), "number")} ${text("leads without updates for 14+ days", "leads sem atualização há 14+ dias")}`;
  if (item.key === "overdue_activities") return `${formatValue(Number(item.value ?? 0), "number")} ${text("activities past due", "atividades vencidas")}`;
  if (item.key === "win_rate_down" || item.key === "win_rate_up") return `${formatValue(Number(item.value ?? 0), "percentage")} ${text("now vs", "agora vs")} ${formatValue(Number(item.previous ?? 0), "percentage")} ${text("before", "antes")}`;
  if (item.key === "top_lost_reason") return `${item.label} · ${formatValue(Number(item.value ?? 0), "number")} ${text("lost deals", "negócios perdidos")}`;
  if (item.key === "low_conversion_source") return `${item.label} · ${formatValue(Number(item.value ?? 0), "percentage")} (${formatValue(Number(item.closed ?? 0), "number")} ${text("closed", "encerrados")})`;
  return String(item.value ?? "");
}

function WidgetDataTable(props: { format: string; widget: DashboardWidget }) {
  const rows = props.widget.data?.rows ?? [];
  if (!rows.length) return <p className="text-sm text-text-muted">{text("No data for this widget and filter set.", "Sem dados para este widget e filtros.")}</p>;
  const keys = Object.keys(rows[0] ?? {});
  return (
    <div className="max-h-[60vh] overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-[11px] uppercase tracking-wide text-text-muted"><tr>{keys.map((key) => <th className="py-2 pr-3 font-semibold" key={key}>{key}</th>)}</tr></thead>
        <tbody className="divide-y divide-surface-border">
          {rows.map((row, index) => (
            <tr key={index}>{keys.map((key) => <td className="py-1.5 pr-3 text-text-primary" key={key}>{key === "value" ? formatValue(Number(row[key] ?? 0), props.format, typeof row.currency === "string" ? row.currency : undefined) : String(row[key] ?? "")}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function defaultFilters() {
  return defaultFilterState();
}

function storedFilters(dashboardId: string) {
  try {
    const raw = window.localStorage.getItem(`scalyns.crm.dashboard.filters.${dashboardId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DashboardFilterState>;
      return { ...defaultFilters(), ...parsed };
    }
  } catch { /* ignore */ }
  return defaultFilters();
}

function saveFilters(dashboardId: string, filters: DashboardFilterState) {
  try { window.localStorage.setItem(`scalyns.crm.dashboard.filters.${dashboardId}`, JSON.stringify(filters)); } catch { /* ignore */ }
}

function currentDashboardId() {
  return window.localStorage.getItem(LAST_DASHBOARD_KEY) ?? "";
}

function errorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload) return String((payload as { message?: unknown }).message);
  if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error);
  return text("Request failed.", "Falha na requisição.");
}
