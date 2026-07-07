import { fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

interface ConnectorDefinition { configFields: Array<{ key: string; label: string; options?: string[]; required: boolean; type: string }>; description: string; icon: string; key: string; label: string; oauthRequired: boolean; provider: string; status: string; supports: string[] }
interface ConnectorInstance { connectorKey: string; createdAt: string; enabled: boolean; id: string; label: string; lastError: string | null; lastSyncAt: string | null; status: string; updatedAt: string; workspaceId: string }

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
      setConfigs((current) => current.map((c) => c.id === id ? { ...c, lastSyncAt: new Date().toISOString(), status: "connected" } : c));
    } catch { setError(t("error.request_failed")); }
    finally { setSyncing(null); }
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
                <div className="flex flex-col gap-4 rounded-xl border border-surface-border bg-slate-50 p-4 lg:flex-row lg:items-center lg:justify-between" key={config.id}>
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
                    <button className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm text-slate-700 disabled:opacity-50" disabled={syncing === config.id || (def?.oauthRequired && config.status !== "connected")} type="button" onClick={() => void syncConnector(config.id)}>
                      {syncing === config.id ? t("common.loading") : t("connector.sync")}
                    </button>
                    <button className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600" type="button" onClick={() => void removeConnector(config.id)}>{t("common.remove")}</button>
                  </div>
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
                {def.configFields.length > 0 ? (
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

function StatusBadge(props: { status: string }) {
  const colors: Record<string, string> = { connected: "bg-emerald-100 text-emerald-700", disconnected: "bg-slate-100 text-slate-600", connecting: "bg-amber-100 text-amber-700", error: "bg-red-100 text-red-700" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100"}`}>{props.status}</span>;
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
