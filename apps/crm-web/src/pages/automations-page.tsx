import { fetchJson, t } from "@scalyns/sdk";
import { Alert, Button, Overlay, PageHeader } from "@scalyns/ui";
import { useEffect, useMemo, useState } from "react";

import { HowToGuideButton } from "../components/how-to-guide";
import { automationsGuide } from "../guides";
import { crmText as text } from "../use-crm-locale";
import { ActionMenu, ConfirmDialog, EmptyPanel, KpiCard, SectionCard, formatDateTime, formatNumber } from "./email-marketing/shared";
import { summarizeSteps, triggerLabel, workflowTemplates, type WorkflowDefinition } from "./workflows/model";
import { WorkflowBuilder, type WorkflowDraft, type WorkflowOptions } from "./workflows/workflow-builder";

type FlowStatus = "active" | "archived" | "draft" | "paused";

interface AutomationFlow {
  archivedAt?: string | null;
  definition?: WorkflowDefinition | null;
  description?: string | null;
  engine?: "legacy" | "v2";
  id: string;
  name: string;
  status: FlowStatus;
  stats?: { lastRunAt: string | null; runCount: number };
  triggerType: string;
  version: number;
  updatedAt?: string;
}
interface AutomationRun {
  automationId?: string | null;
  automationName?: string | null;
  createdAt?: string;
  depth?: number;
  error?: string | null;
  eventType?: string;
  id: string;
  output?: Record<string, unknown>;
  status: string;
}
interface RunStep { attempt: number; completedAt?: string | null; effectStarted: boolean; errorCode?: string | null; id: string; output: Record<string, unknown>; startedAt: string; status: string; stepId: string; stepType: string }

const emptyOptions: WorkflowOptions = { aiRules: [], channels: [], emailAccounts: [], emailTemplates: [], marketingSequences: [], members: [], pipelines: [], slackConnections: [], stages: [] };

