import { apiBaseUrl, fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

interface ConnectorDefinition { configFields: Array<{ key: string; label: string; options?: string[]; required: boolean; type: string }>; description: string; icon: string; key: string; label: string; oauthRequired: boolean; provider: string; status: string; supports: string[] }
interface ConnectorInstance { config: Record<string, unknown>; connectorKey: string; createdAt: string; enabled: boolean; id: string; label: string; lastError: string | null; lastSyncAt: string | null; status: string; updatedAt: string; workspaceId: string }
interface SlackChannel { id: string; isPrivate: boolean; name: string }
interface FieldDefinition { id: string; isSystem?: boolean; key: string; label: string }
interface PipelineOption { id: string; name: string }
interface StageOption { id: string; name: string; type?: string }
interface MembershipOption { membership: { id: string }; user?: { email?: string; name?: string } }
interface JobberDataRow { clientName?: string | null; contactName?: string | null; email?: string | null; invoiceNumber?: string | null; invoiceStatus?: string | null; jobNumber?: string | null; jobStatus?: string | null; jobberId: string; name?: string | null; phone?: string | null; requestStatus?: string | null; source?: string | null; subject?: string | null; syncedAt?: string; title?: string | null; visitStatus?: string | null }

export function ConnectorsPage(props: { workspaceId: string }) {
  const [registry, setRegistry] = useState<ConnectorDefinition[]>([]);
  const [configs, setConfigs] = useState<ConnectorInstance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);

  useEffect(() => { void loadAll(); }, [props.workspaceId]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [registryResponse, configsResponse] = await Promise.all([
        fetchJson("/connectors/registry", { workspaceId: props.workspaceId }),
        fetchJson("/connectors/configs", { workspaceId: props.workspaceId }),
      ]);
      if (!registryResponse.ok) { setError(getApiErrorMessage(await registryResponse.json())); return; }
      if (!configsResponse.ok) { setError(getApiErrorMessage(await configsResponse.json())); return; }
      const registryPayload = await registryResponse.json() as { connectors: ConnectorDefinition[] };
      const configsPayload = await configsResponse.json() as { configs: ConnectorInstance[] };
      setRegistry(registryPayload.connectors ?? []);
      setConfigs(configsPayload.configs ?? []);
    } catch { setError(t("error.request_failed")); }
    finally { setLoading(false); }
  }

  async function addConnector(def: ConnectorDefinition, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const form = new FormData(event.currentTarget);
    const config: Record<string, string> = {};
    for (const field of def.configFields) {
      const value = String(form.get(field.key) ?? "").trim();
      if (field.required && !value) {
        setError(`${field.label}: ${t("common.required")}`);
        return;
      }
      if (value) config[field.key] = value;
    }

    const response = await fetchJson("/connectors/configs", {
      body: { connectorKey: def.key, label: def.label, config },
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    setConfigs((current) => [...current, payload.config]);

    if (def.oauthRequired) {
      await initiateOAuth(payload.config.id);
    }
  }

  async function initiateOAuth(connectorConfigId: string) {
    setConnecting(connectorConfigId);
    setError("");
    try {
      const response = await fetchJson("/connectors/oauth/initiate", {
        body: { connectorConfigId },
        csrf: true,
        method: "POST",
        workspaceId: props.workspaceId,
      });
      if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
      const payload = await response.json() as { authorizationUrl: string };
      window.location.href = payload.authorizationUrl;
    } catch { setError(t("error.request_failed")); }
    finally { setConnecting(null); }
  }

  async function syncConnector(id: string) {
    setSyncing(id);
    setError("");
    try {
      const response = await fetchJson(`/connectors/configs/${id}/sync`, { csrf: true, method: "POST", workspaceId: props.workspaceId });
      if (!response.ok) { setError(getApiErrorMessage(await response.json())); setSyncing(null); return; }
      const summary = await response.json();
      setConfigs((current) => current.map((c) => c.id === id ? { ...c, config: { ...c.config, jobber: { ...objectValue(c.config.jobber), account: objectValue(summary.account), lastSyncSummary: summary, readOnly: true } }, lastSyncAt: new Date().toISOString(), status: "connected" } : c));
    } catch { setError(t("error.request_failed")); }
    finally { setSyncing(null); }
  }

  async function updateConnectorConfig(config: ConnectorInstance, def: ConnectorDefinition | undefined, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!def) return;
    setError("");
    const form = new FormData(event.currentTarget);
    const nextConfig: Record<string, string> = {};
    for (const field of def.configFields) {
      const value = String(form.get(field.key) ?? "").trim();
      if (field.required && !value) {
        setError(`${field.label}: ${t("common.required")}`);
        return;
      }
      if (value) nextConfig[field.key] = value;
    }
    const response = await fetchJson(`/connectors/configs/${config.id}`, {
      body: { config: { ...config.config, ...nextConfig } },
      csrf: true,
      method: "PATCH",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
    const payload = await response.json() as { config: ConnectorInstance };
    setConfigs((current) => current.map((item) => item.id === config.id ? payload.config : item));
  }

  async function removeConnector(id: string) {
    if (!confirm(t("connector.remove_confirm"))) return;
    const response = await fetchJson(`/connectors/configs/${id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) { setError(getApiErrorMessage(await response.json())); return; }
    setConfigs((current) => current.filter((c) => c.id !== id));
  }

  const availableConnectors = registry.filter(
    (def) => !configs.some((config) => config.connectorKey === def.key),
  );

  if (loading) return <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{t("nav.settings")} — {t("connector.title")}</h2>
        <p className="mt-2 text-sm text-slate-500">{t("connector.description")}</p>
      </div>

      {error ? <Banner tone="danger">{error}</Banner> : null}

      <section className="rounded-[24px] border border-surface-border bg-white p-6 shadow-sm">
        <h3 className="text-lg font-semibold">{t("connector.connected")}</h3>
        {configs.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">{t("connector.no_connectors")}</p>
        ) : (
          <div className="mt-4 space-y-3">
            {configs.map((config) => {
              const def = registry.find((c) => c.key === config.connectorKey);
              return (
                <div className="flex flex-col gap-4 rounded-xl border border-surface-border bg-slate-50 p-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between" key={config.id}>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="text-2xl">{def?.icon ?? "🔌"}</span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">{config.label}</span>
                        <StatusBadge status={config.status} />
                      </div>
                      <p className="break-words text-xs text-slate-500">{config.connectorKey}{config.lastSyncAt ? ` · ${t("connector.last_sync")}: ${new Date(config.lastSyncAt).toLocaleString()}` : ""}</p>
                      {config.lastError ? <p className="mt-1 text-xs text-red-600">{config.lastError}</p> : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {def?.oauthRequired && config.status !== "connected" ? (
                      <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={connecting === config.id} type="button" onClick={() => void initiateOAuth(config.id)}>
                        {connecting === config.id ? t("common.loading") : t("connector.connect")}
                      </button>
                    ) : null}
                    {config.connectorKey !== "slack" ? (
                      <button className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm text-slate-700 disabled:opacity-50" disabled={syncing === config.id || (def?.oauthRequired && config.status !== "connected")} type="button" onClick={() => void syncConnector(config.id)}>
                        {syncing === config.id ? t("common.loading") : t("connector.sync")}
                      </button>
                    ) : null}
                    <button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" type="button" onClick={() => void removeConnector(config.id)}>{t("common.remove")}</button>
                  </div>
                  {config.connectorKey === "slack" ? (
                    <div className="w-full space-y-4 border-t border-surface-border pt-4">
                      <SlackAppCredentialsPanel config={config} workspaceId={props.workspaceId} onError={setError} onUpdated={(next) => setConfigs((current) => current.map((item) => item.id === next.id ? next : item))} />
                      {config.status === "connected" ? <SlackSetupPanel config={config} workspaceId={props.workspaceId} onError={setError} onUpdated={(next) => setConfigs((current) => current.map((item) => item.id === next.id ? next : item))} /> : null}
                    </div>
                  ) : config.connectorKey === "jobber" ? (
                    <div className="w-full space-y-4 border-t border-surface-border pt-4">
                      <JobberAppCredentialsPanel config={config} workspaceId={props.workspaceId} onError={setError} onUpdated={(next) => setConfigs((current) => current.map((item) => item.id === next.id ? next : item))} />
                      <JobberSyncSummaryPanel config={config} />
                      <JobberDataPanel config={config} workspaceId={props.workspaceId} />
                    </div>
                  ) : def?.configFields.length ? (
                    <form className="grid w-full gap-3 border-t border-surface-border pt-4 md:grid-cols-2 xl:grid-cols-3" onSubmit={(event) => void updateConnectorConfig(config, def, event)}>
                      {def.configFields.map((field) => (
                        <label className="block text-xs font-medium text-slate-700" key={field.key}>
                          {field.label}{field.required ? " *" : ""}
                          {field.options ? (
                            <select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" defaultValue={String(config.config?.[field.key] ?? "")} name={field.key} required={field.required}>
                              <option value="">{t("common.select")}</option>
                              {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                            </select>
                          ) : (
                            <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" defaultValue={String(config.config?.[field.key] ?? "")} name={field.key} required={field.required} type={field.type === "password" ? "password" : "text"} />
                          )}
                        </label>
                      ))}
                      <div className="flex items-end">
                        <button className="w-full rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" type="submit">
                          {t("common.save")}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {availableConnectors.length > 0 ? (
        <section className="rounded-[24px] border border-surface-border bg-white p-6 shadow-sm">
          <h3 className="text-lg font-semibold">{t("connector.available")}</h3>
          <p className="mt-1 text-sm text-slate-500">{t("connector.available_description")}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {availableConnectors.map((def) => (
              <form className="rounded-xl border border-surface-border bg-slate-50 p-4" key={def.key} onSubmit={(event) => void addConnector(def, event)}>
                <div className="flex items-start justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="text-2xl">{def.icon}</span>
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">{def.label}</div>
                      <div className="mt-1 text-xs text-slate-500">{def.description}</div>
                    </div>
                  </div>
                </div>
                {def.key === "slack" ? (
                  <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900">
                    <div className="font-semibold">{t("slack.connect_first_title")}</div>
                    <p className="mt-2 text-blue-800">{t("slack.connect_first_description")}</p>
                    <ul className="mt-3 space-y-1 text-xs text-blue-800">
                      <li>{t("slack.capability_inbound")}</li>
                      <li>{t("slack.capability_won")}</li>
                      <li>{t("slack.capability_platform")}</li>
                    </ul>
                  </div>
                ) : def.key === "jobber" ? (
                  <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-900">
                    <div className="font-semibold">{t("jobber.connect_first_title")}</div>
                    <p className="mt-2 text-emerald-800">{t("jobber.connect_first_description")}</p>
                    <ul className="mt-3 space-y-1 text-xs text-emerald-800">
                      <li>{t("jobber.capability_read_only")}</li>
                      <li>{t("jobber.capability_compare")}</li>
                      <li>{t("jobber.capability_reports")}</li>
                    </ul>
                  </div>
                ) : def.configFields.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {def.configFields.map((field) => (
                      <label className="block text-xs font-medium text-slate-700" key={field.key}>
                        {field.label}{field.required ? " *" : ""}
                        {field.options ? (
                          <select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" name={field.key} required={field.required}>
                            <option value="">{t("common.select")}</option>
                            {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
                          </select>
                        ) : (
                          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" name={field.key} required={field.required} type={field.type === "password" ? "password" : "text"} />
                        )}
                      </label>
                    ))}
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-1">
                  {def.supports.map((support) => <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-slate-600" key={support}>{support}</span>)}
                  {def.oauthRequired ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-700">OAuth</span> : null}
                </div>
                <button className="mt-4 w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white" type="submit">
                  {def.oauthRequired ? t("connector.add_and_connect") : t("connector.add_connector")}
                </button>
              </form>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function JobberAppCredentialsPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const app = jobberAppConfig(props.config.config);
  const ops = jobberOpsConfig(props.config.config);
  const urls = jobberProductionUrls();
  const [clientId, setClientId] = useState(app.clientId);
  const [clientSecret, setClientSecret] = useState(app.clientSecret);
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [pipelineId, setPipelineId] = useState(ops.pipelineId);
  const [scheduledStageId, setScheduledStageId] = useState(ops.scheduledStageId);
  const [completedStageId, setCompletedStageId] = useState(ops.completedStageId);
  const [recurringStageId, setRecurringStageId] = useState(ops.recurringStageId);
  const [recurringTag, setRecurringTag] = useState(ops.recurringTag || "recurring");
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
        redirectUri: urls.redirectUri,
      },
      jobberOps: {
        completedStageId: completedStageId || undefined,
        pipelineId: pipelineId || undefined,
        recurringStageId: recurringStageId || undefined,
        recurringTag: recurringTag.trim() || "recurring",
        scheduledStageId: scheduledStageId || undefined,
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
    setSaved(true);
  }

  return (
    <form className="rounded-2xl border border-surface-border bg-white p-4" onSubmit={(event) => void saveJobberApp(event)}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <h4 className="font-semibold text-slate-900">{t("jobber.app_credentials_title")}</h4>
          <p className="mt-1 text-sm text-slate-500">{t("jobber.app_credentials_description")}</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("jobber.app_credentials_saved")}</p> : null}
        </div>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="block text-xs font-medium text-slate-700">
          {t("jobber.client_id")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={clientId} onChange={(event) => setClientId(event.target.value)} />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          {t("jobber.client_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} placeholder="********" type="password" />
        </label>
      </div>
      <div className="mt-4">
        <CopyUrlBox label={t("jobber.oauth_redirect_url")} value={urls.redirectUri} />
      </div>
      <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
        <h5 className="text-sm font-semibold text-emerald-950">Jobber service progress stages</h5>
        <p className="mt-1 text-xs text-emerald-800">Choose where CRM leads should move when Jobber shows a service scheduled or completed. Jobber Ops will still ask for manual confirmation.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <SelectField label="Sales pipeline" value={pipelineId} onChange={(value) => { setPipelineId(value); setScheduledStageId(""); setCompletedStageId(""); setRecurringStageId(""); }} options={[{ label: t("common.select"), value: "" }, ...pipelines.map((pipeline) => ({ label: pipeline.name, value: pipeline.id }))]} />
          <SelectField label="Service scheduled stage" value={scheduledStageId} onChange={setScheduledStageId} options={[{ label: t("common.select"), value: "" }, ...stages.filter((stage) => stage.type !== "lost").map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <SelectField label="Service completed stage" value={completedStageId} onChange={setCompletedStageId} options={[{ label: t("common.select"), value: "" }, ...stages.filter((stage) => stage.type !== "lost").map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <SelectField label="Active recurring stage" value={recurringStageId} onChange={setRecurringStageId} options={[{ label: t("common.select"), value: "" }, ...stages.filter((stage) => stage.type !== "lost").map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
          <label className="block text-xs font-medium text-slate-700">
            Recurring tag
            <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={recurringTag} onChange={(event) => setRecurringTag(event.target.value)} />
          </label>
        </div>
      </div>
    </form>
  );
}

function JobberSyncSummaryPanel(props: { config: ConnectorInstance }) {
  const jobber = objectValue(props.config.config.jobber);
  const summary = objectValue(jobber.lastSyncSummary);
  const counts = objectValue(summary.sampleCounts);
  const account = objectValue(jobber.account);
  const errors = objectValue(summary.errors);
  if (!Object.keys(summary).length) {
    return <div className="rounded-2xl border border-dashed border-surface-border bg-white p-4 text-sm text-slate-500">{t("jobber.no_sync_yet")}</div>;
  }
  return (
    <div className="rounded-2xl border border-surface-border bg-white p-4">
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div>
          <h4 className="font-semibold text-slate-900">{t("jobber.last_sync_summary")}</h4>
          <p className="text-sm text-slate-500">{stringValue(account.name) || t("jobber.connected_account")}</p>
        </div>
        <span className="text-xs text-slate-500">{stringValue(summary.fetchedAt) ? new Date(stringValue(summary.fetchedAt)).toLocaleString() : ""}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {jobberSummaryCards.map(({ key, label }) => (
          <div className="rounded-xl bg-slate-50 p-3" key={key}>
            <div className="text-xs font-medium text-slate-500">{t(label)}</div>
            <div className="mt-1 text-xl font-semibold text-slate-900">{String(counts[key] ?? 0)}</div>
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
      <p className="mt-3 text-xs text-slate-500">{t("jobber.read_only_notice")}</p>
    </div>
  );
}

function JobberDataPanel(props: { config: ConnectorInstance; workspaceId: string }) {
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
    <div className="rounded-2xl border border-surface-border bg-white p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h4 className="font-semibold text-slate-900">Jobber data</h4>
          <p className="text-sm text-slate-500">Persisted read-only records imported from Jobber.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {jobberSummaryCards.map((item) => (
            <button className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${entity === item.key ? "border-slate-900 bg-slate-900 text-white" : "border-surface-border bg-white text-slate-600"}`} key={item.key} type="button" onClick={() => setEntity(item.key)}>
              {t(item.label)}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-surface-border">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2">Name / Title</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Client</th>
              <th className="px-3 py-2">Contact</th>
              <th className="px-3 py-2">Jobber ID</th>
              <th className="px-3 py-2">Synced</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td className="px-3 py-6 text-center text-slate-400" colSpan={6}>{t("common.loading")}</td></tr> : null}
            {!loading && rows.length === 0 ? <tr><td className="px-3 py-6 text-center text-slate-400" colSpan={6}>No imported Jobber records yet. Run Sync after connecting OAuth.</td></tr> : null}
            {!loading ? rows.map((row) => (
              <tr key={row.jobberId}>
                <td className="max-w-[220px] truncate px-3 py-2 font-medium text-slate-900">{jobberRowTitle(row)}</td>
                <td className="px-3 py-2 text-slate-600">{jobberRowStatus(row)}</td>
                <td className="px-3 py-2 text-slate-600">{row.clientName ?? "-"}</td>
                <td className="px-3 py-2 text-slate-600">{[row.contactName, row.email, row.phone].filter(Boolean).join(" · ") || "-"}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-slate-500">{row.jobberId}</td>
                <td className="px-3 py-2 text-slate-500">{row.syncedAt ? new Date(row.syncedAt).toLocaleString() : "-"}</td>
              </tr>
            )) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SlackAppCredentialsPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
  const app = slackAppConfig(props.config.config);
  const urls = slackProductionUrls();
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
        redirectUri: urls.redirectUri,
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
    <form className="rounded-2xl border border-surface-border bg-white p-4" onSubmit={(event) => void saveSlackApp(event)}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <h4 className="font-semibold text-slate-900">{t("slack.app_credentials_title")}</h4>
          <p className="mt-1 text-sm text-slate-500">{t("slack.app_credentials_description")}</p>
          {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("slack.app_credentials_saved")}</p> : null}
        </div>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <label className="block text-xs font-medium text-slate-700">
          {t("slack.client_id")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder="123456789.123456789" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          {t("slack.client_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} placeholder="********" type="password" />
        </label>
        <label className="block text-xs font-medium text-slate-700">
          {t("slack.signing_secret")}
          <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={signingSecret} onChange={(event) => setSigningSecret(event.target.value)} placeholder="********" type="password" />
        </label>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <CopyUrlBox label={t("slack.oauth_redirect_url")} value={urls.redirectUri} />
        <CopyUrlBox label={t("slack.event_request_url")} value={urls.eventUri} />
      </div>
    </form>
  );
}

function CopyUrlBox(props: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
      <div className="font-semibold text-slate-800">{props.label}</div>
      <code className="mt-2 block break-all rounded-lg bg-white px-3 py-2 text-[11px] text-slate-700">{props.value}</code>
    </div>
  );
}

function StatusBadge(props: { status: string }) {
  const colors: Record<string, string> = { connected: "bg-emerald-100 text-emerald-700", disconnected: "bg-slate-100 text-slate-600", connecting: "bg-amber-100 text-amber-700", error: "bg-red-100 text-red-700" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100"}`}>{props.status}</span>;
}

function SlackSetupPanel(props: { config: ConnectorInstance; onError: (message: string) => void; onUpdated: (config: ConnectorInstance) => void; workspaceId: string }) {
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

  function addFieldMapping() {
    setFieldMappings((current) => [...current, { label: "", target: "lead.customFields." }]);
  }

  function removeFieldMapping(index: number) {
    setFieldMappings((current) => current.filter((_, itemIndex) => itemIndex !== index));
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
    <form className="w-full space-y-5 border-t border-surface-border pt-4" onSubmit={(event) => void saveSlackConfig(event)}>
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="font-semibold">{t("slack.connected_title")}{slackTeamName ? `: ${slackTeamName}` : ""}</div>
            <p className="mt-1 text-emerald-800">{t("slack.connected_description")}</p>
            {saved ? <p className="mt-2 text-xs font-semibold text-emerald-700">{t("slack.saved")}</p> : null}
          </div>
          <button className="rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm font-medium text-emerald-800" type="button" onClick={() => setExpanded((value) => !value)}>
            {expanded ? t("slack.hide_setup") : t("slack.configure")}
          </button>
        </div>
      </div>

      {!expanded ? null : <>
      {loading ? <p className="text-sm text-slate-500">{t("slack.loading_options")}</p> : null}

      <section className="rounded-2xl border border-surface-border bg-white p-4">
        <label className="flex items-start gap-3">
          <input checked={inboundEnabled} className="mt-1" type="checkbox" onChange={(event) => setInboundEnabled(event.target.checked)} />
          <span>
            <span className="block font-semibold text-slate-900">{t("slack.inbound_title")}</span>
            <span className="mt-1 block text-sm text-slate-500">{t("slack.inbound_description")}</span>
          </span>
        </label>
        {inboundEnabled ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <SelectField label={t("slack.inbound_channel")} value={inboundChannelId} onChange={setInboundChannelId} options={[{ label: t("slack.any_allowed_channel"), value: "" }, ...channels.map(channelOption)]} />
            <SelectField label={t("slack.crm_pipeline")} value={pipelineId} onChange={(value) => { setPipelineId(value); setStageId(""); }} options={[{ label: t("common.select"), value: "" }, ...pipelines.map((pipeline) => ({ label: pipeline.name, value: pipeline.id }))]} required />
            <SelectField label={t("slack.initial_stage")} value={stageId} onChange={setStageId} options={[{ label: t("slack.first_open_stage"), value: "" }, ...stages.map((stage) => ({ label: `${stage.name}${stage.type ? ` (${stage.type})` : ""}`, value: stage.id }))]} />
            <SelectField label={t("slack.default_owner")} value={ownerMembershipId} onChange={setOwnerMembershipId} options={[{ label: t("slack.first_active_user"), value: "" }, ...memberships.map((item) => ({ label: item.user?.name || item.user?.email || item.membership.id, value: item.membership.id }))]} />
            <label className="block text-xs font-medium text-slate-700">
              {t("slack.field_name_label")}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={nameFieldLabel} onChange={(event) => setNameFieldLabel(event.target.value)} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              {t("slack.field_phone_label")}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={phoneFieldLabel} onChange={(event) => setPhoneFieldLabel(event.target.value)} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              {t("slack.field_address_label")}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={addressFieldLabel} onChange={(event) => setAddressFieldLabel(event.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2 xl:col-span-4">
              <input checked={sendConfirmation} type="checkbox" onChange={(event) => setSendConfirmation(event.target.checked)} />
              {t("slack.send_confirmation")}
            </label>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 md:col-span-2 xl:col-span-4">
              <div className="font-semibold text-slate-800">{t("slack.expected_format")}</div>
              <pre className="mt-2 whitespace-pre-wrap">{slackExampleText(nameFieldLabel, phoneFieldLabel, addressFieldLabel, fieldMappings)}</pre>
            </div>
            <div className="space-y-3 rounded-xl border border-surface-border p-3 md:col-span-2 xl:col-span-4">
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{t("slack.field_mappings")}</div>
                  <p className="text-xs text-slate-500">{t("slack.field_mappings_description")}</p>
                </div>
                <button className="rounded-lg border border-surface-border bg-white px-3 py-1.5 text-xs font-medium text-slate-700" type="button" onClick={addFieldMapping}>{t("slack.add_field_mapping")}</button>
              </div>
              {fieldMappings.length === 0 ? <p className="text-xs text-slate-500">{t("slack.no_field_mappings")}</p> : null}
              {fieldMappings.map((mapping, index) => (
                <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]" key={index}>
                  <input className="rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" placeholder={t("slack.slack_label_placeholder")} value={mapping.label} onChange={(event) => updateFieldMapping(index, { label: event.target.value })} />
                  <select className="rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={mapping.target} onChange={(event) => updateFieldMapping(index, { target: event.target.value })}>
                    {slackTargetOptions(leadFields).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <button className="rounded-lg border border-surface-border bg-white px-3 py-2 text-xs font-medium text-slate-700" type="button" onClick={() => removeFieldMapping(index)}>{t("common.remove")}</button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-surface-border bg-white p-4">
        <label className="flex items-start gap-3">
          <input checked={wonEnabled} className="mt-1" type="checkbox" onChange={(event) => setWonEnabled(event.target.checked)} />
          <span>
            <span className="block font-semibold text-slate-900">{t("slack.won_title")}</span>
            <span className="mt-1 block text-sm text-slate-500">{t("slack.won_description")}</span>
          </span>
        </label>
        {wonEnabled ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <SelectField label={t("slack.won_channel")} value={wonChannelId} onChange={setWonChannelId} options={[{ label: t("common.select"), value: "" }, ...channels.map(channelOption)]} required />
            <label className="block text-xs font-medium text-slate-700">
              {t("slack.message")}
              <input className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" value={messageTemplate} onChange={(event) => setMessageTemplate(event.target.value)} />
            </label>
            <div className="flex items-end">
              <button className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50" disabled={testing} type="button" onClick={() => void testWonMessage()}>
                {testing ? t("slack.sending") : t("slack.test_notification")}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <div className="flex flex-wrap justify-end gap-2">
        <button className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving} type="submit">
          {saving ? t("common.saving") : t("slack.save_configuration")}
        </button>
      </div>
      </>}
    </form>
  );
}

function SelectField(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; required?: boolean; value: string }) {
  return (
    <label className="block text-xs font-medium text-slate-700">
      {props.label}{props.required ? " *" : ""}
      <select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm" required={props.required} value={props.value} onChange={(event) => props.onChange(event.target.value)}>
        {props.options.map((option) => <option key={option.value || option.label} value={option.value}>{option.label}</option>)}
      </select>
    </label>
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

function slackProductionUrls() {
  const base = new URL(apiBaseUrl, window.location.origin).toString().replace(/\/$/, "");
  return {
    eventUri: `${base}/connectors/slack/events`,
    redirectUri: `${base}/connectors/slack/callback`,
  };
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
  return {
    completedStageId: stringValue(ops.completedStageId),
    pipelineId: stringValue(ops.pipelineId),
    recurringStageId: stringValue(ops.recurringStageId),
    recurringTag: stringValue(ops.recurringTag),
    scheduledStageId: stringValue(ops.scheduledStageId),
  };
}

function jobberProductionUrls() {
  const base = new URL(apiBaseUrl, window.location.origin).toString().replace(/\/$/, "");
  return { redirectUri: `${base}/connectors/jobber/callback` };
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

function booleanValue(value: unknown) { return typeof value === "boolean" ? value : undefined; }
function arrayValue(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function objectValue(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringValue(value: unknown) { return typeof value === "string" ? value.trim() : ""; }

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

function Banner(props: { children: string; tone?: "danger" }) {
  return <div className={`rounded-xl border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{props.children}</div>;
}

function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload) {
    const message = String((payload as { message?: unknown }).message);
    return translateConnectorError(message);
  }
  if (payload && typeof payload === "object" && "error" in payload) {
    const error = String((payload as { error?: unknown }).error);
    return translateConnectorError(error);
  }
  return t("error.request_failed");
}

function translateConnectorError(code: string) {
  const translated = t(`connector.error.${code}`);
  return translated === `connector.error.${code}` ? code : translated;
}
