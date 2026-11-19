import { apiBaseUrl, fetchJson, getLocale, quoErrorMessage, t } from "@scalyns/sdk";
import { QuoSyncDiagnostics, QuoSyncStatus } from "@scalyns/ui";
import type { QuoDiagnostic, QuoSyncWarning, QuoSyncFreshness } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

import { ConnectorInstance, objectValue, stringValue } from "./parts";
import { crmText as text } from "../../use-crm-locale";

export interface SlackChannel { id: string; isPrivate: boolean; name: string }
export interface FieldDefinition { id: string; isSystem?: boolean; key: string; label: string }
export interface PipelineOption { id: string; name: string }
export interface StageOption { id: string; name: string; type?: string }
export interface MembershipOption { membership: { id: string }; user?: { email?: string; name?: string } }
export interface JobberDataRow { clientName?: string | null; contactName?: string | null; email?: string | null; invoiceNumber?: string | null; invoiceStatus?: string | null; jobNumber?: string | null; jobStatus?: string | null; jobberId: string; name?: string | null; phone?: string | null; requestStatus?: string | null; source?: string | null; subject?: string | null; syncedAt?: string; title?: string | null; visitStatus?: string | null }

export function integrationUrls() {
  const base = new URL(apiBaseUrl, window.location.origin).toString().replace(/\/$/, "");
  return {
    "calendar.redirect": `${base}/calendar/oauth/callback`,
    "jobber.redirect": `${base}/connectors/jobber/callback`,
    "slack.events": `${base}/connectors/slack/events`,
    "slack.redirect": `${base}/connectors/slack/callback`,
  } as const;
}

export function getApiErrorMessage(payload: unknown) {
  const diagnostic = quoErrorMessage(payload);
  if (diagnostic) return diagnostic;
  if (payload && typeof payload === "object" && "message" in payload) {
    return translateConnectorError(String((payload as { message?: unknown }).message));
  }
  if (payload && typeof payload === "object" && "error" in payload) {
    return translateConnectorError(String((payload as { error?: unknown }).error));
  }
  return t("error.request_failed");
}

export function translateConnectorError(code: string) {
  if (code === "quo_sync_already_running") return text("Quo synchronization is already running. Follow its progress in the execution history.", "A sincronização Quo já está em execução. Acompanhe o andamento no histórico de execuções.");
  const translated = t(`connector.error.${code}`);
  return translated === `connector.error.${code}` ? code : translated;
}

