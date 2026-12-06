import { Alert, Badge, Button, Card, Field, Input, Overlay, PageHeader, Select, Textarea } from "@scalyns/ui";
import { useEffect, useMemo, useState } from "react";

import { crmGet, crmWrite } from "../../components/crm-scope";
import { crmText as text } from "../../use-crm-locale";
import type { EmailAccount, EmailTemplate } from "./types";

interface SequenceStep { dayOffset: number; enabled: boolean; id?: string; stepNo: number; templateId: string; utmCampaign?: string | null; utmContent?: string | null }
interface SequenceRecord {
  archivedAt?: string | null;
  dailyLimit: number;
  description?: string | null;
  eligibilityPipelineId: string | null;
  eligibilityStageId: string | null;
  emailAccountId: string | null;
  entryWaitDays: number;
  id: string;
  initialDailyLimit: number;
  landingUrl?: string | null;
  name: string;
  operationStartedAt?: string | null;
  rampUpDays: number;
  sendHour: number;
  sendMinute: number;
  status: string;
  steps?: SequenceStep[];
  timezone: string;
  version: number;
}
interface SequenceDetail extends SequenceRecord {
  enrollments: Array<{ contactId: string; eligibleAt: string; enteredAt: string; exitReason?: string | null; id: string; leadId: string; state: string }>;
  events: Array<{ id: string; occurredAt: string; type: string }>;
  metrics?: { deliveries?: Record<string, number>; enrollments?: Record<string, number> };
  steps: SequenceStep[];
}
interface Pipeline { id: string; name: string }
interface Stage { id: string; name: string; order: number; pipelineId: string; type: string }
interface Delivery { errorCode?: string | null; errorMessage?: string | null; id: string; scheduledAt: string; sentAt?: string | null; status: string; stepNo: number }
interface SequenceForm {
  dailyLimit: number;
  description: string;
  emailAccountId: string;
  eligibilityPipelineId: string;
  eligibilityStageId: string;
  entryWaitDays: number;
  initialDailyLimit: number;
  landingUrl: string;
  name: string;
  rampUpDays: number;
  sendHour: number;
  sendMinute: number;
  steps: SequenceStep[];
  timezone: string;
}

const emptyForm: SequenceForm = {
  dailyLimit: 50,
  description: "",
  emailAccountId: "",
  eligibilityPipelineId: "",
  eligibilityStageId: "",
  entryWaitDays: 60,
  initialDailyLimit: 20,
  landingUrl: "",
  name: "",
  rampUpDays: 7,
  sendHour: 9,
  sendMinute: 0,
  steps: [{ dayOffset: 0, enabled: true, stepNo: 1, templateId: "" }, { dayOffset: 7, enabled: true, stepNo: 2, templateId: "" }, { dayOffset: 14, enabled: true, stepNo: 3, templateId: "" }],
  timezone: "America/New_York",
};

function statusTone(status: string): "success" | "warning" | "danger" | "neutral" {
  return status === "active" ? "success" : status === "paused" ? "warning" : status === "archived" ? "danger" : "neutral";
}