export function AutomationsPage(props: { permissions: string[]; workspaceId: string }) {
  const canManage = props.permissions.includes("automations.manage.workspace");
  const [automations, setAutomations] = useState<AutomationFlow[]>([]);
  const [recentRuns, setRecentRuns] = useState<AutomationRun[]>([]);
  const [options, setOptions] = useState<WorkflowOptions>(emptyOptions);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "paused" | "draft">("all");
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<{ flow: AutomationFlow | null; draft: WorkflowDraft } | null>(null);
  const [runsTarget, setRunsTarget] = useState<AutomationFlow | null>(null);
  const [flowRuns, setFlowRuns] = useState<AutomationRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runDetail, setRunDetail] = useState<{ run: AutomationRun; steps: RunStep[] } | null>(null);
  const [runDetailLoading, setRunDetailLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AutomationFlow | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { void loadAll(); }, [props.workspaceId]);
  useEffect(() => { if (!success) return; const timer = window.setTimeout(() => setSuccess(""), 4000); return () => window.clearTimeout(timer); }, [success]);

  async function apiGet<T>(path: string): Promise<T> {
    const response = await fetchJson(path, { workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessage(payload));
    return payload as T;
  }
  async function apiWrite<T>(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown): Promise<T> {
    const response = await fetchJson(path, { body, csrf: true, method, workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(errorMessage(payload));
    return payload as T;
  }
  async function loadAll() {
    setLoading(true); setError("");
    try {
      const [automationsResult, runsResult, optionsResult] = await Promise.all([apiGet<{ automations: AutomationFlow[] }>("/automations"), apiGet<{ runs: AutomationRun[] }>("/automation-runs?limit=20"), apiGet<WorkflowOptions>("/automations/options")]);
      setAutomations(automationsResult.automations ?? []); setRecentRuns(runsResult.runs ?? []); setOptions({ ...emptyOptions, ...optionsResult });
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setLoading(false); }
  }
  function startNew(template?: WorkflowDefinition, name?: string, description?: string) {
    const definition = template ?? { version: 2 as const, trigger: { type: "lead.moved" as const }, steps: [] };
    setEditor({ flow: null, draft: { name: name ?? "", description: description ?? "", status: "draft", definition } });
    setError("");
  }
  function startEdit(flow: AutomationFlow) {
    const definition = flow.definition ?? { version: 2 as const, trigger: { type: flow.triggerType === "manual" ? "manual" as const : flow.triggerType === "lead.created" ? "lead.created" as const : flow.triggerType === "lead.status_changed" ? "lead.status_changed" as const : flow.triggerType === "lead.field_changed" ? "lead.field_changed" as const : flow.triggerType === "activity.completed" ? "activity.completed" as const : flow.triggerType === "communication.inbound" ? "communication.inbound" as const : "lead.moved" as const }, steps: [] };
    setEditor({ flow, draft: { name: flow.name, description: flow.description ?? "", status: flow.status === "archived" ? "draft" : flow.status, definition } });
    setError("");
  }
  async function save(draft: WorkflowDraft, status: "active" | "draft") {
    if (!editor) return;
    setBusy(true); setError("");
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || undefined, definition: draft.definition, status };
      if (editor.flow) await apiWrite(`/automations/${editor.flow.id}`, "PATCH", { ...body, expectedVersion: editor.flow.version });
      else await apiWrite("/automations", "POST", body);
      setEditor(null); await loadAll(); setSuccess(status === "active" ? text("Workflow saved and activated.", "Workflow salvo e ativado.") : text("Workflow saved.", "Workflow salvo."));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setBusy(false); }
  }
  async function duplicate(flow: AutomationFlow) {
    setBusy(true);
    try {
      await apiWrite("/automations", "POST", { name: `${flow.name} (${text("copy", "cópia")})`, description: flow.description ?? undefined, definition: flow.definition ?? { version: 2, trigger: { type: "manual" }, steps: [] }, status: "draft" });
      await loadAll(); setSuccess(text("Workflow duplicated as a draft.", "Workflow duplicado como rascunho."));
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setBusy(false); }
  }
  async function toggleStatus(flow: AutomationFlow) {
    setBusy(true);
    try { await apiWrite(`/automations/${flow.id}/${flow.status === "active" ? "pause" : "activate"}`, "POST", {}); await loadAll(); setSuccess(flow.status === "active" ? text("Workflow paused.", "Workflow pausado.") : text("Workflow activated.", "Workflow ativado.")); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setBusy(false); }
  }
  async function remove(flow: AutomationFlow) {
    setBusy(true);
    try { await apiWrite(`/automations/${flow.id}`, "DELETE", {}); setDeleteTarget(null); await loadAll(); setSuccess(text("Workflow archived.", "Workflow arquivado.")); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setBusy(false); }
  }
  async function openRuns(flow: AutomationFlow) {
    setRunsTarget(flow); setRunsLoading(true); setFlowRuns([]); setRunDetail(null);
    try { setFlowRuns((await apiGet<{ runs: AutomationRun[] }>(`/automations/${flow.id}/runs`)).runs ?? []); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setRunsLoading(false); }
  }
  async function openRun(runId: string) {
    setRunDetailLoading(true); setRunDetail(null);
    try { setRunDetail(await apiGet<{ run: AutomationRun; steps: RunStep[] }>(`/automation-runs/${runId}`)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    finally { setRunDetailLoading(false); }
  }
  const filtered = useMemo(() => { const needle = search.trim().toLowerCase(); return automations.filter((flow) => (filter === "all" || flow.status === filter) && (!needle || `${flow.name} ${flow.description ?? ""}`.toLowerCase().includes(needle))); }, [automations, filter, search]);
  const counts = useMemo(() => ({ active: automations.filter((flow) => flow.status === "active").length, draft: automations.filter((flow) => flow.status === "draft").length, paused: automations.filter((flow) => flow.status === "paused").length }), [automations]);
  const totalRuns = automations.reduce((sum, flow) => sum + (flow.stats?.runCount ?? 0), 0);

  if (loading) return <div className="flex items-center justify-center py-20 text-sm text-text-muted">{t("common.loading")}</div>;
  if (editor) return <WorkflowBuilder busy={busy} draft={editor.draft} error={error} flowId={editor.flow?.id} options={options} workspaceId={props.workspaceId} onClose={() => setEditor(null)} onSave={(draft, status) => void save(draft, status)} />;

  return <div className="space-y-6">
    <PageHeader actions={<div className="flex flex-wrap items-center gap-2"><HowToGuideButton guide={automationsGuide} />{canManage ? <Button onClick={() => startNew()} variant="primary">+ {text("New workflow", "Novo workflow")}</Button> : null}</div>} description={text("React to CRM events with durable, observable workflows and a visual builder.", "Reaja a eventos do CRM com workflows duráveis, observáveis e um construtor visual.")} eyebrow={text("Workflows", "Workflows")} title={text("Workflows", "Workflows")} />
    {error ? <Alert tone="danger">{error}</Alert> : null}{success ? <Alert tone="success">{success}</Alert> : null}
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><KpiCard label={text("Workflows", "Workflows")} value={formatNumber(automations.length)} /><KpiCard label={text("Active", "Ativos")} tone="success" value={formatNumber(counts.active)} /><KpiCard label={text("Paused", "Pausados")} tone="warning" value={formatNumber(counts.paused)} /><KpiCard label={text("Total runs", "Execuções totais")} tone="info" value={formatNumber(totalRuns)} /></div>
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div className="flex flex-wrap gap-1.5">{([{ key: "all", label: text("All", "Todos") }, { key: "active", label: text("Active", "Ativos") }, { key: "paused", label: text("Paused", "Pausados") }, { key: "draft", label: text("Drafts", "Rascunhos") }] as Array<{ key: typeof filter; label: string }>).map((item) => <button className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${filter === item.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`} key={item.key} type="button" onClick={() => setFilter(item.key)}>{item.label}</button>)}</div><input className="h-9 w-full rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary outline-none focus:border-brand lg:w-72" placeholder={text("Search workflows...", "Buscar workflows...")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
    {automations.length === 0 ? <div className="space-y-5"><EmptyPanel action={canManage ? <Button onClick={() => startNew()} variant="primary">{text("Create workflow", "Criar workflow")}</Button> : undefined} description={text("Start from scratch or use a ready-made recipe below.", "Comece do zero ou use uma receita pronta abaixo.")} title={text("No workflows yet", "Nenhum workflow ainda")} /><TemplateGallery canManage={canManage} onUse={(template) => startNew(template.definition, template.name, template.description)} /></div> : <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map((flow) => <WorkflowCard canManage={canManage} flow={flow} key={flow.id} onDelete={() => setDeleteTarget(flow)} onDuplicate={() => void duplicate(flow)} onEdit={() => startEdit(flow)} onRuns={() => void openRuns(flow)} onToggle={() => void toggleStatus(flow)} />)}</div>
      {filtered.length === 0 ? <EmptyPanel description={text("Try a different search or status.", "Tente outra busca ou status.")} title={text("No workflows found", "Nenhum workflow encontrado")} /> : null}
      <TemplateGallery canManage={canManage} onUse={(template) => startNew(template.definition, template.name, template.description)} />
      <SectionCard description={text("Latest executions across all workflows.", "Últimas execuções de todos os workflows.")} title={text("Recent runs", "Execuções recentes")}>{recentRuns.length === 0 ? <p className="text-sm text-text-muted">{text("No runs recorded yet.", "Nenhuma execução registrada ainda.")}</p> : <div className="divide-y divide-surface-border">{recentRuns.slice(0, 10).map((run) => <RunRow key={run.id} run={run} onClick={() => void openRun(run.id)} />)}</div>}</SectionCard>
    </>}
    <Overlay footer={null} onClose={() => { setRunsTarget(null); setRunDetail(null); }} open={Boolean(runsTarget)} size="md" title={`${text("Runs", "Execuções")} — ${runsTarget?.name ?? ""}`}>
      {runsLoading ? <p className="text-sm text-text-muted">{t("common.loading")}</p> : flowRuns.length === 0 ? <p className="text-sm text-text-muted">{text("No runs for this workflow yet.", "Nenhuma execução para este workflow ainda.")}</p> : <div className="divide-y divide-surface-border">{flowRuns.map((run) => <RunRow key={run.id} run={run} onClick={() => void openRun(run.id)} />)}</div>}
      {runDetailLoading ? <p className="mt-4 text-sm text-text-muted">{text("Loading run steps…", "Carregando passos da execução…")}</p> : null}
      {runDetail ? <div className="mt-4 space-y-2 rounded-xl border border-surface-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{text("Run steps", "Passos da execução")}</h3><span className="text-xs text-text-muted">{runDetail.run.status} {runDetail.run.error ? `· ${runDetail.run.error}` : ""}</span></div>{runDetail.steps.map((step) => <div className="rounded-lg bg-surface-canvas p-2 text-xs" key={step.id}><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{step.stepType} · {step.stepId}</span><span className={step.status === "succeeded" ? "text-success" : step.status === "failed" ? "text-danger" : "text-text-muted"}>{step.status}{step.effectStarted ? ` · ${text("effect started", "efeito iniciado")}` : ""}</span></div>{step.errorCode ? <p className="mt-1 text-danger">{step.errorCode}</p> : null}<p className="mt-1 text-text-subtle">{formatDateTime(step.startedAt)}</p></div>)}</div> : null}
    </Overlay>
    <ConfirmDialog busy={busy} confirmLabel={text("Archive workflow", "Arquivar workflow")} description={text("The workflow stops running and disappears from the list. Run history is kept.", "O workflow deixa de rodar e desaparece da lista. O histórico é mantido.")} onClose={() => setDeleteTarget(null)} onConfirm={() => deleteTarget && void remove(deleteTarget)} open={Boolean(deleteTarget)} title={text("Archive workflow?", "Arquivar workflow?")} tone="danger" />
  </div>;
}

function WorkflowCard(props: { canManage: boolean; flow: AutomationFlow; onDelete: () => void; onDuplicate: () => void; onEdit: () => void; onRuns: () => void; onToggle: () => void }) {
  const definition = props.flow.definition;
  const actions = [{ label: text("View runs", "Ver execuções"), onSelect: props.onRuns }, ...(props.canManage ? [{ label: text("Edit", "Editar"), onSelect: props.onEdit }, { label: props.flow.status === "active" ? text("Pause", "Pausar") : text("Activate", "Ativar"), onSelect: props.onToggle }, { label: text("Duplicate", "Duplicar"), onSelect: props.onDuplicate }, { danger: true, label: text("Archive", "Arquivar"), onSelect: props.onDelete }] : [])];
  return <div className="flex h-full flex-col rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm transition hover:shadow-panel">
    <div className="flex items-start justify-between gap-2"><div className="min-w-0"><button className="truncate text-left text-sm font-semibold text-text-primary hover:text-brand" type="button" onClick={props.onEdit}>{props.flow.name}</button><p className="mt-1 line-clamp-2 text-xs leading-5 text-text-muted">{props.flow.description || text("No description", "Sem descrição")}</p></div><div className="flex items-center gap-1"><FlowStatusBadge status={props.flow.status} /><ActionMenu actions={actions} /></div></div>
    <div className="mt-3 space-y-1.5 text-xs text-text-muted"><div><span className="font-medium text-text-primary">{text("When", "Quando")}:</span> {definition ? triggerLabel(definition) : props.flow.triggerType}</div><div><span className="font-medium text-text-primary">{text("Then", "Então")}:</span> {definition ? summarizeSteps(definition) : "—"}</div></div>
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-[11px] text-text-subtle"><span>{formatNumber(props.flow.stats?.runCount)} {text("runs", "execuções")}</span><span>{props.flow.stats?.lastRunAt ? `${text("last", "última")}: ${formatDateTime(props.flow.stats.lastRunAt)}` : text("never run", "nunca executou")}</span></div>
  </div>;
}

function FlowStatusBadge(props: { status: string }) {
  const className = props.status === "active" ? "border-emerald-200 bg-success-soft text-success" : props.status === "paused" ? "border-amber-200 bg-warning-soft text-warning" : "border-surface-border bg-surface-canvas text-text-muted";
  const label = props.status === "active" ? text("Active", "Ativo") : props.status === "paused" ? text("Paused", "Pausado") : props.status === "draft" ? text("Draft", "Rascunho") : text("Archived", "Arquivado");
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${className}`}>{label}</span>;
}

function TemplateGallery(props: { canManage: boolean; onUse: (template: (typeof workflowTemplates)[number]) => void }) {
  return <SectionCard description={text("Ready-made recipes. Every template is saved as a draft and stays paused until you review and activate it.", "Receitas prontas. Todo template é salvo como rascunho e permanece pausado até você revisar e ativar.")} title={text("Start with a template", "Comece com um modelo")}><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{workflowTemplates.map((template) => <button className="rounded-xl border border-surface-border bg-surface-canvas p-4 text-left transition hover:-translate-y-0.5 hover:border-surface-border-strong hover:shadow-sm disabled:opacity-50" disabled={!props.canManage} key={template.id} type="button" onClick={() => props.onUse(template)}><div className="text-sm font-semibold text-text-primary">{template.name}</div><p className="mt-1 line-clamp-3 text-xs leading-5 text-text-muted">{template.description}</p><span className="mt-3 inline-block text-xs font-semibold text-brand">{text("Use template", "Usar modelo")} →</span></button>)}</div></SectionCard>;
}

function RunRow(props: { onClick?: () => void; run: AutomationRun }) {
  const actions = Array.isArray(props.run.output?.steps) ? props.run.output.steps as Array<Record<string, unknown>> : [];
  const tone = props.run.status === "succeeded" ? "text-success" : props.run.status === "failed" ? "text-danger" : "text-text-muted";
  return <button className="flex w-full flex-wrap items-center gap-2 py-2 text-left text-xs hover:bg-surface-canvas" onClick={props.onClick} type="button">
    <span className={`inline-block size-2 rounded-full ${props.run.status === "succeeded" ? "bg-success" : props.run.status === "failed" ? "bg-danger" : "bg-text-subtle"}`} aria-hidden="true" />
    <span className="min-w-0 flex-1 truncate font-medium text-text-primary">{props.run.automationName ?? text("Workflow", "Workflow")}</span>
    <span className={`text-[10px] font-semibold ${tone}`}>{props.run.status}</span>
    {actions.length ? <span className="text-text-muted">{actions.length} {text("step(s)", "passo(s)")}</span> : null}
    <span className="text-text-subtle">{props.run.createdAt ? formatDateTime(props.run.createdAt) : ""}</span>
    {props.run.error ? <span className="w-full truncate text-danger">{props.run.error}</span> : null}
  </button>;
}

function errorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload) return String((payload as { message?: unknown }).message);
  if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}