export function ConfigStatusBadge(props: { status: string }) {
  const colors: Record<string, string> = { connected: "bg-emerald-100 text-emerald-700", disconnected: "bg-surface-panel-muted text-text-muted", connecting: "bg-amber-100 text-amber-700", error: "bg-red-100 text-red-700" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-surface-panel-muted text-text-muted"}`}>{props.status}</span>;
}

export function SelectField(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; required?: boolean; value: string }) {
  return (
    <label className="block text-xs font-medium text-text-primary">
      {props.label}{props.required ? " *" : ""}
      <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" required={props.required} value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        {props.options.map((option) => <option key={option.value || option.label} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function StepCard(props: { done: boolean; label: string; text: string }) {
  return <div className={`rounded-xl border px-3 py-2 ${props.done ? "border-emerald-100 bg-emerald-50" : "border-amber-100 bg-amber-50"}`}><div className={`text-xs font-semibold ${props.done ? "text-emerald-800" : "text-amber-800"}`}>{props.label}</div><div className={`mt-1 text-xs ${props.done ? "text-emerald-700" : "text-amber-700"}`}>{props.text}</div></div>;
}

function InfoTile(props: { label: string; value: string }) {
  return <div className="rounded-xl border border-surface-border bg-surface-canvas px-3 py-2"><div className="text-xs text-text-muted">{props.label}</div><div className="text-lg font-semibold text-text-primary">{props.value}</div></div>;
}

function booleanValue(value: unknown) { return typeof value === "boolean" ? value : undefined; }
function arrayValue(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

/* ------------------------------------------------------------------ Jobber */

export function JobberAppCredentialsPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const app = jobberAppConfig(props.config.config);
  const ops = jobberOpsConfig(props.config.config);
  const urls = integrationUrls();
  const [clientId, setClientId] = useState(app.clientId);
  const [clientSecret, setClientSecret] = useState(app.clientSecret);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [pipelineId, setPipelineId] = useState(ops.pipelineId);
  const [scheduledStageId, setScheduledStageId] = useState(ops.scheduledStageId);
  const [completedStageId, setCompletedStageId] = useState(ops.completedStageId);
  const [recurringStageId, setRecurringStageId] = useState(ops.recurringStageId);
  const [recurringTag, setRecurringTag] = useState(ops.recurringTag || "recurring");
  const [automationEnabled, setAutomationEnabled] = useState(ops.automation.enabled);
  const [initialStageId, setInitialStageId] = useState(ops.automation.initialStageId);
  const [wonStageId, setWonStageId] = useState(ops.automation.wonStageId);
  const [currency, setCurrency] = useState(ops.automation.currency || "USD");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => { void loadJobberPipelineOptions(); }, [props.workspaceId]);
  useEffect(() => { void loadJobberStages(pipelineId); }, [pipelineId, props.workspaceId]);

  async function loadJobberPipelineOptions() {
    const response = await fetchJson("/pipelines", { workspaceId: props.workspaceId });
    if (!response.ok) return;
    const payload = await response.json() as { pipelines: PipelineOption[] };
    const nextPipelines = payload.pipelines ?? [];
    setPipelines(nextPipelines);
    if (!pipelineId && nextPipelines[0]) setPipelineId(nextPipelines[0].id);
  }

  async function loadJobberStages(nextPipelineId: string) {
    if (!nextPipelineId) { setStages([]); return; }
    const response = await fetchJson(`/pipelines/${nextPipelineId}/stages`, { workspaceId: props.workspaceId });
    if (!response.ok) return;
    const payload = await response.json() as { stages: StageOption[] };
    setStages(payload.stages ?? []);
  }

  async function saveJobberApp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    setSaving(true);
    const config = {
      ...props.config.config,
      jobberApp: {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        redirectUri: urls["jobber.redirect"],
      },
      jobberOps: {
        completedStageId: completedStageId || undefined,
        pipelineId: pipelineId || undefined,
        recurringStageId: recurringStageId || undefined,
        recurringTag: recurringTag.trim() || "recurring",
        scheduledStageId: scheduledStageId || undefined,
        automation: {
          createLeadsFromRequests: true,
          currency: currency.trim().toUpperCase() || "USD",
          enabled: automationEnabled,
          initialStageId: initialStageId || undefined,
          markWonFromJobs: true,
          wonStageId: wonStageId || undefined,
        },
      },
    };
    const response = await fetchJson(`/connectors/configs/${props.config.id}`, { body: { config }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSaving(false);
    if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    props.onUpdated(payload.config);
    setClientId(stringValue(objectValue(payload.config.config.jobberApp).clientId));
    setClientSecret(stringValue(objectValue(payload.config.config.jobberApp).clientSecret));
    const nextOps = jobberOpsConfig(payload.config.config);
    setPipelineId(nextOps.pipelineId);
    setScheduledStageId(nextOps.scheduledStageId);
    setCompletedStageId(nextOps.completedStageId);
    setRecurringStageId(nextOps.recurringStageId);
    setRecurringTag(nextOps.recurringTag || "recurring");
    setAutomationEnabled(nextOps.automation.enabled);
    setInitialStageId(nextOps.automation.initialStageId);
    setWonStageId(nextOps.automation.wonStageId);
    setCurrency(nextOps.automation.currency || "USD");
    setSaved(true);
  }

  const stageOptions = stages.filter((stage) => stage.type !== "lost");

  return (
    <form className="rounded-2xl border border-surface-border bg-surface-panel p-4" onSubmit={(event) => void saveJobberApp(event)}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <h4 className="font-semibold text-text-primary">{t("jobber.app_credentials_title")}</h4>
          <p className="mt-1 text-sm text-text-muted">{t("jobber.app_credentials_description")}</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("jobber.app_credentials_saved")}</p> : null}
        </div>
        <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="block text-xs font-medium text-text-primary">
          {t("jobber.client_id")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={clientId} onChange={(event) => setClientId(event.target.value)} />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {t("jobber.client_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} placeholder="********" type="password" />
        </label>
      </div>
      <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
        <h5 className="text-sm font-semibold text-emerald-950">Jobber service progress stages</h5>
        <p className="mt-1 text-xs text-emerald-800">Choose where CRM leads should move when Jobber shows a service scheduled or completed. Jobber Ops will still ask for manual confirmation.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <SelectField label="Sales pipeline" value={pipelineId} onChange={(value) => { setPipelineId(value); setScheduledStageId(""); setCompletedStageId(""); setRecurringStageId(""); setInitialStageId(""); setWonStageId(""); }} options={[{ label: t("common.select"), value: "" }, ...pipelines.map((pipeline) => ({ label: pipeline.name, value: pipeline.id }))]} />
          <SelectField label="Service scheduled stage" value={scheduledStageId} onChange={setScheduledStageId} options={[{ label: t("common.select"), value: "" }, ...stageOptions.map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <SelectField label="Service completed stage" value={completedStageId} onChange={setCompletedStageId} options={[{ label: t("common.select"), value: "" }, ...stageOptions.map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <SelectField label="Active recurring stage" value={recurringStageId} onChange={setRecurringStageId} options={[{ label: t("common.select"), value: "" }, ...stageOptions.map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <label className="block text-xs font-medium text-text-primary">
            Recurring tag
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={recurringTag} onChange={(event) => setRecurringTag(event.target.value)} />
          </label>
        </div>
      </div>
      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
        <label className="flex items-start gap-3 text-sm font-semibold text-blue-950">
          <input className="mt-0.5 h-4 w-4" checked={automationEnabled} onChange={(event) => setAutomationEnabled(event.target.checked)} type="checkbox" />
          <span>
            Automatically synchronize Jobber requests and won jobs
            <span className="mt-1 block text-xs font-normal text-blue-800">Requests reuse the customer's CRM lead when available. Completed services move it to Won; recurring services update the same lead with their history. Ambiguous matches remain in Jobber Ops for review.</span>
          </span>
        </label>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <SelectField label="New request stage" value={initialStageId} onChange={setInitialStageId} options={[{ label: "First open stage", value: "" }, ...stages.filter((stage) => stage.type === "open").map((stage) => ({ label: stage.name, value: stage.id }))]} />
          <SelectField label="Won stage" value={wonStageId} onChange={setWonStageId} options={[{ label: "Pipeline Won stage", value: "" }, ...stages.filter((stage) => stage.type === "won").map((stage) => ({ label: stage.name, value: stage.id }))]} />
          <label className="block text-xs font-medium text-text-primary">
            Default currency
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm uppercase" maxLength={3} value={currency} onChange={(event) => setCurrency(event.target.value)} />
          </label>
        </div>
      </div>
    </form>
  );
}

export function JobberSyncSummaryPanel(props: { config: ConnectorInstance }) {
  const jobber = objectValue(props.config.config.jobber);
  const summary = objectValue(jobber.lastSyncSummary);
  const counts = objectValue(summary.sampleCounts);
  const account = objectValue(jobber.account);
  const errors = objectValue(summary.errors);
  const projection = objectValue(summary.projectionSummary);
  if (!Object.keys(summary).length) {
    return <div className="rounded-2xl border border-dashed border-surface-border bg-surface-panel p-4 text-sm text-text-muted">{t("jobber.no_sync_yet")}</div>;
  }
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-panel p-4">
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div>
          <h4 className="font-semibold text-text-primary">{t("jobber.last_sync_summary")}</h4>
          <p className="text-sm text-text-muted">{stringValue(account.name) || t("jobber.connected_account")}</p>
        </div>
        <span className="text-xs text-text-muted">{stringValue(summary.fetchedAt) ? new Date(stringValue(summary.fetchedAt)).toLocaleString() : ""}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {jobberSummaryCards.map(({ key, label }) => (
          <div className="rounded-xl bg-surface-canvas p-3" key={key}>
            <div className="text-xs font-medium text-text-muted">{t(label)}</div>
            <div className="mt-1 text-xl font-semibold text-text-primary">{String(counts[key] ?? 0)}</div>
          </div>
        ))}
      </div>
      {Object.keys(errors).length ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <div className="font-semibold">Jobber sync needs attention</div>
          <p className="mt-1">Imported records are saved as they arrive. If Jobber paused the sync due to rate limits, wait about a minute and run Sync again to continue from the saved cursor.</p>
          <div className="mt-2 space-y-1">
            {Object.entries(errors).map(([key, value]) => <div key={key}><span className="font-medium">{key}:</span> {String(value)}</div>)}
          </div>
        </div>
      ) : null}
      {Object.keys(projection).length ? <p className="mt-3 text-xs text-text-muted">CRM automation: {String(projection.leadsCreated ?? 0)} leads created, {String(projection.jobsWon ?? 0)} marked Won, {String(projection.ambiguous ?? 0)} conflicts, {String(projection.failed ?? 0)} failures.</p> : null}
      <p className="mt-3 text-xs text-text-muted">Jobber remains read-only. {objectValue(objectValue(props.config.config.jobberOps).automation).enabled === true ? "Automatic changes apply only inside Scalyns CRM." : t("jobber.read_only_notice")}</p>
    </div>
  );
}

export function JobberDataPanel(props: { config: ConnectorInstance; workspaceId: string }) {
  const [entity, setEntity] = useState("clients");
  const [rows, setRows] = useState<JobberDataRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (props.config.status !== "connected") { setRows([]); return; }
    setLoading(true);
    fetchJson(`/connectors/jobber/configs/${props.config.id}/data?entity=${entity}&limit=50`, { workspaceId: props.workspaceId })
      .then(async (response) => { if (response.ok) setRows(((await response.json()).rows ?? []) as JobberDataRow[]); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [entity, props.config.id, props.config.lastSyncAt, props.config.status, props.workspaceId]);

  return (
    <div className="rounded-2xl border border-surface-border bg-surface-panel p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h4 className="font-semibold text-text-primary">Jobber data</h4>
          <p className="text-sm text-text-muted">Persisted read-only records imported from Jobber.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {jobberSummaryCards.map((item) => (
            <button className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${entity === item.key ? "border-slate-900 bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted"}`} key={item.key} type="button" onClick={() => setEntity(item.key)}>
              {t(item.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-surface-border">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-surface-canvas text-text-muted">
            <tr>
              <th className="px-3 py-2">Name / Title</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Client</th>
              <th className="px-3 py-2">Contact</th>
              <th className="px-3 py-2">Jobber ID</th>
              <th className="px-3 py-2">Synced</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {loading ? <tr><td className="px-3 py-6 text-center text-text-subtle" colSpan={6}>{t("common.loading")}</td></tr> : null}
            {!loading && rows.length === 0 ? <tr><td className="px-3 py-6 text-center text-text-subtle" colSpan={6}>No imported Jobber records yet. Run Sync after connecting OAuth.</td></tr> : null}
            {!loading ? rows.map((row) => (
              <tr key={row.jobberId}>
                <td className="max-w-[220px] truncate px-3 py-2 font-medium text-text-primary">{jobberRowTitle(row)}</td>
                <td className="px-3 py-2 text-text-muted">{jobberRowStatus(row)}</td>
                <td className="px-3 py-2 text-text-muted">{row.clientName ?? "-"}</td>
                <td className="px-3 py-2 text-text-muted">{[row.contactName, row.email, row.phone].filter(Boolean).join(" · ") || "-"}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-text-muted">{row.jobberId}</td>
                <td className="px-3 py-2 text-text-muted">{row.syncedAt ? new Date(row.syncedAt).toLocaleString() : "-"}</td>
              </tr>
            )) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const jobberSummaryCards = [
  { key: "clients", label: "jobber.clients" },
  { key: "requests", label: "jobber.requests" },
  { key: "jobs", label: "jobber.jobs" },
  { key: "visits", label: "jobber.visits" },
  { key: "invoices", label: "jobber.invoices" },
];

function jobberRowTitle(row: JobberDataRow) {
  return row.name ?? row.title ?? row.subject ?? row.invoiceNumber ?? row.jobNumber ?? row.jobberId;
}

function jobberRowStatus(row: JobberDataRow) {
  return row.requestStatus ?? row.jobStatus ?? row.visitStatus ?? row.invoiceStatus ?? "-";
}

function jobberAppConfig(config: Record<string, unknown>) {
  const app = objectValue(config.jobberApp);
  return {
    clientId: stringValue(app.clientId),
    clientSecret: stringValue(app.clientSecret),
  };
}

function jobberOpsConfig(config: Record<string, unknown>) {
  const ops = objectValue(config.jobberOps);
  const automation = objectValue(ops.automation);
  return {
    automation: {
      currency: stringValue(automation.currency),
      enabled: automation.enabled === true,
      initialStageId: stringValue(automation.initialStageId),
      wonStageId: stringValue(automation.wonStageId),
    },
    completedStageId: stringValue(ops.completedStageId),
    pipelineId: stringValue(ops.pipelineId),
    recurringStageId: stringValue(ops.recurringStageId),
    recurringTag: stringValue(ops.recurringTag),
    scheduledStageId: stringValue(ops.scheduledStageId),
  };
}

/* --------------------------------------------------------------------- Quo */

export function QuoSetupPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testMessage, setTestMessage] = useState("");
  const quo = objectValue(props.config.config.quo);
  const automation = objectValue(quo.automation);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [createContact, setCreateContact] = useState(booleanValue(automation.createContact) ?? false);
  const [autoSync, setAutoSync] = useState(quo.autoSync !== false);
  const [createLeadForNewContact, setCreateLeadForNewContact] = useState(booleanValue(automation.createLeadForNewContact) ?? false);
  const [pipelineId, setPipelineId] = useState(stringValue(automation.pipelineId));
  const [stageId, setStageId] = useState(stringValue(automation.stageId));
  const phoneNumbers = Array.isArray(quo.phoneNumbers) ? quo.phoneNumbers as Array<{ id?: string; name?: string; number?: string; formattedNumber?: string }> : [];
  const summary = objectValue(quo.lastSyncSummary);
  const connected = props.config.status === "connected";

  useEffect(() => { void loadPipelines(); }, [props.workspaceId]);
  useEffect(() => { void loadStages(pipelineId); }, [pipelineId, props.workspaceId]);

  async function loadPipelines() {
    const response = await fetchJson("/pipelines", { workspaceId: props.workspaceId });
    if (!response.ok) return;
    const payload = await response.json() as { pipelines: PipelineOption[] };
    setPipelines(payload.pipelines ?? []);
  }

  async function loadStages(nextPipelineId: string) {
    if (!nextPipelineId) { setStages([]); setStageId(""); return; }
    const response = await fetchJson(`/pipelines/${nextPipelineId}/stages`, { workspaceId: props.workspaceId });
    if (!response.ok) return;
    const payload = await response.json() as { stages: StageOption[] };
    setStages(payload.stages ?? []);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const apiKey = String(form.get("apiKey") ?? "").trim();
    const defaultPhoneNumberId = String(form.get("defaultPhoneNumberId") ?? "").trim();
    setSaving(true);
    props.onError("");
    try {
      const response = await fetchJson(`/connectors/configs/${props.config.id}`, {
        body: { config: { quo: { apiKey: apiKey || undefined, autoSync, automation: { createContact, createLeadForNewContact, pipelineId: pipelineId || undefined, stageId: stageId || undefined }, defaultPhoneNumberId: defaultPhoneNumberId || undefined } }, enabled: true },
        csrf: true,
        method: "PATCH",
        workspaceId: props.workspaceId,
      });
      if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
      const payload = await response.json() as { config: ConnectorInstance };
      props.onUpdated(payload.config);
      setSaved(true);
    } catch { props.onError(t("error.request_failed")); }
    finally { setSaving(false); }
  }

  async function testConnection() {
    setTesting(true);
    props.onError("");
    try {
      const response = await fetchJson(`/connectors/quo/configs/${props.config.id}/test`, { csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
      const payload = await response.json() as { phoneNumbers?: Array<{ id?: string; name?: string; number?: string; formattedNumber?: string }> };
      props.onUpdated({ ...props.config, config: { ...props.config.config, quo: { ...quo, phoneNumbers: payload.phoneNumbers ?? [] } }, enabled: true, status: "connected" });
      setTestMessage(text(`Key verified for ${(payload.phoneNumbers ?? []).length} Quo number(s). Contacts, messages and calls are checked during synchronization.`, `Chave validada para ${(payload.phoneNumbers ?? []).length} número(s) Quo. Contatos, mensagens e ligações são verificados durante a sincronização.`));
    } catch { props.onError(t("error.request_failed")); }
    finally { setTesting(false); }
  }

  return (
    <div className="rounded-2xl border border-surface-border bg-surface-panel p-4">
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold text-text-primary">Quo Inbox setup</h4>
            <ConfigStatusBadge status={connected ? "connected" : "disconnected"} />
          </div>
          <p className="mt-1 text-sm text-text-muted">Manage the customer-facing Quo connection used by Inbox for SMS conversations, calls and replies.</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">Quo configuration saved.</p> : null}
          {testMessage ? <p className="mt-2 text-xs font-semibold text-emerald-700">{testMessage}</p> : null}
        </div>
        <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-text-primary disabled:opacity-50" disabled={testing} type="button" onClick={() => void testConnection()}>{testing ? "Testing..." : "Test connection"}</button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <StepCard done={Boolean(quo.apiKey)} label="1. API key" text="Saved encrypted in Scalyns." />
        <StepCard done={connected && phoneNumbers.length > 0} label="2. Phone numbers" text={phoneNumbers.length ? `${phoneNumbers.length} number(s) detected.` : "Test connection to load numbers."} />
        <StepCard done={Boolean(summary.syncedAt) && summary.incomplete !== true && summary.hasMore === false} label="3. Inbox sync" text={summary.syncedAt ? `${summary.incomplete ? "Incomplete import" : summary.hasMore !== false ? "Import in progress" : "Import complete"} · ${new Date(String(summary.syncedAt)).toLocaleString()}` : "Run Sync after connecting."} />
      </div>
      <div className="mt-3"><QuoSyncStatus freshness={summary.freshness as QuoSyncFreshness | undefined} executedAt={typeof summary.syncedAt === "string" ? summary.syncedAt : null} locale={getLocale()} /></div>
      <QuoSyncDiagnostics diagnostics={Array.isArray(summary.diagnostics) ? summary.diagnostics as QuoDiagnostic[] : []} warnings={Array.isArray(summary.warnings) ? summary.warnings as QuoSyncWarning[] : []} locale={getLocale()} />
      <form className="mt-4 grid gap-3" onSubmit={(event) => void save(event)}>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <label className="block text-xs font-medium text-text-primary">
            API key
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 text-sm" name="apiKey" placeholder={String(quo.apiKey ?? "") === "********" ? "********" : "Paste Quo API key"} type="password" />
            <span className="mt-1 block text-[11px] text-text-muted">Leave blank to keep the saved key.</span>
          </label>
          <label className="block text-xs font-medium text-text-primary">
            Default number
            <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 text-sm" defaultValue={String(quo.defaultPhoneNumberId ?? "")} name="defaultPhoneNumberId">
              <option value="">First available number</option>
              {phoneNumbers.map((number) => <option key={number.id ?? number.number} value={number.id ?? ""}>{number.name || number.formattedNumber || number.number || number.id}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button className="w-full rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? "Saving..." : "Save"}</button>
          </div>
        </div>
        <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
          <label className="mb-4 flex items-start gap-2 text-sm text-text-primary">
            <input checked={autoSync} className="mt-1" type="checkbox" onChange={(event) => setAutoSync(event.target.checked)} />
            <span>{text("Keep Quo contacts and conversations updated automatically", "Atualizar contatos e conversas Quo automaticamente")}<span className="block text-xs text-text-muted">{text("The integration worker checks about once per minute. Requires an active, tested connection and CRM sync permission.", "O worker consulta aproximadamente a cada minuto. Exige conexão ativa, testada e permissão de sincronização para o CRM.")}</span></span>
          </label>
          <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">CRM automation</div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="flex items-start gap-2 rounded-lg bg-surface-panel p-3 text-sm text-text-primary">
              <input checked={createContact} className="mt-1" type="checkbox" onChange={(event) => setCreateContact(event.target.checked)} />
              <span><span className="font-semibold text-text-primary">Create CRM contact</span><span className="block text-xs text-text-muted">New Quo customers become Scalyns contacts during Inbox sync.</span></span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-surface-panel p-3 text-sm text-text-primary">
              <input checked={createLeadForNewContact} className="mt-1" disabled={!createContact} type="checkbox" onChange={(event) => setCreateLeadForNewContact(event.target.checked)} />
              <span><span className="font-semibold text-text-primary">Create lead for new contact</span><span className="block text-xs text-text-muted">Adds a Sales lead only when Scalyns creates a new contact.</span></span>
            </label>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="block text-xs font-medium text-text-primary">
              Lead pipeline
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" disabled={!createContact || !createLeadForNewContact} value={pipelineId} onChange={(event) => { setPipelineId(event.target.value); setStageId(""); }}>
                <option value="">Default Sales pipeline</option>
                {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-text-primary">
              Lead stage
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" disabled={!createContact || !createLeadForNewContact || !pipelineId} value={stageId} onChange={(event) => setStageId(event.target.value)}>
                <option value="">First open stage</option>
                {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
              </select>
            </label>
          </div>
        </div>
      </form>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <InfoTile label="Numbers" value={String(phoneNumbers.length)} />
        <InfoTile label="Conversations" value={String(summary.conversations ?? "-")} />
        <InfoTile label="Messages" value={String(summary.messages ?? "-")} />
      </div>
      {phoneNumbers.length ? (
        <div className="mt-4 rounded-xl border border-surface-border bg-surface-canvas p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Available Quo numbers</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {phoneNumbers.map((number) => <span className="rounded-full bg-surface-panel px-3 py-1 text-xs text-text-primary" key={number.id ?? number.number}>{number.name || number.formattedNumber || number.number || number.id}</span>)}
          </div>
        </div>
      ) : null}
      <p className="mt-3 text-xs text-text-muted">SMS replies require US carrier/A2P registration in Quo when sending to US numbers.</p>
    </div>
  );
}

/* ------------------------------------------------------------------- Slack */

export function SlackAppCredentialsPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const app = slackAppConfig(props.config.config);
  const urls = integrationUrls();
  const [clientId, setClientId] = useState(app.clientId);
  const [clientSecret, setClientSecret] = useState(app.clientSecret);
  const [signingSecret, setSigningSecret] = useState(app.signingSecret);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function saveSlackApp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    setSaving(true);
    const config = {
      ...props.config.config,
      slackApp: {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        redirectUri: urls["slack.redirect"],
        signingSecret: signingSecret.trim(),
      },
    };
    const response = await fetchJson(`/connectors/configs/${props.config.id}`, { body: { config }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSaving(false);
    if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    props.onUpdated(payload.config);
    setClientId(stringValue(objectValue(payload.config.config.slackApp).clientId));
    setClientSecret(stringValue(objectValue(payload.config.config.slackApp).clientSecret));
    setSigningSecret(stringValue(objectValue(payload.config.config.slackApp).signingSecret));
    setSaved(true);
  }

  return (
    <form className="rounded-2xl border border-surface-border bg-surface-panel p-4" onSubmit={(event) => void saveSlackApp(event)}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <h4 className="font-semibold text-text-primary">{t("slack.app_credentials_title")}</h4>
          <p className="mt-1 text-sm text-text-muted">{t("slack.app_credentials_description")}</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("slack.app_credentials_saved")}</p> : null}
        </div>
        <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <label className="block text-xs font-medium text-text-primary">
          {t("slack.client_id")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="123456789.123456789" />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {t("slack.client_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} placeholder="********" type="password" />
        </label>
        <label className="block text-xs font-medium text-text-primary">
          {t("slack.signing_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={signingSecret} onChange={(event) => setSigningSecret(event.target.value)} placeholder="********" type="password" />
        </label>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl bg-surface-canvas p-3 text-xs text-text-muted">
          <div className="font-semibold text-text-primary">{t("slack.oauth_redirect_url")}</div>
          <code className="mt-2 block break-all rounded-lg bg-surface-panel px-3 py-2 font-mono text-[11px] text-text-primary">{urls["slack.redirect"]}</code>
        </div>
        <div className="rounded-xl bg-surface-canvas p-3 text-xs text-text-muted">
          <div className="font-semibold text-text-primary">{t("slack.event_request_url")}</div>
          <code className="mt-2 block break-all rounded-lg bg-surface-panel px-3 py-2 font-mono text-[11px] text-text-primary">{urls["slack.events"]}</code>
        </div>
      </div>
    </form>
  );
}

export function SlackSetupPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const initial = slackConfig(props.config.config);
  const initiallyConfigured = initial.inbound.enabled || initial.won.enabled;
  const [channels, setChannels] = useState<SlackChannel[]>([]);
  const [leadFields, setLeadFields] = useState<FieldDefinition[]>([]);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [memberships, setMemberships] = useState<MembershipOption[]>([]);
  const [inboundEnabled, setInboundEnabled] = useState(initial.inbound.enabled);
  const [inboundChannelId, setInboundChannelId] = useState(initial.inbound.channelId);
  const [pipelineId, setPipelineId] = useState(initial.inbound.pipelineId);
  const [stageId, setStageId] = useState(initial.inbound.stageId);
  const [ownerMembershipId, setOwnerMembershipId] = useState(initial.inbound.ownerMembershipId);
  const [sendConfirmation, setSendConfirmation] = useState(initial.inbound.sendConfirmation);
  const [nameFieldLabel, setNameFieldLabel] = useState(initial.inbound.fieldLabels.name);
  const [phoneFieldLabel, setPhoneFieldLabel] = useState(initial.inbound.fieldLabels.phone);
  const [addressFieldLabel, setAddressFieldLabel] = useState(initial.inbound.fieldLabels.address);
  const [fieldMappings, setFieldMappings] = useState(initial.inbound.fieldMappings);
  const [wonEnabled, setWonEnabled] = useState(initial.won.enabled);
  const [wonChannelId, setWonChannelId] = useState(initial.won.channelId);
  const [messageTemplate, setMessageTemplate] = useState(initial.won.messageTemplate || "Lead ganho: {{lead.title}} - {{lead.value}}");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [expanded, setExpanded] = useState(!initiallyConfigured);
  const slackTeamName = stringValue(props.config.config.slackTeamName);

  useEffect(() => { void loadBaseOptions(); }, [props.config.id, props.workspaceId]);
  useEffect(() => { void loadStages(pipelineId); }, [pipelineId, props.workspaceId]);

  async function loadBaseOptions() {
    setLoading(true);
    props.onError("");
    try {
      const [channelResponse, pipelineResponse, membershipResponse] = await Promise.all([
        fetchJson(`/connectors/slack/configs/${props.config.id}/channels`, { workspaceId: props.workspaceId }),
        fetchJson("/pipelines", { workspaceId: props.workspaceId }),
        fetchJson("/memberships", { workspaceId: props.workspaceId }),
      ]);
      const fieldsResponse = await fetchJson("/fields?entity=lead", { workspaceId: props.workspaceId });
      if (!channelResponse.ok) throw new Error(getApiErrorMessage(await channelResponse.json()));
      if (!pipelineResponse.ok) throw new Error(getApiErrorMessage(await pipelineResponse.json()));
      if (!membershipResponse.ok) throw new Error(getApiErrorMessage(await membershipResponse.json()));
      if (!fieldsResponse.ok) throw new Error(getApiErrorMessage(await fieldsResponse.json()));
      const channelPayload = await channelResponse.json() as { channels: SlackChannel[] };
      const pipelinePayload = await pipelineResponse.json() as { pipelines: PipelineOption[] };
      const membershipPayload = await membershipResponse.json() as { memberships: MembershipOption[] };
      const fieldsPayload = await fieldsResponse.json() as { fields: FieldDefinition[] };
      setChannels(channelPayload.channels ?? []);
      setLeadFields(fieldsPayload.fields ?? []);
      setPipelines(pipelinePayload.pipelines ?? []);
      setMemberships(membershipPayload.memberships ?? []);
    } catch (caught) {
      props.onError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  async function loadStages(nextPipelineId: string) {
    if (!nextPipelineId) { setStages([]); return; }
    const response = await fetchJson(`/pipelines/${nextPipelineId}/stages`, { workspaceId: props.workspaceId });
    if (!response.ok) return;
    const payload = await response.json() as { stages: StageOption[] };
    setStages(payload.stages ?? []);
  }

  async function saveSlackConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    if (inboundEnabled && !pipelineId) { props.onError(t("slack.error_pipeline_required")); return; }
    if (wonEnabled && !wonChannelId) { props.onError(t("slack.error_won_channel_required")); return; }
    setSaving(true);
    const config = {
      ...props.config.config,
      crm: {
        ...(objectValue(props.config.config.crm)),
        inboundLeads: {
          channelId: inboundChannelId || undefined,
          enabled: inboundEnabled,
          fieldLabels: {
            address: addressFieldLabel.trim() || t("slack.default_field_address"),
            name: nameFieldLabel.trim() || t("slack.default_field_name"),
            phone: phoneFieldLabel.trim() || t("slack.default_field_phone"),
          },
          fieldMappings: fieldMappings.map((mapping) => ({ label: mapping.label.trim(), target: mapping.target })).filter((mapping) => mapping.label && mapping.target),
          ownerMembershipId: ownerMembershipId || undefined,
          pipelineId: pipelineId || undefined,
          sendConfirmation,
          stageId: stageId || undefined,
        },
        leadWonNotification: {
          channelId: wonChannelId || undefined,
          enabled: wonEnabled,
          messageTemplate: messageTemplate.trim() || undefined,
        },
      },
    };
    const response = await fetchJson(`/connectors/configs/${props.config.id}`, { body: { config }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSaving(false);
    if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    props.onUpdated(payload.config);
    setSaved(true);
    setExpanded(false);
  }

  function updateFieldMapping(index: number, patch: Partial<{ label: string; target: string }>) {
    setFieldMappings((current) => current.map((mapping, itemIndex) => itemIndex === index ? { ...mapping, ...patch } : mapping));
  }

  async function testWonMessage() {
    props.onError("");
    if (!wonChannelId) { props.onError(t("slack.error_test_channel_required")); return; }
    setTesting(true);
    const response = await fetchJson(`/connectors/slack/configs/${props.config.id}/test-message`, {
      body: { channelId: wonChannelId, text: messageTemplate.replaceAll("{{lead.title}}", t("slack.sample_lead")).replaceAll("{{lead.value}}", "USD 1,250") },
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    setTesting(false);
    if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
  }

  return (
    <form className="space-y-5" onSubmit={(event) => void saveSlackConfig(event)}>
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="font-semibold">{t("slack.connected_title")}{slackTeamName ? `: ${slackTeamName}` : ""}</div>
            <p className="mt-1 text-emerald-800">{t("slack.connected_description")}</p>
            {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("slack.saved")}</p> : null}
          </div>
          <button className="rounded-lg border border-emerald-200 bg-surface-panel px-4 py-2 text-sm font-medium text-emerald-800" type="button" onClick={() => setExpanded((value) => !value)}>
            {expanded ? t("slack.hide_setup") : t("slack.configure")}
          </button>
        </div>
      </div>

      {!expanded ? null : <>
        {loading ? <p className="text-sm text-text-muted">{t("slack.loading_options")}</p> : null}

        <section className="rounded-2xl border border-surface-border bg-surface-panel p-4">
          <label className="flex items-start gap-3">
            <input checked={inboundEnabled} className="mt-1" type="checkbox" onChange={(event) => setInboundEnabled(event.target.checked)} />
            <span>
              <span className="block font-semibold text-text-primary">{t("slack.inbound_title")}</span>
              <span className="mt-1 block text-sm text-text-muted">{t("slack.inbound_description")}</span>
            </span>
          </label>
          {inboundEnabled ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <SelectField label={t("slack.inbound_channel")} value={inboundChannelId} onChange={setInboundChannelId} options={[{ label: t("slack.any_allowed_channel"), value: "" }, ...channels.map(channelOption)]} />
              <SelectField label={t("slack.crm_pipeline")} value={pipelineId} onChange={(value) => { setPipelineId(value); setStageId(""); }} options={[{ label: t("common.select"), value: "" }, ...pipelines.map((pipeline) => ({ label: pipeline.name, value: pipeline.id }))]} required />
              <SelectField label={t("slack.initial_stage")} value={stageId} onChange={setStageId} options={[{ label: t("slack.first_open_stage"), value: "" }, ...stages.map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
              <SelectField label={t("slack.default_owner")} value={ownerMembershipId} onChange={setOwnerMembershipId} options={[{ label: t("slack.first_active_user"), value: "" }, ...memberships.map((item) => ({ label: item.user?.name || item.user?.email || item.membership.id, value: item.membership.id }))]} />
              <label className="block text-xs font-medium text-text-primary">
                {t("slack.field_name_label")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={nameFieldLabel} onChange={(event) => setNameFieldLabel(event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {t("slack.field_phone_label")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={phoneFieldLabel} onChange={(event) => setPhoneFieldLabel(event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                {t("slack.field_address_label")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={addressFieldLabel} onChange={(event) => setAddressFieldLabel(event.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm text-text-primary md:col-span-2 xl:col-span-4">
                <input checked={sendConfirmation} type="checkbox" onChange={(event) => setSendConfirmation(event.target.checked)} />
                {t("slack.send_confirmation")}
              </label>
              <div className="rounded-xl bg-surface-canvas p-3 text-xs text-text-muted md:col-span-2 xl:col-span-4">
                <div className="font-semibold text-text-primary">{t("slack.expected_format")}</div>
                <pre className="mt-2 whitespace-pre-wrap font-mono">{slackExampleText(nameFieldLabel, phoneFieldLabel, addressFieldLabel, fieldMappings)}</pre>
              </div>
              <div className="space-y-3 rounded-xl border border-surface-border p-3 md:col-span-2 xl:col-span-4">
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="text-sm font-semibold text-text-primary">{t("slack.field_mappings")}</div>
                    <p className="text-xs text-text-muted">{t("slack.field_mappings_description")}</p>
                  </div>
                  <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary" type="button" onClick={() => setFieldMappings((current) => [...current, { label: "", target: "lead.customFields." }])}>{t("slack.add_field_mapping")}</button>
                </div>
                {fieldMappings.length === 0 ? <p className="text-xs text-text-muted">No extra field mappings.</p> : null}
                {fieldMappings.map((mapping, index) => (
                  <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]" key={index}>
                    <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={t("slack.slack_label_placeholder")} value={mapping.label} onChange={(event) => updateFieldMapping(index, { label: event.target.value })} />
                    <select className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={mapping.target} onChange={(event) => updateFieldMapping(index, { target: event.target.value })}>
                      {slackTargetOptions(leadFields).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                    <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-xs font-medium text-text-primary" type="button" onClick={() => setFieldMappings((current) => current.filter((_, itemIndex) => itemIndex !== index))}>{t("common.remove")}</button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl border border-surface-border bg-surface-panel p-4">
          <label className="flex items-start gap-3">
            <input checked={wonEnabled} className="mt-1" type="checkbox" onChange={(event) => setWonEnabled(event.target.checked)} />
            <span>
              <span className="block font-semibold text-text-primary">{t("slack.won_title")}</span>
              <span className="mt-1 block text-sm text-text-muted">{t("slack.won_description")}</span>
            </span>
          </label>
          {wonEnabled ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <SelectField label={t("slack.won_channel")} value={wonChannelId} onChange={setWonChannelId} options={[{ label: t("common.select"), value: "" }, ...channels.map(channelOption)]} required />
              <label className="block text-xs font-medium text-text-primary">
                {t("slack.message")}
                <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={messageTemplate} onChange={(event) => setMessageTemplate(event.target.value)} />
              </label>
              <div className="flex items-end">
                <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm font-medium text-text-primary disabled:opacity-50" disabled={testing} type="button" onClick={() => void testWonMessage()}>
                  {testing ? t("slack.sending") : t("slack.test_notification")}
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <div className="flex flex-wrap justify-end gap-2">
          <button className="rounded-lg bg-action px-5 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
            {saving ? t("common.saving") : t("slack.save_configuration")}
          </button>
        </div>
      </>}
    </form>
  );
}

function channelOption(channel: SlackChannel) {
  return { label: `#${channel.name}${channel.isPrivate ? ` (${t("slack.private_channel")})` : ""}`, value: channel.id };
}

function slackConfig(config: Record<string, unknown>) {
  const crm = objectValue(config.crm);
  const inbound = objectValue(crm.inboundLeads);
  const won = objectValue(crm.leadWonNotification);
  return {
    inbound: {
      channelId: stringValue(inbound.channelId) || stringValue(config.inboundChannelId) || "",
      enabled: booleanValue(inbound.enabled) ?? Boolean(stringValue(config.salesPipelineId)),
      fieldLabels: {
        address: stringValue(objectValue(inbound.fieldLabels).address) || t("slack.default_field_address"),
        name: stringValue(objectValue(inbound.fieldLabels).name) || t("slack.default_field_name"),
        phone: stringValue(objectValue(inbound.fieldLabels).phone) || t("slack.default_field_phone"),
      },
      fieldMappings: arrayValue(inbound.fieldMappings).map((item) => ({ label: stringValue(objectValue(item).label), target: stringValue(objectValue(item).target) })).filter((item) => item.label && item.target),
      ownerMembershipId: stringValue(inbound.ownerMembershipId) || stringValue(config.defaultOwnerMembershipId) || "",
      pipelineId: stringValue(inbound.pipelineId) || stringValue(config.salesPipelineId) || "",
      sendConfirmation: booleanValue(inbound.sendConfirmation) ?? false,
      stageId: stringValue(inbound.stageId) || stringValue(config.salesStageId) || "",
    },
    won: {
      channelId: stringValue(won.channelId) || stringValue(config.wonChannelId) || "",
      enabled: booleanValue(won.enabled) ?? Boolean(stringValue(config.wonChannelId)),
      messageTemplate: stringValue(won.messageTemplate) || "",
    },
  };
}

function slackAppConfig(config: Record<string, unknown>) {
  const app = objectValue(config.slackApp);
  return {
    clientId: stringValue(app.clientId),
    clientSecret: stringValue(app.clientSecret),
    signingSecret: stringValue(app.signingSecret),
  };
}

function slackTargetOptions(leadFields: FieldDefinition[]) {
  return [
    { label: t("common.name"), value: "contact.fullName" },
    { label: t("common.email"), value: "contact.email" },
    { label: t("common.phone"), value: "contact.phone" },
    { label: t("common.address"), value: "contact.address.street" },
    { label: t("common.city"), value: "contact.address.city" },
    { label: t("common.state"), value: "contact.address.state" },
    { label: t("common.country"), value: "contact.address.country" },
    { label: t("common.postal_code"), value: "contact.address.postalCode" },
    { label: t("common.title"), value: "lead.title" },
    { label: t("common.value"), value: "lead.valueAmount" },
    { label: t("common.currency"), value: "lead.valueCurrency" },
    { label: t("common.source"), value: "lead.source" },
    { label: t("common.description"), value: "lead.description" },
    { label: t("common.tags"), value: "lead.tags" },
    ...leadFields.filter((field) => !field.isSystem).map((field) => ({ label: `${t("common.custom_fields")}: ${field.label}`, value: `lead.customFields.${field.key}` })),
  ];
}

function slackExampleText(nameLabel: string, phoneLabel: string, addressLabel: string, mappings: Array<{ label: string; target: string }>) {
  const lines = [
    `${nameLabel || t("slack.default_field_name")}: Maria Silva`,
    `${phoneLabel || t("slack.default_field_phone")}: +1 555 123 4567`,
    `${addressLabel || t("slack.default_field_address")}: 123 Main St`,
  ];
  for (const mapping of mappings) {
    if (!mapping.label.trim()) continue;
    lines.push(`${mapping.label.trim()}: ${slackExampleValue(mapping.target)}`);
  }
  return lines.join("\n");
}

function slackExampleValue(target: string) {
  if (target === "contact.email") return "maria@example.com";
  if (target === "contact.address.postalCode") return "12345";
  if (target === "lead.valueAmount") return "1250";
  if (target === "lead.tags") return "vip, referral";
  return "...";
}

/* -------------------------------------------------------- Google Calendar */

export interface CalendarConnectionSummary {
  calendarId: string | null;
  calendarName: string | null;
  id: string;
  lastErrorCode: string | null;
  lastSyncAt: string | null;
  status: string;
}

function googleCalendarAppConfig(config: Record<string, unknown>) {
  const app = objectValue(config.googleCalendarApp);
  return {
    clientId: stringValue(app.clientId),
    clientSecret: stringValue(app.clientSecret),
    publicUrl: stringValue(app.publicUrl),
    redirectUri: stringValue(app.redirectUri),
    webhookUrl: stringValue(app.webhookUrl),
  };
}

export function GoogleCalendarSetupPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const app = googleCalendarAppConfig(props.config.config);
  const [clientId, setClientId] = useState(app.clientId);
  const [clientSecret, setClientSecret] = useState(app.clientSecret);
  const [publicUrl, setPublicUrl] = useState(app.publicUrl);
  const [redirectUri, setRedirectUri] = useState(app.redirectUri);
  const [webhookUrl, setWebhookUrl] = useState(app.webhookUrl);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [connection, setConnection] = useState<CalendarConnectionSummary | null>(null);
  const [configured, setConfigured] = useState(true);

  useEffect(() => { void loadCalendarStatus(); }, [props.workspaceId]);

  async function loadCalendarStatus() {
    try {
      const response = await fetchJson("/calendar/connections", { workspaceId: props.workspaceId });
      if (!response.ok) return;
      const payload = await response.json() as { configured: boolean; connections: CalendarConnectionSummary[] };
      setConfigured(payload.configured);
      setConnection(payload.connections[0] ?? null);
    } catch { /* Status is advisory; the panel still allows editing credentials. */ }
  }

  async function saveApp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    setSaving(true);
    try {
      const nextConfig = {
        ...props.config.config,
        googleCalendarApp: {
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
          publicUrl: publicUrl.trim() || undefined,
          redirectUri: redirectUri.trim() || undefined,
          webhookUrl: webhookUrl.trim() || undefined,
        },
      };
      const response = await fetchJson(`/connectors/configs/${props.config.id}`, { body: { config: nextConfig }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
      const payload = await response.json() as { config: ConnectorInstance };
      props.onUpdated(payload.config);
      const nextApp = googleCalendarAppConfig(payload.config.config);
      setClientId(nextApp.clientId);
      setClientSecret(nextApp.clientSecret);
      setPublicUrl(nextApp.publicUrl);
      setRedirectUri(nextApp.redirectUri);
      setWebhookUrl(nextApp.webhookUrl);
      setSaved(true);
      await loadCalendarStatus();
    } catch { props.onError(t("error.request_failed")); }
    finally { setSaving(false); }
  }

  async function connectCalendar() {
    props.onError("");
    setConnecting(true);
    try {
      const response = await fetchJson("/calendar/oauth/start", { csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
      const payload = await response.json() as { url: string };
      window.location.assign(payload.url);
    } catch { props.onError(t("error.request_failed")); }
    finally { setConnecting(false); }
  }

  async function syncNow() {
    props.onError("");
    setSyncing(true);
    try {
      const response = await fetchJson("/calendar/sync", { csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
      await loadCalendarStatus();
    } catch { props.onError(t("error.request_failed")); }
    finally { setSyncing(false); }
  }

  const effectiveRedirect = redirectUri || (publicUrl ? `${publicUrl.replace(/\/+$/, "")}/api/calendar/oauth/callback` : "");
  const statusLabel = connection ? t(`calendar.status_${connection.status}`) : "";
  const statusKnown = connection && t(`calendar.status_${connection.status}`) !== `calendar.status_${connection.status}`;

  return (
    <div className="grid gap-4">
      <form className="rounded-2xl border border-surface-border bg-surface-panel p-4" onSubmit={(event) => void saveApp(event)}>
        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <h4 className="font-semibold text-text-primary">Google Cloud OAuth client</h4>
            <p className="mt-1 text-sm text-text-muted">These credentials enable the per-user calendar connection. Each teammate connects their own Google account in Preferences &gt; My calendar.</p>
            {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">Credentials saved.</p> : null}
            {!configured ? <p className="mt-2 text-xs font-semibold text-amber-700">Not configured yet. Save the client ID and secret to enable connections.</p> : null}
          </div>
          <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
            {saving ? t("common.saving") : t("common.save")}
          </button>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="block text-xs font-medium text-text-primary">
            OAuth Client ID
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={clientId} onChange={(event) => setClientId(event.target.value)} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            OAuth Client Secret
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="********" type="password" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            CRM Public URL (optional)
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="https://crm.example.com" value={publicUrl} onChange={(event) => setPublicUrl(event.target.value)} />
          </label>
          <label className="block text-xs font-medium text-text-primary">
            Redirect URI (optional)
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="Auto-derived from the public URL" value={redirectUri} onChange={(event) => setRedirectUri(event.target.value)} />
          </label>
          <label className="block text-xs font-medium text-text-primary md:col-span-2">
            Webhook URL (optional — enables push notifications)
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="https://crm.example.com/api/calendar/google/webhook" value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} />
          </label>
        </div>
        {effectiveRedirect ? (
          <div className="mt-4 rounded-xl bg-surface-canvas p-3 text-xs text-text-muted">
            <div className="font-semibold text-text-primary">Authorized redirect URI (Google Cloud Console)</div>
            <code className="mt-2 block break-all rounded-lg bg-surface-panel px-3 py-2 font-mono text-[11px] text-text-primary">{effectiveRedirect}</code>
          </div>
        ) : null}
      </form>

      <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h4 className="font-semibold text-text-primary">My Google Calendar</h4>
            <p className="mt-1 text-sm text-text-muted">
              {connection && statusKnown ? `${statusLabel}${connection.calendarName ? ` — ${connection.calendarName}` : ""}${connection.lastSyncAt ? ` — ${t("connector.last_sync")}: ${new Date(connection.lastSyncAt).toLocaleString()}` : ""}` : "Connect your own Google account to receive CRM activities and reminders on your phone."}
            </p>
            {connection?.lastErrorCode ? <p className="mt-1 text-xs text-amber-700">{connection.lastErrorCode}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={connecting || !configured} type="button" onClick={() => void connectCalendar()}>
              {connecting ? t("common.loading") : connection ? "Reconnect my calendar" : "Connect my calendar"}
            </button>
            <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary disabled:opacity-50" disabled={syncing || !connection || connection.status !== "connected"} type="button" onClick={() => void syncNow()}>
              {syncing ? t("common.loading") : t("connector.sync")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- Generic fields */

export function GenericConfigFieldsForm(props: { config: ConnectorInstance; definition: { configFields: Array<{ key: string; label: string; options?: string[]; required: boolean; type: string }> }; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    const form = new FormData(event.currentTarget);
    const nextConfig: Record<string, string> = {};
    for (const field of props.definition.configFields) {
      const value = String(form.get(field.key) ?? "").trim();
      if (field.required && !value) { props.onError(`${field.label}: ${t("common.required")}`); return; }
      if (value) nextConfig[field.key] = value;
    }
    setSaving(true);
    const response = await fetchJson(`/connectors/configs/${props.config.id}`, {
      body: { config: { ...props.config.config, ...nextConfig } },
      csrf: true,
      method: "PATCH",
      workspaceId: props.workspaceId,
    });
    setSaving(false);
    if (!response.ok) { props.onError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    props.onUpdated(payload.config);
    setSaved(true);
  }

  return (
    <form className="rounded-2xl border border-surface-border bg-surface-panel p-4" onSubmit={(event) => void save(event)}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <h4 className="font-semibold text-text-primary">Account settings</h4>
          <p className="mt-1 text-sm text-text-muted">Connection parameters for this integration.</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">Settings saved.</p> : null}
        </div>
        <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {props.definition.configFields.map((field) => (
          <label className="block text-xs font-medium text-text-primary" key={field.key}>
            {field.label}{field.required ? " *" : ""}
            {field.options ? (
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={String(props.config.config?.[field.key] ?? "")} name={field.key} required={field.required}>
                <option value="">{t("common.select")}</option>
                {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            ) : (
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={String(props.config.config?.[field.key] ?? "")} name={field.key} required={field.required} type={field.type === "password" ? "password" : "text"} />
            )}
          </label>
        ))}
      </div>
    </form>
  );
}