export function EmailSequences(props: { accounts: EmailAccount[]; canManage: boolean; canSend: boolean; templates: EmailTemplate[]; workspaceId: string }) {
  const [sequences, setSequences] = useState<SequenceRecord[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<SequenceDetail | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [preview, setPreview] = useState<Array<{ eligible: boolean; email: string | null; enrollmentId: string; reason: string | null }>>([]);
  const [form, setForm] = useState<SequenceForm | null>(null);
  const [importText, setImportText] = useState("");
  const [importDryRun, setImportDryRun] = useState(true);
  const [importResult, setImportResult] = useState<Array<{ eligible: boolean; leadId: string; reason: string | null }>>([]);
  const [bulkSourcePipelineId, setBulkSourcePipelineId] = useState("");
  const [bulkSourceStageId, setBulkSourceStageId] = useState("");
  const [bulkTargetPipelineId, setBulkTargetPipelineId] = useState("");
  const [bulkTargetStageId, setBulkTargetStageId] = useState("");
  const [bulkSourceStages, setBulkSourceStages] = useState<Stage[]>([]);
  const [bulkTargetStages, setBulkTargetStages] = useState<Stage[]>([]);
  const [bulkDryRun, setBulkDryRun] = useState(true);
  const [bulkResult, setBulkResult] = useState<{ candidates?: Array<{ daysInSourceStage: number; leadId: string; title: string }>; dryRun: boolean; enrolled?: number; moved?: number; results?: Array<{ enrolled: boolean; leadId: string; moved: boolean; reason: string | null }>; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const marketingAccounts = useMemo(() => props.accounts.filter((account) => account.type === "marketing"), [props.accounts]);
  const selectedPipelineStages = useMemo(() => stages.filter((stage) => stage.pipelineId === form?.eligibilityPipelineId).sort((a, b) => a.order - b.order), [form?.eligibilityPipelineId, stages]);

  async function loadSequences() {
    const result = await crmGet<{ sequences: SequenceRecord[] }>("/marketing/sequences?limit=100", props.workspaceId);
    setSequences(result.sequences ?? []);
  }
  async function loadPipelines() {
    const result = await crmGet<{ pipelines: Pipeline[] }>("/pipelines", props.workspaceId);
    setPipelines(result.pipelines ?? []);
  }
  async function loadStages(pipelineId: string) {
    if (!pipelineId) { setStages([]); return; }
    const result = await crmGet<{ stages: Stage[] }>(`/pipelines/${pipelineId}/stages`, props.workspaceId);
    setStages(result.stages ?? []);
  }
  async function loadBulkStages(pipelineId: string, target: "source" | "target") {
    if (!pipelineId) {
      if (target === "source") setBulkSourceStages([]); else setBulkTargetStages([]);
      return;
    }
    const result = await crmGet<{ stages: Stage[] }>(`/pipelines/${pipelineId}/stages`, props.workspaceId);
    if (target === "source") setBulkSourceStages(result.stages ?? []); else setBulkTargetStages(result.stages ?? []);
  }
  async function loadDetail(id: string) {
    if (!id) { setDetail(null); setDeliveries([]); setPreview([]); return; }
    const [sequence, deliveryResult] = await Promise.all([
      crmGet<{ sequence: SequenceDetail }>(`/marketing/sequences/${id}`, props.workspaceId),
      crmGet<{ deliveries: Delivery[] }>(`/marketing/sequences/${id}/deliveries?limit=100`, props.workspaceId),
    ]);
    setDetail(sequence.sequence);
    setDeliveries(deliveryResult.deliveries ?? []);
    if (sequence.sequence.eligibilityPipelineId) await loadStages(sequence.sequence.eligibilityPipelineId);
  }
  async function refresh() {
    setError("");
    try { await Promise.all([loadSequences(), loadPipelines()]); if (selectedId) await loadDetail(selectedId); }
    catch (caught) { setError(caught instanceof Error ? caught.message : text("Could not load sequences.", "Não foi possível carregar as sequências.")); }
  }
  useEffect(() => { void refresh(); }, [props.workspaceId]);
  useEffect(() => { if (selectedId) void loadDetail(selectedId).catch((caught) => setError(caught instanceof Error ? caught.message : "error")); }, [selectedId]);

  function startNew() {
    setSelectedId("");
    setDetail(null);
    setForm({ ...emptyForm, emailAccountId: marketingAccounts[0]?.id ?? "", steps: emptyForm.steps.map((step) => ({ ...step })) });
    setSuccess("");
    setError("");
    if (!pipelines.length) void loadPipelines();
  }
  function startEdit(sequence: SequenceDetail) {
    setForm({
      dailyLimit: sequence.dailyLimit,
      description: sequence.description ?? "",
      emailAccountId: sequence.emailAccountId ?? "",
      eligibilityPipelineId: sequence.eligibilityPipelineId ?? "",
      eligibilityStageId: sequence.eligibilityStageId ?? "",
      entryWaitDays: sequence.entryWaitDays,
      initialDailyLimit: sequence.initialDailyLimit,
      landingUrl: sequence.landingUrl ?? "",
      name: sequence.name,
      rampUpDays: sequence.rampUpDays,
      sendHour: sequence.sendHour,
      sendMinute: sequence.sendMinute,
      steps: sequence.steps.map((step) => ({ ...step })),
      timezone: sequence.timezone,
    });
    setSelectedId(sequence.id);
    if (sequence.eligibilityPipelineId) void loadStages(sequence.eligibilityPipelineId);
  }
  function updateStep(index: number, patch: Partial<SequenceStep>) {
    if (!form) return;
    setForm({ ...form, steps: form.steps.map((step, position) => position === index ? { ...step, ...patch } : step) });
  }
  function addStep() {
    if (!form) return;
    const stepNo = Math.max(0, ...form.steps.map((step) => step.stepNo)) + 1;
    const lastOffset = Math.max(0, ...form.steps.map((step) => step.dayOffset));
    setForm({ ...form, steps: [...form.steps, { dayOffset: lastOffset + 7, enabled: true, stepNo, templateId: "" }] });
  }
  function removeStep(index: number) {
    if (!form || form.steps.length <= 1) return;
    setForm({ ...form, steps: form.steps.filter((_, position) => position !== index).map((step, position) => ({ ...step, stepNo: position + 1 })) });
  }
  async function saveForm() {
    if (!form) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      const body = {
        dailyLimit: form.dailyLimit,
        description: form.description.trim() || undefined,
        emailAccountId: form.emailAccountId,
        eligibilityPipelineId: form.eligibilityPipelineId,
        eligibilityStageId: form.eligibilityStageId,
        entryWaitDays: form.entryWaitDays,
        initialDailyLimit: form.initialDailyLimit,
        landingUrl: form.landingUrl.trim() || undefined,
        name: form.name.trim(),
        rampUpDays: form.rampUpDays,
        sendHour: form.sendHour,
        sendMinute: form.sendMinute,
        steps: form.steps.map((step) => ({ dayOffset: step.dayOffset, enabled: step.enabled, stepNo: step.stepNo, templateId: step.templateId, utmCampaign: step.utmCampaign ?? undefined, utmContent: step.utmContent ?? undefined })),
        timezone: form.timezone,
        ...(detail ? { expectedVersion: detail.version } : {}),
      };
      const result = detail
        ? await crmWrite<{ sequence: SequenceRecord }>(`/marketing/sequences/${detail.id}`, props.workspaceId, "PATCH", body)
        : await crmWrite<{ sequence: SequenceRecord }>("/marketing/sequences", props.workspaceId, "POST", body);
      setSuccess(detail ? text("Sequence updated.", "Sequência atualizada.") : text("Sequence created as draft.", "Sequência criada como rascunho."));
      setForm(null);
      setSelectedId(result.sequence.id);
      await loadSequences();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }
  async function changeStatus(action: "activate" | "pause" | "archive") {
    if (!detail) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      await crmWrite(`/marketing/sequences/${detail.id}/${action}`, props.workspaceId, "POST", { expectedVersion: detail.version });
      setSuccess(action === "activate" ? text("Sequence activated.", "Sequência ativada.") : action === "pause" ? text("Sequence paused.", "Sequência pausada.") : text("Sequence archived.", "Sequência arquivada."));
      await loadSequences(); await loadDetail(detail.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }
  async function loadPreview() {
    if (!detail) return;
    setBusy(true); setError("");
    try {
      const result = await crmGet<{ rows: typeof preview }>(`/marketing/sequences/${detail.id}/preview?limit=50`, props.workspaceId);
      setPreview(result.rows ?? []);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }
  async function importLeads() {
    if (!detail) return;
    const leadIds = importText.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean);
    if (!leadIds.length) { setError(text("Enter at least one lead ID.", "Informe pelo menos um ID de lead.")); return; }
    setBusy(true); setError(""); setImportResult([]);
    try {
      const result = await crmWrite<{ results: typeof importResult }>(`/marketing/sequences/${detail.id}/enrollments/import`, props.workspaceId, "POST", { dryRun: importDryRun, leadIds });
      setImportResult(result.results ?? []);
      if (!importDryRun) await loadDetail(detail.id);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }
  async function moveStageLeads() {
    if (!detail || !bulkSourcePipelineId || !bulkSourceStageId || !bulkTargetPipelineId || !bulkTargetStageId) {
      setError(text("Select the source and destination stages.", "Selecione as etapas de origem e destino."));
      return;
    }
    setBusy(true); setError(""); setSuccess(""); setBulkResult(null);
    try {
      const result = await crmWrite<typeof bulkResult>(`/marketing/sequences/${detail.id}/enrollments/from-stage`, props.workspaceId, "POST", {
        dryRun: bulkDryRun,
        sourcePipelineId: bulkSourcePipelineId,
        sourceStageId: bulkSourceStageId,
        targetPipelineId: bulkTargetPipelineId,
        targetStageId: bulkTargetStageId,
      });
      setBulkResult(result);
      if (!bulkDryRun) {
        setSuccess(text(`${result?.moved ?? 0} cards moved; ${result?.enrolled ?? 0} enrolled.`, `${result?.moved ?? 0} cards movidos; ${result?.enrolled ?? 0} inscritos.`));
        await loadDetail(detail.id);
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }
  async function retryDelivery(delivery: Delivery) {
    setBusy(true); setError("");
    try {
      await crmWrite(`/marketing/deliveries/${delivery.id}/retry`, props.workspaceId, "POST", {});
      if (detail) await loadDetail(detail.id);
      setSuccess(text("Delivery rescheduled.", "Entrega reagendada."));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "error"); }
    finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <PageHeader actions={props.canManage ? <Button onClick={startNew} variant="primary">{text("New sequence", "Nova sequência")}</Button> : undefined} description={text("Durable re-engagement sequences with entry wait, daily budget, delivery tracking and stop rules.", "Sequências duráveis de reengajamento com espera, orçamento diário, tracking e regras de parada.")} eyebrow="Scalyns CRM" title={text("Marketing sequences", "Sequências de marketing")} />
    {error ? <Alert tone="danger">{error}</Alert> : null}{success ? <Alert tone="success">{success}</Alert> : null}
    <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <Card title={text("Sequences", "Sequências")}>
        {!sequences.length ? <p className="text-sm text-text-muted">{text("No sequences yet.", "Nenhuma sequência ainda.")}</p> : <div className="space-y-2">{sequences.map((sequence) => <button className={`w-full rounded-lg border p-3 text-left text-sm ${selectedId === sequence.id ? "border-action bg-action-soft" : "border-surface-border"}`} key={sequence.id} onClick={() => setSelectedId(sequence.id)} type="button"><div className="flex items-center justify-between gap-2"><span className="font-medium">{sequence.name}</span><Badge tone={statusTone(sequence.status)}>{sequence.status}</Badge></div><p className="mt-1 text-xs text-text-muted">{sequence.entryWaitDays} {text("days", "dias")} · {sequence.initialDailyLimit}→{sequence.dailyLimit}/{text("day", "dia")}</p></button>)}</div>}
      </Card>
      <div className="space-y-4">
        {detail ? <Card title={detail.name}>
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><Badge tone={statusTone(detail.status)}>{detail.status}</Badge><span className="text-xs text-text-muted">{detail.timezone} · {detail.entryWaitDays} {text("days", "dias")} · {detail.initialDailyLimit}→{detail.dailyLimit}/{text("day", "dia")}</span></div><div className="flex flex-wrap gap-2">{props.canManage && detail.status !== "active" ? <Button disabled={busy} onClick={() => void startEdit(detail)} size="sm">{text("Edit", "Editar")}</Button> : null}{props.canSend && detail.status !== "active" && detail.status !== "archived" ? <Button disabled={busy} onClick={() => void changeStatus("activate")} size="sm" variant="primary">{text("Activate", "Ativar")}</Button> : null}{props.canManage && detail.status === "active" ? <Button disabled={busy} onClick={() => void changeStatus("pause")} size="sm">{text("Pause", "Pausar")}</Button> : null}{props.canManage && detail.status !== "archived" ? <Button disabled={busy} onClick={() => void changeStatus("archive")} size="sm" variant="dangerSecondary">{text("Archive", "Arquivar")}</Button> : null}</div></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4"><Metric label={text("Enrolled", "Inscritos")} value={detail.metrics?.enrollments?.total ?? 0} /><Metric label={text("Active", "Ativos")} value={detail.metrics?.enrollments?.active ?? 0} /><Metric label={text("Sent", "Enviados")} value={detail.metrics?.deliveries?.sent ?? 0} /><Metric label={text("Clicked", "Cliques")} value={detail.metrics?.deliveries?.clicked ?? 0} /></div>
          <div className="mt-4"><h3 className="text-sm font-semibold">{text("Steps", "Passos")}</h3><div className="mt-2 space-y-2">{detail.steps.map((step) => <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-border px-3 py-2 text-xs" key={step.id ?? step.stepNo}><span>{text("Step", "Passo")} {step.stepNo} · D+{step.dayOffset}</span><span className="text-text-muted">{props.templates.find((template) => template.id === step.templateId)?.name ?? step.templateId}</span><span className="text-text-muted">{step.utmContent ?? ""}</span></div>)}</div></div>
          <div className="mt-4 flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void loadPreview()} size="sm">{text("Preview eligibility", "Pré-visualizar elegibilidade")}</Button></div>
          {preview.length ? <div className="mt-3 max-h-48 overflow-auto rounded-lg border border-surface-border"><table className="w-full text-left text-xs"><thead className="bg-surface-canvas"><tr><th className="px-2 py-1">{text("Email", "E-mail")}</th><th className="px-2 py-1">{text("Result", "Resultado")}</th></tr></thead><tbody>{preview.map((row) => <tr className="border-t border-surface-border" key={row.enrollmentId}><td className="px-2 py-1">{row.email ?? "—"}</td><td className="px-2 py-1">{row.eligible ? text("Eligible", "Elegível") : row.reason}</td></tr>)}</tbody></table></div> : null}
          <div className="mt-4"><h3 className="text-sm font-semibold">{text("Deliveries", "Entregas")}</h3><div className="mt-2 max-h-64 overflow-auto rounded-lg border border-surface-border"><table className="w-full text-left text-xs"><thead className="bg-surface-canvas"><tr><th className="px-2 py-1">{text("Step", "Passo")}</th><th className="px-2 py-1">{text("Scheduled", "Agendado")}</th><th className="px-2 py-1">{text("Status", "Status")}</th><th className="px-2 py-1" /></tr></thead><tbody>{deliveries.map((delivery) => <tr className="border-t border-surface-border" key={delivery.id}><td className="px-2 py-1">D+{delivery.stepNo}</td><td className="px-2 py-1">{new Date(delivery.scheduledAt).toLocaleString()}</td><td className="px-2 py-1">{delivery.status}{delivery.errorCode ? ` · ${delivery.errorCode}` : ""}</td><td className="px-2 py-1 text-right">{props.canSend && ["unknown", "failed"].includes(delivery.status) ? <Button disabled={busy} onClick={() => void retryDelivery(delivery)} size="sm">{text("Retry", "Retentar")}</Button> : null}</td></tr>)}</tbody></table></div></div>
          <div className="mt-4"><h3 className="text-sm font-semibold">{text("Import / backfill", "Importar / backfill")}</h3><p className="mt-1 text-xs text-text-muted">{text("Paste lead IDs. Dry-run shows eligibility without creating enrollments.", "Cole IDs de leads. O dry-run mostra a elegibilidade sem criar inscrições.")}</p><Textarea className="mt-2" onChange={(event) => setImportText(event.target.value)} rows={3} value={importText} /><label className="mt-2 flex items-center gap-2 text-xs"><input checked={importDryRun} onChange={(event) => setImportDryRun(event.target.checked)} type="checkbox" />{text("Dry-run only", "Somente simulação")}</label><Button className="mt-2" disabled={busy} onClick={() => void importLeads()} size="sm">{importDryRun ? text("Preview import", "Simular importação") : text("Import enrollments", "Importar inscrições")}</Button>{importResult.length ? <div className="mt-2 max-h-40 overflow-auto text-xs">{importResult.map((row) => <div className="border-t border-surface-border py-1" key={row.leadId}>{row.leadId} · {row.eligible ? text("eligible", "elegível") : row.reason}</div>)}</div> : null}</div>
          {props.canSend ? <div className="mt-4 rounded-lg border border-surface-border p-3"><h3 className="text-sm font-semibold">{text("Move a stage into this sequence", "Mover uma etapa para esta sequência")}</h3><p className="mt-1 text-xs text-text-muted">{text("Use a dry-run first. The live operation moves each card and then enrolls it using its original stage-entry date.", "Use a simulação primeiro. A operação real move cada card e o inscreve usando a data original de entrada na etapa.")}</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><Field label={text("Source pipeline", "Pipeline de origem")}><Select value={bulkSourcePipelineId} onChange={(event) => { const pipelineId = event.target.value; setBulkSourcePipelineId(pipelineId); setBulkSourceStageId(""); void loadBulkStages(pipelineId, "source"); }}><option value="">{text("Select", "Selecione")}</option>{pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}</Select></Field><Field label={text("Source stage", "Etapa de origem")}><Select value={bulkSourceStageId} onChange={(event) => setBulkSourceStageId(event.target.value)}><option value="">{text("Select", "Selecione")}</option>{[...bulkSourceStages].sort((a, b) => a.order - b.order).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</Select></Field><Field label={text("Destination pipeline", "Pipeline de destino")}><Select value={bulkTargetPipelineId} onChange={(event) => { const pipelineId = event.target.value; setBulkTargetPipelineId(pipelineId); setBulkTargetStageId(""); void loadBulkStages(pipelineId, "target"); }}><option value="">{text("Select", "Selecione")}</option>{pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}</Select></Field><Field label={text("Destination stage", "Etapa de destino")}><Select value={bulkTargetStageId} onChange={(event) => setBulkTargetStageId(event.target.value)}><option value="">{text("Select", "Selecione")}</option>{[...bulkTargetStages].sort((a, b) => a.order - b.order).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</Select></Field></div><label className="mt-3 flex items-center gap-2 text-xs"><input checked={bulkDryRun} onChange={(event) => setBulkDryRun(event.target.checked)} type="checkbox" />{text("Dry-run only", "Somente simulação")}</label><Button className="mt-2" disabled={busy || !bulkSourceStageId || !bulkTargetStageId} onClick={() => void moveStageLeads()} size="sm" variant={bulkDryRun ? "secondary" : "primary"}>{bulkDryRun ? text("Preview cards", "Simular cards") : text("Move and enroll cards", "Mover e inscrever cards")}</Button>{bulkResult ? <div className="mt-3 max-h-40 overflow-auto text-xs"><p>{bulkResult.total} {text("cards found", "cards encontrados")}{bulkResult.dryRun ? "" : ` · ${bulkResult.moved ?? 0} ${text("moved", "movidos")} · ${bulkResult.enrolled ?? 0} ${text("enrolled", "inscritos")}`}</p>{bulkResult.candidates?.map((row) => <div className="border-t border-surface-border py-1" key={row.leadId}>{row.title} · {row.daysInSourceStage} {text("days in stage", "dias na etapa")}</div>)}{bulkResult.results?.filter((row) => !row.enrolled).map((row) => <div className="border-t border-surface-border py-1" key={row.leadId}>{row.leadId} · {row.reason}</div>)}</div> : null}</div> : null}
        </Card> : <Card><p className="text-sm text-text-muted">{text("Select a sequence or create a new one.", "Selecione uma sequência ou crie uma nova.")}</p></Card>}
      </div>
    </div>
    {form ? <Overlay footer={<div className="flex justify-end gap-2"><Button onClick={() => setForm(null)}>{text("Cancel", "Cancelar")}</Button><Button disabled={busy} onClick={() => void saveForm()} variant="primary">{text("Save draft", "Salvar rascunho")}</Button></div>} onClose={() => setForm(null)} open placement="right" size="lg" title={detail ? text("Edit sequence", "Editar sequência") : text("New sequence", "Nova sequência")}>
      <div className="space-y-4">
        <Field label={text("Name", "Nome")}><Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
        <Field label={text("Description", "Descrição")}><Textarea rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label={text("Marketing account", "Conta de marketing")}><Select value={form.emailAccountId} onChange={(event) => setForm({ ...form, emailAccountId: event.target.value })}><option value="">{text("Select", "Selecione")}</option>{marketingAccounts.map((account) => <option key={account.id} value={account.id}>{account.displayName ?? account.email}</option>)}</Select></Field><Field label={text("Timezone", "Fuso horário")}><Input value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} /></Field></div>
        <div className="grid gap-3 sm:grid-cols-2"><Field label={text("Pipeline", "Pipeline")}><Select value={form.eligibilityPipelineId} onChange={(event) => { const pipelineId = event.target.value; setForm({ ...form, eligibilityPipelineId: pipelineId, eligibilityStageId: "" }); void loadStages(pipelineId); }}><option value="">{text("Select", "Selecione")}</option>{pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}</Select></Field><Field label={text("Eligible stage", "Etapa elegível")}><Select value={form.eligibilityStageId} onChange={(event) => setForm({ ...form, eligibilityStageId: event.target.value })}><option value="">{text("Select", "Selecione")}</option>{selectedPipelineStages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</Select></Field></div>
        <div className="grid gap-3 sm:grid-cols-4"><Field label={text("Wait days", "Dias de espera")}><Input min={0} type="number" value={form.entryWaitDays} onChange={(event) => setForm({ ...form, entryWaitDays: Number(event.target.value) })} /></Field><Field label={text("Send hour", "Hora")}><Input max={23} min={0} type="number" value={form.sendHour} onChange={(event) => setForm({ ...form, sendHour: Number(event.target.value) })} /></Field><Field label={text("Initial/day", "Inicial/dia")}><Input min={1} type="number" value={form.initialDailyLimit} onChange={(event) => setForm({ ...form, initialDailyLimit: Number(event.target.value) })} /></Field><Field label={text("Daily limit", "Limite diário")}><Input min={1} type="number" value={form.dailyLimit} onChange={(event) => setForm({ ...form, dailyLimit: Number(event.target.value) })} /></Field></div>
        <Field label={text("Landing URL", "URL de destino")}><Input value={form.landingUrl} onChange={(event) => setForm({ ...form, landingUrl: event.target.value })} /></Field>
        <div><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{text("Email steps", "Passos de e-mail")}</h3><Button onClick={addStep} size="sm" type="button">{text("Add step", "Adicionar passo")}</Button></div><div className="mt-2 space-y-3">{form.steps.map((step, index) => <div className="grid gap-2 rounded-lg border border-surface-border p-3 sm:grid-cols-[4rem_5rem_1fr_6rem_auto]" key={`${step.stepNo}-${index}`}><Field label="D+"><Input min={0} type="number" value={step.dayOffset} onChange={(event) => updateStep(index, { dayOffset: Number(event.target.value) })} /></Field><Field label={text("Step", "Passo")}><Input min={1} type="number" value={step.stepNo} onChange={(event) => updateStep(index, { stepNo: Number(event.target.value) })} /></Field><Field label={text("Template", "Template")}><Select value={step.templateId} onChange={(event) => updateStep(index, { templateId: event.target.value })}><option value="">{text("Select", "Selecione")}</option>{props.templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</Select></Field><Field label="UTM"><Input value={step.utmContent ?? ""} onChange={(event) => updateStep(index, { utmContent: event.target.value })} /></Field><Button className="self-end" disabled={form.steps.length <= 1} onClick={() => removeStep(index)} size="sm" type="button">{text("Remove", "Remover")}</Button></div>)}</div></div>
      </div>
    </Overlay> : null}
  </div>;
}

function Metric(props: { label: string; value: number }) {
  return <div className="rounded-lg border border-surface-border bg-surface-canvas p-3"><p className="text-xs text-text-muted">{props.label}</p><p className="mt-1 text-lg font-semibold">{props.value}</p></div>;
}
