import { fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useRef, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { findCategory, type IntegrationEntry, type IntegrationUrlToken } from "./catalog";
import {
  ConnectorInstance,
  ConnectionState,
  DirectionDiagram,
  IntegrationLogo,
  RegistryDefinition,
  SectionCard,
  SetupGuide,
  StatusPill,
  connectionStateLabel,
  objectValue,
  primaryActionLabel,
  useLocalized,
} from "./parts";
import {
  GenericConfigFieldsForm,
  GoogleCalendarSetupPanel,
  JobberAppCredentialsPanel,
  JobberDataPanel,
  JobberSyncSummaryPanel,
  QuoSetupPanel,
  SlackAppCredentialsPanel,
  SlackSetupPanel,
  getApiErrorMessage,
  integrationUrls,
} from "./setup-panels";

type DetailTab = "overview" | "how" | "setup" | "help";

export function IntegrationDetailView(props: {
  configs: ConnectorInstance[];
  definition: RegistryDefinition;
  entry: IntegrationEntry;
  initialTab?: DetailTab;
  onBack: () => void;
  onConfigCreated: (config: ConnectorInstance) => void;
  onConfigRemoved: (id: string) => void;
  onConfigUpdated: (config: ConnectorInstance) => void;
  onError: (message: string) => void;
  onOpenHub: () => void;
  state: ConnectionState;
  workspaceId: string;
}) {
  const l = useLocalized();
  const [tab, setTab] = useState<DetailTab>(props.initialTab ?? "overview");
  const category = findCategory(props.entry.category);
  const tabs: Array<{ value: DetailTab; label: string }> = [
    { value: "overview", label: text("Overview", "Visão geral") },
    { value: "how", label: text("How it works", "Como funciona") },
    { value: "setup", label: text("Setup", "Configuração") },
    { value: "help", label: text("Help", "Ajuda") },
  ];

  return (
    <div className="space-y-6">
      <button
        className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition hover:text-text-primary"
        type="button"
        onClick={props.onBack}
      >
        <svg
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="M15 6l-6 6 6 6" />
        </svg>
        {text("Integrations", "Integrações")} <span className="text-text-subtle">/</span>{" "}
        <span className="text-text-primary">{props.definition.label}</span>
      </button>

      <header className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm">
        <div
          className="h-20 w-full"
          style={{ background: `linear-gradient(120deg, ${props.entry.brand}26, transparent 65%)` }}
          aria-hidden="true"
        />
        <div className="-mt-10 flex flex-col gap-4 px-6 pb-6 md:flex-row md:items-end md:justify-between">
          <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center">
            <IntegrationLogo className="ring-4 ring-surface-panel" entry={props.entry} size="lg" />
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold tracking-tight text-text-primary">
                {props.definition.label}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-text-muted">
                {l(props.entry.tagline)}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                <span>
                  {text("Developer", "Desenvolvedor")}:{" "}
                  <span className="font-medium text-text-primary">{props.entry.developer}</span>
                </span>
                {category ? (
                  <>
                    <span className="text-text-subtle">•</span>
                    <span>{l(category.label)}</span>
                  </>
                ) : null}
                <span className="text-text-subtle">•</span>
                <span>{l(props.entry.auth)}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StatusPill state={props.state} />
            <button
              className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white transition enabled:hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50"
              disabled={props.state === "coming_soon"}
              type="button"
              onClick={() => setTab("setup")}
            >
              {primaryActionLabel(props.state)}
            </button>
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-surface-border pb-px">
            {tabs.map((item) => (
              <button
                className={`-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-medium transition ${tab === item.value ? "border-action text-text-primary" : "border-transparent text-text-muted hover:text-text-primary"}`}
                key={item.value}
                type="button"
                onClick={() => setTab(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "overview" ? (
            <OverviewTab definition={props.definition} entry={props.entry} />
          ) : null}
          {tab === "how" ? <HowTab appName={props.definition.label} entry={props.entry} /> : null}
          {tab === "setup" ? (
            <SetupTab
              configs={props.configs}
              definition={props.definition}
              entry={props.entry}
              onConfigCreated={props.onConfigCreated}
              onConfigRemoved={props.onConfigRemoved}
              onConfigUpdated={props.onConfigUpdated}
              onError={props.onError}
              onOpenHub={props.onOpenHub}
              state={props.state}
              workspaceId={props.workspaceId}
            />
          ) : null}
          {tab === "help" ? <HelpTab entry={props.entry} /> : null}
        </div>

        <aside className="space-y-4">
          <SectionCard title={text("Details", "Detalhes")}>
            <div className="divide-y divide-surface-border text-xs">
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">{text("Developer", "Desenvolvedor")}</span>
                {props.entry.developerUrl ? (
                  <a
                    className="font-medium text-brand underline-offset-2 hover:underline"
                    href={props.entry.developerUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {props.entry.developer}
                  </a>
                ) : (
                  <span className="font-medium text-text-primary">{props.entry.developer}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">{text("Category", "Categoria")}</span>
                <span className="text-right font-medium text-text-primary">
                  {category ? l(category.label) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">{text("Authentication", "Autenticação")}</span>
                <span className="text-right font-medium text-text-primary">
                  {l(props.entry.auth)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">
                  {text("Sync direction", "Direção da sincronização")}
                </span>
                <span className="font-medium text-text-primary">
                  {props.entry.direction === "both"
                    ? text("Two-way", "Duas vias")
                    : text("Into Scalyns", "Para a Scalyns")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-muted">{text("Status", "Status")}</span>
                <span className="font-medium text-text-primary">
                  {connectionStateLabel(props.state)}
                </span>
              </div>
            </div>
          </SectionCard>
          <SectionCard title={text("Documentation", "Documentação")}>
            <div className="space-y-2 text-xs">
              {props.entry.docsUrl ? (
                <a
                  className="block font-medium text-brand underline-offset-2 hover:underline"
                  href={props.entry.docsUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {text("Official docs", "Documentação oficial")}
                </a>
              ) : null}
              <a
                className="block font-medium text-brand underline-offset-2 hover:underline"
                href="https://scalyns.com/#contato"
                rel="noopener noreferrer"
                target="_blank"
              >
                {text("Scalyns support", "Suporte Scalyns")}
              </a>
            </div>
          </SectionCard>
        </aside>
      </div>
    </div>
  );
}

function OverviewTab(props: { definition: RegistryDefinition; entry: IntegrationEntry }) {
  const l = useLocalized();
  return (
    <div className="space-y-6">
      <SectionCard>
        <p className="text-sm leading-7 text-text-muted">{l(props.entry.about)}</p>
      </SectionCard>
      <SectionCard
        title={text(
          "What you can do with this integration",
          "O que você pode fazer com esta integração",
        )}
      >
        <ul className="space-y-2.5">
          {props.entry.benefits.map((benefit) => (
            <li className="flex items-start gap-2.5 text-sm text-text-primary" key={benefit.en}>
              <svg
                className="mt-0.5 size-4 shrink-0 text-success"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M5 13l4 4 10-10" />
              </svg>
              {l(benefit)}
            </li>
          ))}
        </ul>
      </SectionCard>
      <SectionCard title={text("Capabilities", "Capacidades")}>
        <div className="flex flex-wrap gap-2">
          {props.definition.supports.map((support) => (
            <span
              className="rounded-full border border-surface-border bg-surface-canvas px-3 py-1 text-xs text-text-muted"
              key={support}
            >
              {support.replaceAll("_", " ")}
            </span>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

function HowTab(props: { appName: string; entry: IntegrationEntry }) {
  const l = useLocalized();
  const rows: Array<{ label: string; value: string }> = [
    {
      label: text("What data is shared?", "Quais dados são compartilhados?"),
      value: l(props.entry.how.dataShared),
    },
    {
      label: text("When does the sync happen?", "Quando a sincronização acontece?"),
      value: l(props.entry.how.trigger),
    },
    {
      label: text("Are there real-time updates?", "Existem atualizações em tempo real?"),
      value: l(props.entry.how.realtime),
    },
    {
      label: text("What do you need to configure?", "O que você precisa configurar?"),
      value: l(props.entry.how.setup),
    },
    {
      label: text(
        "Which Scalyns features are affected?",
        "Quais recursos da Scalyns são afetados?",
      ),
      value: l(props.entry.how.affected),
    },
    {
      label: text("Limitations and requirements", "Limitações e requisitos"),
      value: l(props.entry.how.limitations),
    },
  ];
  return (
    <div className="space-y-6">
      <SectionCard title={text("Sync direction", "Direção da sincronização")}>
        <DirectionDiagram
          appName={props.appName}
          brand={props.entry.brand}
          direction={props.entry.direction}
        />
      </SectionCard>
      <SectionCard title={text("Good to know", "Entenda como funciona")}>
        <div className="divide-y divide-surface-border">
          {rows.map((row) => (
            <div className="py-3.5" key={row.label}>
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                {row.label}
              </div>
              <p className="mt-1.5 text-sm leading-6 text-text-primary">{row.value}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

function HelpTab(props: { entry: IntegrationEntry }) {
  const l = useLocalized();
  const urls = integrationUrls() as Partial<Record<IntegrationUrlToken, string>>;
  return (
    <div className="space-y-6">
      <SectionCard title={text("Step-by-step tutorial", "Tutorial passo a passo")}>
        <SetupGuide steps={props.entry.tutorial} urls={urls} />
      </SectionCard>
      <SectionCard title={text("Frequently asked questions", "Dúvidas frequentes")}>
        <div className="divide-y divide-surface-border">
          {props.entry.faq.map((item) => (
            <details className="group py-3" key={item.q.en}>
              <summary className="cursor-pointer list-none text-sm font-medium text-text-primary">
                <span className="flex items-center justify-between gap-3">
                  {l(item.q)}
                  <svg
                    className="size-4 shrink-0 text-text-subtle transition group-open:rotate-180"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.8"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </span>
              </summary>
              <p className="mt-2 text-sm leading-6 text-text-muted">{l(item.a)}</p>
            </details>
          ))}
        </div>
      </SectionCard>
      <SectionCard title={text("Common problems", "Problemas comuns")}>
        <ul className="space-y-2 text-sm text-text-muted">
          {props.entry.issues.map((issue) => (
            <li className="flex items-start gap-2" key={issue.en}>
              <span
                className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-warning"
                aria-hidden="true"
              />
              {l(issue)}
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}

function SetupTab(props: {
  configs: ConnectorInstance[];
  definition: RegistryDefinition;
  entry: IntegrationEntry;
  onConfigCreated: (config: ConnectorInstance) => void;
  onConfigRemoved: (id: string) => void;
  onConfigUpdated: (config: ConnectorInstance) => void;
  onError: (message: string) => void;
  onOpenHub: () => void;
  state: ConnectionState;
  workspaceId: string;
}) {
  const l = useLocalized();
  const [removing, setRemoving] = useState<ConnectorInstance | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [queuedJob, setQueuedJob] = useState<string | null>(null);
  const syncRequests = useRef(new Map<string, string>());

  if (props.state === "coming_soon") {
    return (
      <SectionCard>
        <div className="rounded-xl border border-dashed border-surface-border bg-surface-canvas p-6 text-center">
          <p className="text-sm font-semibold text-text-primary">
            {text("This integration is coming soon", "Esta integração estará disponível em breve")}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">
            {text(
              "The setup will be enabled as soon as the connector is released for customers. No connection can be configured yet.",
              "A configuração será habilitada assim que o conector for liberado para clientes. Ainda não é possível conectar.",
            )}
          </p>
        </div>
      </SectionCard>
    );
  }

  async function initiateOAuth(connectorConfigId: string) {
    setConnectingId(connectorConfigId);
    props.onError("");
    try {
      const response = await fetchJson("/connectors/oauth/initiate", {
        body: { connectorConfigId },
        csrf: true,
        method: "POST",
        workspaceId: props.workspaceId,
      });
      if (!response.ok) {
        props.onError(getApiErrorMessage(await response.json()));
        return;
      }
      const payload = (await response.json()) as { authorizationUrl: string };
      window.location.href = payload.authorizationUrl;
    } catch {
      props.onError(t("error.request_failed"));
    } finally {
      setConnectingId(null);
    }
  }

  async function syncConnector(config: ConnectorInstance) {
    setSyncingId(config.id);
    props.onError("");
    setQueuedJob(null);
    try {
      const requestId = syncRequests.current.get(config.id) ?? crypto.randomUUID();
      syncRequests.current.set(config.id, requestId);
      const response =
        config.connectorKey === "quo"
          ? await fetchJson("/communications/sync/quo", {
              body: { connectorConfigId: config.id, limit: 50, contactsPages: 2 },
              csrf: true,
              method: "POST",
              workspaceId: props.workspaceId,
            })
          : await fetchJson(`/connectors/configs/${config.id}/sync`, {
              body: { requestId },
              csrf: true,
              method: "POST",
              workspaceId: props.workspaceId,
            });
      if (!response.ok) {
        props.onError(getApiErrorMessage(await response.json()));
        if (config.connectorKey === "quo") {
          const saved = await fetchJson(`/connectors/configs/${config.id}`, { workspaceId: props.workspaceId });
          if (saved.ok) props.onConfigUpdated(((await saved.json()) as { config: ConnectorInstance }).config);
        }
        setSyncingId(null);
        return;
      }
      const summary = await response.json();
      syncRequests.current.delete(config.id);
      if (summary.queued && typeof summary.jobId === "string") {
        setQueuedJob(summary.jobId);
        return;
      }
      const saved = await fetchJson(`/connectors/configs/${config.id}`, {
        workspaceId: props.workspaceId,
      });
      if (saved.ok)
        props.onConfigUpdated(((await saved.json()) as { config: ConnectorInstance }).config);
    } catch {
      props.onError(t("error.request_failed"));
    } finally {
      setSyncingId(null);
    }
  }

  async function removeConnector(config: ConnectorInstance) {
    const response = await fetchJson(`/connectors/configs/${config.id}`, {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      props.onError(getApiErrorMessage(await response.json()));
      return;
    }
    props.onConfigRemoved(config.id);
    setRemoving(null);
  }

  const canSync =
    props.definition.key !== "slack" &&
    props.definition.key !== "google_calendar" &&
    !["openai", "deepseek", "groq", "openrouter"].includes(props.definition.key);

  return (
    <div className="space-y-5">
      {queuedJob ? (
        <div
          className="rounded-lg border border-info-border bg-info-soft p-4 text-sm text-info-foreground"
          role="status"
        >
          <p>
            {text(
              "Synchronization request recorded. Follow it under Shared connection and execution history → Jobber → Synchronizations.",
              "Solicitação de sincronização registrada. Acompanhe em Conexão compartilhada e histórico de execução → Jobber → Sincronizações.",
            )}
          </p>
          <code className="mt-1 block break-all text-xs">{queuedJob}</code>
        </div>
      ) : null}
      {props.configs.length === 0 ? (
        ["openai", "deepseek", "groq", "openrouter"].includes(props.definition.key) ? (
          <AiProviderSetupCard providerName={props.definition.label} onOpenHub={props.onOpenHub} />
        ) : (
          <CreateIntegration
            flow={props.definition}
            onConfigCreated={props.onConfigCreated}
            onError={props.onError}
            workspaceId={props.workspaceId}
          />
        )
      ) : null}

      {props.configs.map((config) => (
        <div className="space-y-4" key={config.id}>
          <SectionCard title={text("Connection", "Conexão")}>
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-text-primary">{config.label}</span>
                  <StatusPill
                    state={
                      config.pausedAt && !config.disconnectedAt
                        ? "paused"
                        : config.status === "connected"
                          ? config.lastError
                            ? "attention"
                            : "connected"
                          : config.status === "error"
                            ? "error"
                            : "incomplete"
                    }
                  />
                </div>
                <p className="mt-1 break-all text-xs text-text-muted">
                  ID: <span className="font-mono">{config.id}</span>
                  {config.lastSyncAt
                    ? ` • ${config.connectorKey === "quo" ? text("Last execution", "Última execução") : t("connector.last_sync")}: ${new Date(config.lastSyncAt).toLocaleString()}`
                    : ""}
                </p>
                {config.lastError ? (
                  <p className="mt-1 break-words text-xs text-danger">{config.lastError}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {props.definition.oauthRequired && config.status !== "connected" ? (
                  <button
                    className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                    disabled={connectingId === config.id}
                    type="button"
                    onClick={() => void initiateOAuth(config.id)}
                  >
                    {connectingId === config.id ? t("common.loading") : t("connector.connect")}
                  </button>
                ) : null}
                {canSync ? (
                  <button
                    className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary disabled:opacity-50"
                    disabled={
                      Boolean(config.pausedAt || config.disconnectedAt) ||
                      syncingId === config.id ||
                      (props.definition.oauthRequired && config.status !== "connected")
                    }
                    type="button"
                    onClick={() => void syncConnector(config)}
                  >
                    {syncingId === config.id ? t("common.loading") : t("connector.sync")}
                  </button>
                ) : null}
                <button
                  className="rounded-lg border border-danger px-4 py-2 text-sm text-danger"
                  type="button"
                  onClick={() => setRemoving(config)}
                >
                  {t("common.remove")}
                </button>
              </div>
            </div>
          </SectionCard>

          {config.connectorKey === "slack" ? (
            <div className="space-y-4">
              <SlackAppCredentialsPanel
                config={config}
                onError={props.onError}
                onUpdated={props.onConfigUpdated}
                workspaceId={props.workspaceId}
              />
              {config.status === "connected" ? (
                <SlackSetupPanel
                  config={config}
                  onError={props.onError}
                  onUpdated={props.onConfigUpdated}
                  workspaceId={props.workspaceId}
                />
              ) : null}
            </div>
          ) : config.connectorKey === "jobber" ? (
            <div className="space-y-4">
              <JobberAppCredentialsPanel
                config={config}
                onError={props.onError}
                onUpdated={props.onConfigUpdated}
                workspaceId={props.workspaceId}
              />
              <JobberSyncSummaryPanel config={config} />
              <JobberDataPanel config={config} workspaceId={props.workspaceId} />
            </div>
          ) : config.connectorKey === "quo" ? (
            <QuoSetupPanel
              config={config}
              onError={props.onError}
              onUpdated={props.onConfigUpdated}
              workspaceId={props.workspaceId}
            />
          ) : config.connectorKey === "google_calendar" ? (
            <GoogleCalendarSetupPanel
              config={config}
              onError={props.onError}
              onUpdated={props.onConfigUpdated}
              workspaceId={props.workspaceId}
            />
          ) : ["openai", "deepseek", "groq", "openrouter"].includes(config.connectorKey) ? (
            <AiProviderSetupCard
              providerName={props.definition.label}
              onOpenHub={props.onOpenHub}
            />
          ) : props.definition.configFields.length ? (
            <GenericConfigFieldsForm
              config={config}
              definition={props.definition}
              onError={props.onError}
              onUpdated={props.onConfigUpdated}
              workspaceId={props.workspaceId}
            />
          ) : null}
        </div>
      ))}

      {removing ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-text-primary">
              {text("Disconnect integration", "Desconectar integração")}
            </h3>
            <p className="mt-3 text-sm leading-6 text-text-muted">
              {l(props.entry.disconnectWarning)}
            </p>
            <p className="mt-2 text-sm text-text-muted">
              {text(
                "Local credentials will be removed. Imported history and links are preserved; reconnect the same external account to continue. Revoke access in the provider account separately.",
                "As credenciais locais serão removidas. O histórico e os vínculos importados são preservados; reconecte a mesma conta externa para continuar. Revogue o acesso na conta do fornecedor separadamente.",
              )}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary"
                type="button"
                onClick={() => setRemoving(null)}
              >
                {text("Cancel", "Cancelar")}
              </button>
              <button
                className="rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white"
                type="button"
                onClick={() => void removeConnector(removing)}
              >
                {text("Disconnect", "Desconectar")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AiProviderSetupCard(props: { providerName: string; onOpenHub: () => void }) {
  return (
    <SectionCard title={text(`Connect ${props.providerName}`, `Conectar ${props.providerName}`)}>
      <div className="space-y-3">
        <p className="text-sm leading-6 text-text-muted">
          {text(
            `${props.providerName} credentials, model testing and CRM permissions are managed in the shared Integration Hub, so there is a single auditable flow for every provider. Save your own API key there and run the read-only test before enabling a recipe.`,
            `As credenciais de ${props.providerName}, o teste do modelo e as permissões do CRM são gerenciados na Central de integrações compartilhada, mantendo um único fluxo auditável para todos os provedores. Salve sua própria chave de API ali e rode o teste somente leitura antes de habilitar uma receita.`,
          )}
        </p>
        <p className="text-xs leading-5 text-text-muted">
          {text(
            "A ChatGPT subscription is separate from API billing. Connecting or testing does not send customer content, generate inference or activate analyses.",
            "A assinatura do ChatGPT é separada da cobrança da API. Conectar ou testar não envia conteúdo de clientes, não gera inferência e não ativa análises.",
          )}
        </p>
        <button
          className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-action-hover"
          type="button"
          onClick={props.onOpenHub}
        >
          {text("Open Integration Hub", "Abrir Central de integrações")}
        </button>
      </div>
    </SectionCard>
  );
}

function CreateIntegration(props: {
  flow: RegistryDefinition;
  onConfigCreated: (config: ConnectorInstance) => void;
  onError: (message: string) => void;
  workspaceId: string;
}) {
  const [creating, setCreating] = useState(false);
  const [busyMessage, setBusyMessage] = useState("");
  const flow = props.flow;

  async function create(config: Record<string, unknown>) {
    const response = await fetchJson("/connectors/configs", {
      body: { connectorKey: flow.key, label: flow.label, config },
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      props.onError(getApiErrorMessage(await response.json()));
      return null;
    }
    const payload = (await response.json()) as { config: ConnectorInstance };
    return payload.config;
  }

  async function createSimple() {
    setCreating(true);
    props.onError("");
    const created = await create({});
    if (created) props.onConfigCreated(created);
    setCreating(false);
  }

  async function createWithFields(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    const form = new FormData(event.currentTarget);
    const config: Record<string, string> = {};
    for (const field of flow.configFields) {
      const value = String(form.get(field.key) ?? "").trim();
      if (field.required && !value) {
        props.onError(`${field.label}: ${t("common.required")}`);
        return;
      }
      if (value) config[field.key] = value;
    }
    setCreating(true);
    const created = await create(config);
    if (created) props.onConfigCreated(created);
    setCreating(false);
  }

  async function createQuo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    const form = new FormData(event.currentTarget);
    const apiKey = String(form.get("quoApiKey") ?? "").trim();
    if (!apiKey) {
      props.onError("Quo API key is required.");
      return;
    }
    setCreating(true);
    const created = await create({ quo: { apiKey } });
    if (!created) {
      setCreating(false);
      return;
    }
    setBusyMessage(text("Testing the connection...", "Testando a conexão..."));
    const testResponse = await fetchJson(`/connectors/quo/configs/${created.id}/test`, {
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    setBusyMessage("");
    setCreating(false);
    if (!testResponse.ok) {
      props.onError(
        `${text("Quo connector saved, but the connection test failed", "Conector Quo salvo, mas o teste de conexão falhou")}: ${getApiErrorMessage(await testResponse.json())}`,
      );
      props.onConfigCreated(created);
      return;
    }
    const testPayload = (await testResponse.json()) as { phoneNumbers?: unknown[] };
    props.onConfigCreated({
      ...created,
      config: {
        ...created.config,
        quo: { ...objectValue(created.config.quo), phoneNumbers: testPayload.phoneNumbers ?? [] },
      },
      enabled: true,
      status: "connected",
    });
  }

  async function createCalendar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onError("");
    const form = new FormData(event.currentTarget);
    const clientId = String(form.get("clientId") ?? "").trim();
    const clientSecret = String(form.get("clientSecret") ?? "").trim();
    if (!clientId || !clientSecret) {
      props.onError("OAuth Client ID and Client Secret are required.");
      return;
    }
    setCreating(true);
    const created = await create({
      googleCalendarApp: {
        clientId,
        clientSecret,
        publicUrl: String(form.get("publicUrl") ?? "").trim() || undefined,
        redirectUri: String(form.get("redirectUri") ?? "").trim() || undefined,
        webhookUrl: String(form.get("webhookUrl") ?? "").trim() || undefined,
      },
    });
    if (created) props.onConfigCreated(created);
    setCreating(false);
  }

  const intro = (
    <div className="rounded-xl border border-surface-border bg-surface-canvas p-4 text-sm leading-6 text-text-muted">
      {flow.key === "jobber"
        ? text(
            "Connect Jobber, then sync operational data for CRM comparison and reporting. Jobber will not become the CRM source of truth.",
            "Conecte o Jobber e sincronize os dados operacionais para comparação e relatórios. O Jobber não se torna a fonte oficial do CRM.",
          )
        : null}
      {flow.key === "slack"
        ? text(
            "Connect first. After OAuth, choose Slack channels, CRM pipeline, stage and lead owner from friendly dropdowns.",
            "Conecte primeiro. Após o OAuth, escolha os canais do Slack, pipeline, etapa e responsável a partir de menus.",
          )
        : null}
      {flow.key === "quo"
        ? text(
            "Paste a Quo API key and the CRM will verify the account, load phone numbers and prepare Inbox sync.",
            "Cole uma chave de API do Quo e o CRM vai verificar a conta, carregar os números e preparar a sincronização do Inbox.",
          )
        : null}
      {flow.key === "google_calendar"
        ? text(
            "Create an OAuth client (Web application) in Google Cloud Console, enable the Google Calendar API and paste the credentials below. Then each user connects their own calendar in Preferences.",
            "Crie um cliente OAuth (Aplicativo da Web) no Google Cloud Console, habilite a Google Calendar API e cole as credenciais abaixo. Depois, cada usuário conecta a própria agenda em Preferências.",
          )
        : null}
      {flow.key === "google_ads"
        ? text(
            "Inform the Google Ads customer account, then authorize access with the Google account that can view it.",
            "Informe a conta de cliente do Google Ads e autorize o acesso com a conta Google que consegue visualizá-la.",
          )
        : null}
      {flow.key === "google_local_services" ? text(
        "Enter the Google Ads Manager (MCC) ID and the Local Services customer account ID linked to it. Authorize a Google account with access to both using the Google Ads OAuth scope. Existing connections must be authorized again after this update.",
        "Informe o ID da conta gerenciadora Google Ads (MCC) e o ID da conta cliente Local Services vinculada a ela. Autorize uma conta Google com acesso às duas usando o escopo Google Ads. Conexões existentes precisam ser autorizadas novamente após esta atualização.",
      ) : null}
    </div>
  );

  return (
    <SectionCard title={text("Connect", "Conectar")}>
      <div className="space-y-4">
        {intro}
        {flow.key === "quo" ? (
          <form className="space-y-3" onSubmit={(event) => void createQuo(event)}>
            <label className="block text-xs font-medium text-text-primary">
              Quo API key *
              <input
                className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                name="quoApiKey"
                placeholder="Paste Quo API key"
                required
                type="password"
              />
            </label>
            <p className="text-xs text-text-muted">
              {text(
                "The key is encrypted and never shown again. SMS replies depend on carrier registration for the selected number.",
                "A chave é criptografada e nunca é exibida novamente. Respostas por SMS dependem do registro da operadora para o número selecionado.",
              )}
            </p>
            <button
              className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={creating}
              type="submit"
            >
              {creating ? busyMessage || t("common.loading") : text("Connect Quo", "Conectar Quo")}
            </button>
          </form>
        ) : flow.key === "google_calendar" ? (
          <form className="space-y-3" onSubmit={(event) => void createCalendar(event)}>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-xs font-medium text-text-primary">
                OAuth Client ID *
                <input
                  className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                  name="clientId"
                  required
                />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                OAuth Client Secret *
                <input
                  className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                  name="clientSecret"
                  required
                  type="password"
                />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                CRM Public URL ({text("optional", "opcional")})
                <input
                  className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                  name="publicUrl"
                  placeholder="https://crm.example.com"
                />
              </label>
              <label className="block text-xs font-medium text-text-primary">
                Webhook URL (
                {text(
                  "optional — enables push notifications",
                  "opcional — habilita notificações push",
                )}
                )
                <input
                  className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                  name="webhookUrl"
                  placeholder="https://crm.example.com/api/calendar/google/webhook"
                />
              </label>
            </div>
            <button
              className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={creating}
              type="submit"
            >
              {creating ? t("common.loading") : text("Save credentials", "Salvar credenciais")}
            </button>
          </form>
        ) : flow.configFields.length ? (
          <form className="space-y-3" onSubmit={(event) => void createWithFields(event)}>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {flow.configFields.map((field) => (
                <label className="block text-xs font-medium text-text-primary" key={field.key}>
                  {field.label}
                  {field.required ? " *" : ""}
                  {field.options ? (
                    <select
                      className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                      name={field.key}
                      required={field.required}
                    >
                      <option value="">{t("common.select")}</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm"
                      name={field.key}
                      required={field.required}
                      type={field.type === "password" ? "password" : "text"}
                    />
                  )}
                </label>
              ))}
            </div>
            <button
              className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={creating}
              type="submit"
            >
              {creating ? t("common.loading") : text("Save and continue", "Salvar e continuar")}
            </button>
          </form>
        ) : (
          <button
            className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            disabled={creating}
            type="button"
            onClick={() => void createSimple()}
          >
            {creating ? t("common.loading") : t("connector.add_and_connect")}
          </button>
        )}
        {flow.key === "jobber" || flow.key === "slack" ? (
          <p className="text-xs text-text-muted">
            {text(
              "After adding, save the app credentials and authorize the connection in the steps that appear on this page.",
              "Depois de adicionar, salve as credenciais do app e autorize a conexão nos passos que aparecem nesta página.",
            )}
          </p>
        ) : null}
      </div>
    </SectionCard>
  );
}
