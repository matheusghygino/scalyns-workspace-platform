import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  IntegrationActivity,
  IntegrationConnection,
  IntegrationHubResponse,
  IntegrationProvider,
} from "@scalyns/api-contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingState,
  Select,
  Tabs,
} from "./primitives";
import { Overlay } from "./overlay";
import { AppIcon } from "./app-icon";
import { IntegrationRuntimePanel } from "./integration-runtime";

type Request = <T>(
  workspaceId: string,
  path?: string,
  options?: { method?: "GET" | "POST" | "PATCH"; body?: unknown; signal?: AbortSignal },
) => Promise<T>;
type Text = (en: string, pt: string) => string;
type Selection = { providerKey: string; connectionId?: string };
type Filter = "all" | "connected" | "pending" | "attention" | "paused" | "coming_soon";

export interface IntegrationHubProps {
  workspaceId: string;
  locale: "en" | "pt-BR";
  canManage: boolean;
  request: Request;
  crmUrl?: string | null;
  consumerApp?: "crm" | "erp";
  returnApp?: "crm" | "erp" | "workspace";
}

/** Shared administrative UI. Domain settings and resource permissions remain in each application. */
export function IntegrationHub({
  workspaceId,
  locale,
  canManage,
  request,
  crmUrl,
  consumerApp,
  returnApp = "workspace",
}: IntegrationHubProps) {
  const text: Text = (en, pt) => (locale === "pt-BR" ? pt : en);
  const [data, setData] = useState<IntegrationHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [selection, setSelection] = useState<Selection | null>(null);
  const lock = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const payload = await request<IntegrationHubResponse>(workspaceId, "", { signal });
      if (!signal?.aborted) setData(payload);
    },
    [request, workspaceId],
  );

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setData(null);
    setSelection(null);
    setError("");
    setNotice("");
    setLoading(true);
    void refresh(controller.signal)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(errorText(failure, locale));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [refresh, locale]);

  async function perform(operation: () => Promise<unknown>, message: string): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      if (lifetime.current?.signal.aborted) return false;
      await refresh(lifetime.current?.signal);
      setNotice(message);
      return true;
    } catch (failure) {
      if (!lifetime.current?.signal.aborted) setError(errorText(failure, locale));
      return false;
    } finally {
      lock.current = false;
      if (!lifetime.current?.signal.aborted) setBusy(false);
    }
  }

  if (loading)
    return <LoadingState label={text("Loading integrations…", "Carregando integrações…")} />;
  if (!data)
    return (
      <Alert tone="danger">
        {error}
        <Button
          className="ml-3"
          onClick={() => void perform(() => refresh(lifetime.current?.signal), "")}
        >
          {text("Try again", "Tentar novamente")}
        </Button>
      </Alert>
    );
  const selectedProvider = data.providers.find(
    (provider) => provider.key === selection?.providerKey,
  );
  const selectedConnection = data.connections.find(
    (connection) => connection.id === selection?.connectionId,
  );
  const matches = data.providers.filter((provider) => {
    const connections = data.connections.filter(
      (connection) => connection.providerKey === provider.key,
    );
    return (
      (category === "all" || provider.category === category) &&
      (!search ||
        `${provider.name} ${provider.description} ${providerDescription(provider, text)} ${provider.capabilities.join(" ")}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (filter === "all" ||
        (filter === "coming_soon" && provider.availability === "coming_soon") ||
        (filter === "connected" &&
          connections.some(
            (connection) =>
              connection.credentialStatus === "verified" && connection.operation === "active",
          )) ||
        (filter === "pending" &&
          provider.availability === "available" &&
          (!connections.length ||
            connections.some(
              (connection) =>
                connection.credentialStatus === "unverified" ||
                connection.credentialStatus === "missing",
            ))) ||
        (filter === "attention" &&
          connections.some(
            (connection) => connection.credentialStatus === "error" || connection.sync.hasError,
          )) ||
        (filter === "paused" &&
          connections.some((connection) => connection.operation === "paused")))
    );
  });
  const send = <T,>(path: string, options?: { method?: "POST" | "PATCH"; body?: unknown }) =>
    request<T>(workspaceId, path, { ...options, signal: lifetime.current?.signal });

  return (
    <div className="space-y-5">
      <Alert tone="info">
        {text(
          "Connections belong to this workspace. Application grants and user/resource permissions are checked separately. Connecting does not start campaigns or new automations.",
          "As conexões pertencem a este workspace. Grants de aplicativos e permissões de usuários/registros são verificados separadamente. Conectar não inicia campanhas ou novas automações.",
        )}
      </Alert>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={text("Search providers", "Buscar provedores")}>
          <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </Field>
        <Field label={text("Category", "Categoria")}>
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">{text("All", "Todas")}</option>
            {["communication", "operations", "marketing", "calendar", "data", "ai"].map((key) => (
              <option key={key} value={key}>
                {categoryText(key, text)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={text("Status", "Estado")}>
          <Select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
            {(["all", "connected", "pending", "attention", "paused", "coming_soon"] as const).map(
              (value) => (
                <option key={value} value={value}>
                  {stateText(value, text)}
                </option>
              ),
            )}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {text("Integration Hub", "Central de integrações")}
        </h2>
        <Button
          disabled={busy}
          onClick={() =>
            void perform(() => refresh(lifetime.current?.signal), text("Updated.", "Atualizado."))
          }
          size="sm"
        >
          <AppIcon name="refresh" />
          {text("Refresh", "Atualizar")}
        </Button>
      </div>
      {matches.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {matches.map((provider) => {
            const connections = data.connections.filter(
              (connection) => connection.providerKey === provider.key,
            );
            return (
              <Card
                key={provider.key}
                title={
                  <span className="flex items-center gap-2">
                    <AppIcon name="connectors" />
                    {provider.name}
                  </span>
                }
                actions={
                  <Badge>
                    {provider.availability === "coming_soon"
                      ? stateText("coming_soon", text)
                      : connections.length
                        ? `${connections.length} ${text("connection(s)", "conexão(ões)")}`
                        : text("Available", "Disponível")}
                  </Badge>
                }
              >
                <p className="min-h-12 text-sm leading-6 text-text-muted">
                  {providerDescription(provider, text)}
                </p>
                <p className="mt-3 text-xs text-text-muted">
                  {provider.consumers.length
                    ? text("Consumer: CRM", "Consumidor: CRM")
                    : text("Consumer not released", "Consumidor ainda não liberado")}
                </p>
                <div className="mt-4 space-y-2">
                  {connections.map((connection) => (
                    <div
                      key={connection.id}
                      className="rounded-lg border border-surface-border bg-surface-canvas p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="break-words text-sm font-semibold">
                          {connection.label}
                        </span>
                        <Badge
                          tone={
                            connection.operation === "active" &&
                            connection.credentialStatus === "verified"
                              ? "success"
                              : "neutral"
                          }
                        >
                          {operationText(connection, text)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        {text("Sync: ", "Sincronização: ")}
                        {connection.sync.hasError
                          ? text("needs attention", "requer atenção")
                          : connection.sync.lastRecordedAt
                            ? dateText(connection.sync.lastRecordedAt, locale)
                            : text("never recorded", "nunca registrada")}
                      </p>
                      <Button
                        className="mt-3"
                        size="sm"
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setSelection({ providerKey: provider.key, connectionId: connection.id });
                        }}
                      >
                        {text("Manage", "Gerenciar")}
                      </Button>
                    </div>
                  ))}
                </div>
                {!connections.length || provider.key === "google_ads" ? (
                  <Button
                    className="mt-4"
                    onClick={() => {
                      setError("");
                      setNotice("");
                      setSelection({ providerKey: provider.key });
                    }}
                  >
                    {provider.availability === "available"
                      ? text("Set up connection", "Configurar conexão")
                      : text("View requirements", "Ver requisitos")}
                  </Button>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={text(
            "No integrations match these filters",
            "Nenhuma integração corresponde aos filtros",
          )}
        />
      )}
      <Card
        title={text("My individual connections", "Minhas conexões individuais")}
        description={text(
          "Only your own Calendar connections are shown here. Workspace credentials do not share personal calendars.",
          "Somente suas próprias conexões de agenda aparecem aqui. Credenciais do workspace não compartilham agendas pessoais.",
        )}
      >
        {data.personalConnections.length ? (
          <ul className="space-y-2">
            {data.personalConnections.map((connection) => (
              <li
                className="flex flex-wrap justify-between gap-2 rounded-lg bg-surface-canvas p-3"
                key={connection.id}
              >
                <span>
                  {connection.accountLabel ?? connection.calendarName ?? "Google Calendar"}
                </span>
                <Badge>{connection.status}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">
            {text(
              "No individual connection registered for you.",
              "Nenhuma conexão individual registrada para você.",
            )}
          </p>
        )}
        {crmUrl ? (
          <a
            className="mt-3 inline-block text-sm font-semibold text-brand underline"
            href={appLink(crmUrl, "preferences")}
          >
            {text("Manage my calendar in CRM", "Gerenciar minha agenda no CRM")}
          </a>
        ) : null}
      </Card>
      {selectedProvider ? (
        <ConnectionDialog
          key={selectedConnection?.id ?? selectedProvider.key}
          provider={selectedProvider}
          connection={selectedConnection}
          apps={data.apps}
          defaultConsumerApp={consumerApp ?? (returnApp === "erp" ? "erp" : "crm")}
          locale={locale}
          busy={busy}
          canManage={canManage}
          crmUrl={crmUrl}
          error={error}
          workspaceId={workspaceId}
          request={request}
          runtimeEnabled={Boolean(data.runtime?.enabled)}
          onClose={() => {
            if (!busy) {
              setSelection(null);
              setError("");
            }
          }}
          onSave={(body) =>
            perform(
              async () => {
                const result = selectedConnection
                  ? await send<{ connection: IntegrationConnection }>(
                      `/connections/${selectedConnection.id}`,
                      {
                        method: "PATCH",
                        body: {
                          expectedVersion: selectedConnection.version,
                          label: body.label,
                          credentials: body.credentials,
                        },
                      },
                    )
                  : await send<{ connection: IntegrationConnection }>("/connections", {
                      method: "POST",
                      body: { providerKey: selectedProvider.key, ...body },
                    });
                setSelection({
                  providerKey: selectedProvider.key,
                  connectionId: result.connection.id,
                });
              },
              text(
                "Saved. Use the explicit test or OAuth action to validate the credentials.",
                "Salvo. Use a ação explícita de teste ou OAuth para validar as credenciais.",
              ),
            )
          }
          onGrant={(appKey, capabilities) =>
            selectedConnection
              ? perform(
                  () =>
                    send(`/connections/${selectedConnection.id}/grants/${appKey}`, {
                      method: "PATCH",
                      body: {
                        expectedVersion: selectedConnection.version,
                        enabled: capabilities.length > 0,
                        capabilities,
                      },
                    }),
                  text("Application permissions updated.", "Permissões do aplicativo atualizadas."),
                )
              : Promise.resolve(false)
          }
          onLifecycle={(action) =>
            selectedConnection
              ? perform(
                  () =>
                    send(`/connections/${selectedConnection.id}/${action}`, {
                      method: "POST",
                      body: { expectedVersion: selectedConnection.version },
                    }),
                  text(
                    "Connection updated. Imported history is preserved.",
                    "Conexão atualizada. O histórico importado foi preservado.",
                  ),
                )
              : Promise.resolve(false)
          }
          onTest={() =>
            selectedConnection
              ? perform(
                  () => send(`/connections/${selectedConnection.id}/test`, { method: "POST" }),
                  text(
                    "Credentials tested. No synchronization or message was sent.",
                    "Credenciais testadas. Nenhuma sincronização ou mensagem foi enviada.",
                  ),
                )
              : Promise.resolve(false)
          }
          onOAuth={() =>
            selectedConnection
              ? perform(async () => {
                  const result = await send<{ authorizationUrl: string }>(
                    `/connections/${selectedConnection.id}/oauth`,
                    { method: "POST", body: { returnApp } },
                  );
                  const url = new URL(result.authorizationUrl);
                  if (
                    url.protocol !== "https:" ||
                    ![
                      "accounts.google.com",
                      "slack.com",
                      "api.getjobber.com",
                      "www.facebook.com",
                    ].includes(url.hostname)
                  )
                    throw new Error("integration_request_failed");
                  window.location.assign(url.href);
                }, "")
              : Promise.resolve(false)
          }
          loadActivity={() =>
            request<{ activity: IntegrationActivity[] }>(
              workspaceId,
              `/connections/${selectedConnection!.id}/activity`,
              { signal: lifetime.current?.signal },
            ).then((result) => result.activity)
          }
        />
      ) : null}
    </div>
  );
}

function ConnectionDialog({
  provider,
  connection,
  apps,
  defaultConsumerApp,
  locale,
  busy,
  canManage,
  error,
  crmUrl,
  onClose,
  onSave,
  onGrant,
  onLifecycle,
  onTest,
  onOAuth,
  loadActivity,
  workspaceId,
  request,
  runtimeEnabled,
}: {
  workspaceId: string;
  request: IntegrationHubProps["request"];
  runtimeEnabled: boolean;
  provider: IntegrationProvider;
  connection?: IntegrationConnection;
  apps: IntegrationHubResponse["apps"];
  defaultConsumerApp: "crm" | "erp";
  locale: "en" | "pt-BR";
  busy: boolean;
  canManage: boolean;
  error: string;
  crmUrl?: string | null;
  onClose: () => void;
  onSave: (body: {
    label: string;
    credentials: Record<string, string>;
    capabilities: string[];
    appKey: string;
  }) => Promise<boolean>;
  onGrant: (appKey: string, capabilities: string[]) => Promise<boolean>;
  onLifecycle: (action: "pause" | "resume" | "disconnect") => Promise<boolean>;
  onTest: () => Promise<boolean>;
  onOAuth: () => Promise<boolean>;
  loadActivity: () => Promise<IntegrationActivity[]>;
}) {
  const text: Text = (en, pt) => (locale === "pt-BR" ? pt : en);
  const [tab, setTab] = useState<"connection" | "permissions" | "activity" | "help" | "sync">(
    "connection",
  );
  const [label, setLabel] = useState(connection?.label ?? provider.name);
  const [credentials, setCredentials] = useState<Record<string, string>>(() =>
    initialCredentials(provider, connection),
  );
  const [appKey, setAppKey] = useState(() => connection?.grants.find((grant) => grant.enabled)?.appKey ?? (provider.consumers.includes(defaultConsumerApp) && apps.some((app) => app.appKey === defaultConsumerApp && app.enabled) ? defaultConsumerApp : provider.consumers.find((key) => apps.some((app) => app.appKey === key && app.enabled)) ?? "crm"));
  const appCapabilities = provider.consumerCapabilities?.[appKey] ?? provider.capabilities;
  const [capabilities, setCapabilities] = useState(
    connection?.grants.find((grant) => grant.appKey === appKey && grant.enabled)?.capabilities ?? [],
  );
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [activity, setActivity] = useState<IntegrationActivity[] | null>(null);
  const [activityError, setActivityError] = useState("");
  const disabled = busy || !canManage;
  const available = provider.availability === "available";
  useEffect(() => {
    setCredentials(initialCredentials(provider, connection));
    setLabel(connection?.label ?? provider.name);
  }, [connection, provider]);
  useEffect(() => {
    setCapabilities(
      connection?.grants.find((grant) => grant.appKey === appKey && grant.enabled)?.capabilities ??
        [],
    );
  }, [connection, provider, appKey]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSave({
      label,
      credentials: Object.fromEntries(
        Object.entries(credentials).filter(([, value]) => value !== ""),
      ),
      capabilities,
      appKey,
    });
  }
  return (
    <Overlay
      open
      onClose={onClose}
      closeLabel={text("Close integration details", "Fechar detalhes da integração")}
      title={provider.name}
      description={text(
        "Shared workspace connection · CRM settings stay in the application",
        "Conexão compartilhada do workspace · configurações comerciais ficam no aplicativo",
      )}
      size="lg"
    >
      <div className="space-y-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "connection", label: text("Connection", "Conexão") },
            { value: "permissions", label: text("Apps & permissions", "Apps e permissões") },
            ...(["jobber", "quo"].includes(provider.key)
              ? [{ value: "sync" as const, label: text("Synchronizations", "Sincronizações") }]
              : []),
            { value: "activity", label: text("Activity", "Atividade") },
            ...(provider.key !== "openai"
              ? [{ value: "help" as const, label: text("Help", "Ajuda") }]
              : []),
          ]}
        />
        {tab === "sync" ? (
          connection ? (
            <IntegrationRuntimePanel
              workspaceId={workspaceId}
              connection={connection}
              enabled={runtimeEnabled}
              canManage={canManage}
              locale={locale}
              request={request}
            />
          ) : (
            <p>{text("Save the connection first.", "Salve a conexão primeiro.")}</p>
          )
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {!available ? (
          <Alert>
            {text(
              "This provider is not released. Connection and activation are unavailable.",
              "Este provedor ainda não foi liberado. Conexão e ativação estão indisponíveis.",
            )}
          </Alert>
        ) : null}
        {tab === "connection" ? (
          <>
            <p className="text-sm leading-6 text-text-muted">
              {providerDescription(provider, text)}
            </p>
            {provider.key === "openai" ? (
              <Alert tone="info">
                <ol className="list-decimal space-y-2 pl-4 text-sm">
                  <li>
                    {text(
                      "Create an API key in your own OpenAI project and save it here. API billing and ChatGPT subscriptions are separate.",
                      "Crie uma chave API no seu próprio projeto OpenAI e salve-a aqui. A cobrança da API e as assinaturas ChatGPT são separadas.",
                    )}
                  </li>
                  <li>
                    {text(
                      "Test model access with the read-only button, then select the CRM capabilities explicitly.",
                      "Teste o acesso ao modelo pelo botão somente leitura e selecione explicitamente as capacidades do CRM.",
                    )}
                  </li>
                  <li>
                    {text(
                      "In CRM Automations, choose a template, numbers, pipeline, fields and allowed transitions. Start with human review and configure daily limits.",
                      "Em Automações do CRM, escolha um modelo, números, pipeline, campos e transições permitidas. Comece com revisão humana e configure os limites diários.",
                    )}
                  </li>
                  <li>
                    {text(
                      "In Inbox, confirm the conversation's CRM lead, request analysis and review exact source evidence before applying selected changes.",
                      "No Inbox, confirme o lead da conversa, solicite a análise e confira as evidências exatas das fontes antes de aplicar as mudanças selecionadas.",
                    )}
                  </li>
                </ol>
                <a
                  className="mt-2 inline-block text-sm text-brand underline"
                  href="https://developers.openai.com/api/docs"
                  target="_blank"
                  rel="noreferrer"
                >
                  {text("Official OpenAI API documentation", "Documentação oficial da API OpenAI")}
                </a>
              </Alert>
            ) : null}
            {provider.authentication === "individual_oauth" ? (
              <Alert tone="info">
                {text(
                  "These are the workspace's OAuth app credentials. Each member authorizes their own Google account in CRM Preferences.",
                  "Estas são as credenciais do app OAuth do workspace. Cada membro autoriza sua própria conta Google em Preferências do CRM.",
                )}
              </Alert>
            ) : null}
            {connection ? (
              <div className="grid gap-3 rounded-lg bg-surface-canvas p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-text-muted">
                    {text("Credential validation", "Validação de credenciais")}
                  </p>
                  <p className="mt-1 text-sm font-semibold">{credentialText(connection, text)}</p>
                  <p className="mt-1 text-xs text-text-muted">
                    {connection.lastTestedAt
                      ? dateText(connection.lastTestedAt, locale)
                      : text("No recent provider test", "Sem teste recente no provedor")}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-text-muted">
                    {text("Synchronization", "Sincronização")}
                  </p>
                  <p className="mt-1 text-sm">
                    {connection.sync.hasError
                      ? text("Needs attention in CRM", "Requer atenção no CRM")
                      : connection.sync.lastRecordedAt
                        ? dateText(connection.sync.lastRecordedAt, locale)
                        : text("Never recorded", "Nunca registrada")}
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    {text(
                      "Credential validation does not prove a successful import.",
                      "Validar a credencial não comprova importação bem-sucedida.",
                    )}
                  </p>
                </div>
              </div>
            ) : null}
            {available ? (
              <form className="space-y-4" onSubmit={submit}>
                <Field label={text("Connection label", "Nome da conexão")}>
                  <Input
                    required
                    maxLength={120}
                    value={label}
                    disabled={disabled}
                    onChange={(event) => setLabel(event.target.value)}
                  />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  {provider.credentialFields.map((field) => (
                    <Field
                      key={field.key}
                      label={field.label}
                      description={
                        field.secret && connection?.credentialFields[field.key]
                          ? text(
                              "A credential is saved. Leave blank to keep it.",
                              "Há uma credencial salva. Deixe em branco para mantê-la.",
                            )
                          : undefined
                      }
                    >
                      <Input
                        type={field.secret ? "password" : "text"}
                        autoComplete={field.secret ? "new-password" : "off"}
                        spellCheck={false}
                        maxLength={16_384}
                        required={field.required && !connection?.credentialFields[field.key]}
                        disabled={disabled}
                        value={credentials[field.key] ?? ""}
                        onChange={(event) =>
                          setCredentials((current) => ({
                            ...current,
                            [field.key]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  ))}
                </div>
                {!connection ? (
                  <CapabilityPicker
                    text={text}
                    capabilities={appCapabilities}
                    selected={capabilities}
                    onChange={setCapabilities}
                    disabled={disabled || !apps.some((app) => app.appKey === appKey && app.enabled)}
                  />
                ) : null}
                <Button type="submit" disabled={disabled} variant="primary">
                  {busy
                    ? text("Working…", "Processando…")
                    : text("Save connection", "Salvar conexão")}
                </Button>
              </form>
            ) : null}
            {connection ? (
              <div className="space-y-3 border-t border-surface-border pt-4">
                <div className="flex flex-wrap gap-2">
                  {provider.testAvailable ? (
                    <Button disabled={disabled} onClick={() => void onTest()}>
                      {text("Test credentials (read-only)", "Testar credenciais (somente leitura)")}
                    </Button>
                  ) : null}
                  {provider.authentication === "oauth" ? (
                    <Button disabled={disabled} onClick={() => void onOAuth()}>
                      {text("Authorize / reconnect account", "Autorizar / reconectar conta")}
                    </Button>
                  ) : null}
                  {connection.operation !== "disconnected" ? (
                    <Button
                      disabled={disabled}
                      onClick={() =>
                        void onLifecycle(connection.operation === "paused" ? "resume" : "pause")
                      }
                    >
                      {connection.operation === "paused"
                        ? text("Resume", "Retomar")
                        : text("Pause", "Pausar")}
                    </Button>
                  ) : null}
                  <Button
                    disabled={disabled || connection.operation === "disconnected"}
                    variant="dangerSecondary"
                    onClick={() => setConfirmDisconnect(true)}
                  >
                    {text("Disconnect", "Desconectar")}
                  </Button>
                </div>
                <p className="text-xs leading-5 text-text-muted">
                  {["openai", "deepseek", "groq", "openrouter", "gemini"].includes(provider.key)
                    ? text(
                        "The test checks provider access without inference or customer content. API billing and free-tier limits are controlled by the provider.",
                        "O teste verifica o acesso ao provedor sem inferência nem conteúdo de clientes. A cobrança e os limites gratuitos são controlados pelo provedor.",
                      )
                    : provider.testAvailable
                      ? text(
                          "The test lists provider phone numbers. It does not send messages or import conversations.",
                          "O teste consulta números do provedor. Não envia mensagens nem importa conversas.",
                        )
                      : text(
                          "OAuth validates the account authorization. Imports and their results are managed in CRM.",
                          "O OAuth valida a autorização da conta. As importações e seus resultados são gerenciados no CRM.",
                        )}
                </p>
              </div>
            ) : null}
            {crmUrl ? (
              <a
                className="inline-block text-sm font-semibold text-brand underline"
                href={appLink(
                  crmUrl,
                  provider.key === "openai" ? "automations" : "connectors",
                  provider.key,
                )}
              >
                {provider.key === "openai"
                  ? text(
                      "Configure AI recipes and usage limits in CRM",
                      "Configurar receitas de IA e limites de uso no CRM",
                    )
                  : text(
                      "Open CRM settings and synchronization",
                      "Abrir configurações e sincronização no CRM",
                    )}
              </a>
            ) : null}
            {confirmDisconnect ? (
              <Alert tone="warning">
                <p>
                  {text(
                    "Remove local credentials and stop new use? Imported history and links are preserved. Provider-side revocation must also be done in the provider's account. Personal Calendar connections remain individually owned.",
                    "Remover as credenciais locais e impedir novo uso? O histórico e os vínculos importados serão preservados. A revogação no fornecedor também deve ser feita na conta do fornecedor. Conexões pessoais de agenda continuam individuais.",
                  )}
                </p>
                <div className="mt-3 flex gap-2">
                  <Button
                    disabled={disabled}
                    variant="danger"
                    onClick={() =>
                      void onLifecycle("disconnect").then((ok) => {
                        if (ok) setConfirmDisconnect(false);
                      })
                    }
                  >
                    {text("Confirm disconnect", "Confirmar desconexão")}
                  </Button>
                  <Button disabled={busy} onClick={() => setConfirmDisconnect(false)}>
                    {text("Cancel", "Cancelar")}
                  </Button>
                </div>
              </Alert>
            ) : null}
          </>
        ) : null}
        {tab === "permissions" ? (
          <div className="space-y-4">
            <Field label={text("Application consumer", "Aplicativo consumidor")}><Select disabled={disabled} value={appKey} onChange={(event) => setAppKey(event.target.value)}>{provider.consumers.map((key) => <option key={key} value={key} disabled={!apps.some((app) => app.appKey === key && app.enabled)}>{key.toUpperCase()}</option>)}</Select></Field>
            <p className="text-sm leading-6 text-text-muted">
              {text(
                "A grant enables an application consumer, not access for every user. Select the operations explicitly. Removing a read grant also removes access to imported data through that consumer.",
                "Um grant habilita o consumidor de um aplicativo, não o acesso de todos os usuários. Selecione explicitamente as operações. Remover um grant de leitura também retira o acesso aos dados importados por aquele consumidor.",
              )}
            </p>
            <CapabilityPicker
              text={text}
              capabilities={appCapabilities}
              selected={capabilities}
              onChange={setCapabilities}
              disabled={
                disabled || !available || !apps.some((app) => app.appKey === appKey && app.enabled)
              }
            />
            <Button
              disabled={disabled || !connection || !available}
              variant="primary"
              onClick={() => void onGrant(appKey, capabilities)}
            >
              {text("Save app permissions", "Salvar permissões do aplicativo")}
            </Button>
            {!connection ? (
              <p className="text-sm">
                {text("Save the connection first.", "Salve a conexão primeiro.")}
              </p>
            ) : null}
          </div>
        ) : null}
        {tab === "activity" ? (
          <div className="space-y-3">
            <p className="text-sm text-text-muted">
              {text(
                "Administrative operations, without credential values. Synchronization history remains in the CRM integration.",
                "Operações administrativas, sem valores de credenciais. O histórico de sincronização permanece na integração do CRM.",
              )}
            </p>
            <Button
              disabled={!connection || busy}
              onClick={() => {
                setActivityError("");
                void loadActivity()
                  .then(setActivity)
                  .catch((failure: unknown) => setActivityError(errorText(failure, locale)));
              }}
            >
              {text("Load recent activity", "Carregar atividade recente")}
            </Button>
            {activityError ? <Alert tone="danger">{activityError}</Alert> : null}
            {activity ? (
              activity.length ? (
                <ul className="space-y-2">
                  {activity.map((entry) => (
                    <li
                      className="rounded-lg border border-surface-border p-3 text-sm"
                      key={entry.id}
                    >
                      <p>{entry.action}</p>
                      <p className="mt-1 text-xs text-text-muted">
                        {dateText(entry.createdAt, locale)}
                        {entry.actorMembershipId
                          ? ` · ${text("Membership", "Membership")}: ${entry.actorMembershipId}`
                          : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  {text(
                    "No administrative activity recorded yet.",
                    "Nenhuma atividade administrativa registrada ainda.",
                  )}
                </p>
              )
            ) : null}
          </div>
        ) : null}
        {tab === "help" ? (
          <div className="space-y-4">
            <h3 className="font-semibold">{text("Setup guide", "Guia de configuração")}</h3>
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-text-muted">
              <li>{requirements(provider, text)}</li>
              <li>
                {text(
                  "Save the connection using credentials from your own provider account. Saved secrets are never returned in full.",
                  "Salve a conexão com credenciais da sua própria conta do fornecedor. Segredos salvos nunca são devolvidos por completo.",
                )}
              </li>
              <li>
                {text(
                  "Authorize CRM capabilities. Keep projection and sending disabled until you review the application's configuration.",
                  "Autorize as capacidades do CRM. Mantenha projeção e envio desabilitados até revisar a configuração do aplicativo.",
                )}
              </li>
              <li>
                {text(
                  "Use the explicit provider test or OAuth authorization. Check synchronization separately in CRM.",
                  "Use o teste explícito do provedor ou a autorização OAuth. Confira a sincronização separadamente no CRM.",
                )}
              </li>
              <li>
                {text(
                  "Configure mappings, optional record creation and existing automations in the CRM. Personal Calendar authorization is in Preferences.",
                  "Configure mapeamentos, criação opcional de registros e automações existentes no CRM. A autorização pessoal de agenda fica em Preferências.",
                )}
              </li>
            </ol>
            <Alert tone="info">
              {provider.key === "quo"
                ? text(
                    "Inbox currently uses workspace-wide visibility. Do not assume team isolation or monitoring by IVR option. Missed-call deadlines are not implemented in this release.",
                    "O Inbox ainda usa visibilidade por workspace. Não presuma isolamento por time nem monitoramento por opção da URA. Prazos de chamadas perdidas ainda não estão implementados nesta entrega.",
                  )
                : provider.key === "google_ads"
                  ? text(
                      "This connector imports campaign performance, not individual LSA leads. The legacy API version still needs its dedicated upgrade.",
                      "Este conector importa desempenho de campanhas, não leads LSA individuais. A versão legada da API ainda precisa de atualização específica.",
                    )
                  : provider.key === "jobber"
                    ? text(
                        "Clients, requests, jobs, visits and invoices are supported. Quotes and ERP financial projections are not released. Existing optional CRM projections retain their configured meaning.",
                        "Clientes, requests, jobs, visitas e faturas são suportados. Quotes e projeções financeiras ERP ainda não foram liberados. Projeções opcionais existentes do CRM mantêm seu significado configurado.",
                      )
                    : text(
                        "Only capabilities listed in this screen are implemented. Check application settings and account permissions before activating effects.",
                        "Somente as capacidades listadas nesta tela estão implementadas. Confira as configurações do aplicativo e as permissões da conta antes de ativar efeitos.",
                      )}
            </Alert>
            {provider.documentationUrl ? (
              <a
                className="inline-flex items-center gap-2 text-sm font-semibold text-brand underline"
                href={provider.documentationUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {text(
                  "Official documentation (opens a new tab)",
                  "Documentação oficial (abre nova aba)",
                )}
                <AppIcon name="external" />
              </a>
            ) : null}
            <p className="text-xs text-text-muted">
              {text(
                "Guide version 1 · Updated October 28, 2026",
                "Guia versão 1 · Atualizado em 28/10/2026",
              )}
            </p>
          </div>
        ) : null}
      </div>
    </Overlay>
  );
}

function CapabilityPicker({
  capabilities,
  selected,
  disabled,
  onChange,
  text,
}: {
  capabilities: string[];
  selected: string[];
  disabled: boolean;
  onChange: (value: string[]) => void;
  text: Text;
}) {
  const labels: Record<string, [string, string]> = {
    "ai.read": [
      "Read AI results subject to source and lead access",
      "Ler resultados de IA respeitando o acesso às fontes e leads",
    ],
    "ai.chat": ["Read-only workspace assistant", "Assistente consultivo do workspace"],
    "ai.analyze": [
      "Analyze the explicitly selected communications",
      "Analisar as comunicações explicitamente selecionadas",
    ],
    "ai.apply": [
      "Apply reviewed or explicitly authorized CRM changes",
      "Aplicar mudanças revisadas ou explicitamente autorizadas no CRM",
    ],
    "communications.analyze": [
      "Use authorized Quo content in configured AI recipes",
      "Usar conteúdo Quo autorizado nas receitas de IA configuradas",
    ],
  };
  return (
    <fieldset disabled={disabled} className="space-y-2 rounded-lg border border-surface-border p-4">
      <legend className="px-1 text-sm font-semibold">
        {text("CRM · authorized capabilities", "CRM · capacidades autorizadas")}
      </legend>
      {capabilities.map((capability) => (
        <label className="flex items-start gap-3 text-sm" key={capability}>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-brand"
            checked={selected.includes(capability)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, capability]
                  : selected.filter((value) => value !== capability),
              )
            }
          />
          <span>
            {labels[capability] ? text(...labels[capability]) : capabilityText(capability, text)}
            <code className="mt-0.5 block text-xs text-text-muted">{capability}</code>
          </span>
        </label>
      ))}
      {!capabilities.length ? (
        <p className="text-sm text-text-muted">
          {text("No released capabilities.", "Nenhuma capacidade liberada.")}
        </p>
      ) : null}
    </fieldset>
  );
}

function initialCredentials(provider: IntegrationProvider, connection?: IntegrationConnection) {
  return Object.fromEntries(
    provider.credentialFields.map((field) => [
      field.key,
      field.secret ? "" : (connection?.credentialFields[field.key] ?? ""),
    ]),
  );
}
function appLink(base: string, page: string, provider?: string) {
  const url = new URL(base, window.location.origin);
  url.searchParams.set("page", page);
  if (provider) url.searchParams.set("integration", provider);
  return url.href;
}
function dateText(value: string, locale: string) {
  return new Date(value).toLocaleString(locale);
}
function stateText(value: string, text: Text) {
  const states: Record<string, [string, string]> = {
    all: ["All states", "Todos os estados"],
    connected: ["Validated and active", "Validada e ativa"],
    pending: ["Setup pending", "Configuração pendente"],
    attention: ["Needs attention", "Requer atenção"],
    paused: ["Paused", "Pausadas"],
    coming_soon: ["Coming soon", "Em breve"],
  };
  return states[value] ? text(...states[value]) : value;
}
function categoryText(value: string, text: Text) {
  const categories: Record<string, [string, string]> = {
    communication: ["Communication", "Comunicação"],
    operations: ["Operations", "Operação"],
    marketing: ["Marketing", "Marketing"],
    calendar: ["Calendar", "Agenda"],
    data: ["Data", "Dados"],
    ai: ["AI", "IA"],
  };
  return categories[value] ? text(...categories[value]) : value;
}
function credentialText(connection: IntegrationConnection, text: Text) {
  return connection.credentialStatus === "verified"
    ? text("Provider test / OAuth recorded", "Teste do provedor / OAuth registrado")
    : connection.credentialStatus === "error"
      ? text("Test failed — review credentials", "Teste falhou — revise as credenciais")
      : connection.credentialStatus === "missing"
        ? text("Reconnect required", "Reconexão necessária")
        : text("Not recently verified", "Sem verificação recente");
}
function operationText(connection: IntegrationConnection, text: Text) {
  return connection.operation === "disconnected"
    ? text("Disconnected", "Desconectada")
    : connection.operation === "paused"
      ? text("Paused", "Pausada")
      : connection.credentialStatus === "verified"
        ? text("Active", "Ativa")
        : text("Setup / validation pending", "Configuração / validação pendente");
}
function capabilityText(value: string, text: Text) {
  const labels: Record<string, [string, string]> = {
    "communications.read": ["Read imported conversations", "Ler conversas importadas"],
    "communications.sync": [
      "Import communications and configured optional records",
      "Importar comunicações e registros opcionais configurados",
    ],
    "sms.send": [
      "Send authorized SMS replies and campaigns",
      "Enviar respostas e campanhas SMS autorizadas",
    ],
    "jobber.read": [
      "Read imported Jobber data and reports",
      "Ler dados e relatórios importados do Jobber",
    ],
    "jobber.sync": ["Import Jobber operational data", "Importar dados operacionais do Jobber"],
    "jobber.project": [
      "Apply configured CRM reconciliation and projections",
      "Aplicar conciliação e projeções configuradas no CRM",
    ],
    "slack.receive": [
      "Create leads from configured Slack messages",
      "Criar leads a partir das mensagens Slack configuradas",
    ],
    "slack.notify": [
      "Send configured Slack notifications",
      "Enviar notificações Slack configuradas",
    ],
    "ads.read": ["Query campaign performance", "Consultar desempenho de campanhas"],
    "calendar.sync": [
      "Enable individually authorized calendar synchronization",
      "Habilitar sincronização de agendas autorizadas individualmente",
    ],
  };
  return labels[value] ? text(...labels[value]) : value;
}
function providerDescription(provider: IntegrationProvider, text: Text) {
  const copy: Record<string, [string, string]> = {
    openai: [
      "Analyze selected SMS and available call content with your API key, evidence and CRM review. Connecting does not activate analysis.",
      "Analise SMS selecionados e conteúdo disponível de ligações com sua chave API, evidências e revisão no CRM. Conectar não ativa análises.",
    ],
    quo: [
      "SMS conversations, call history and authorized sending through the existing CRM communication module.",
      "Conversas SMS, histórico de chamadas e envio autorizado pelo módulo de comunicação existente do CRM.",
    ],
    jobber: [
      "Import operational data, compare records and use optional CRM projections.",
      "Importe dados operacionais, compare registros e utilize projeções opcionais para o CRM.",
    ],
    slack: [
      "Structured messages create leads; configured CRM events can notify Slack channels.",
      "Mensagens estruturadas criam leads; eventos configurados do CRM podem notificar canais Slack.",
    ],
    google_calendar: [
      "Workspace OAuth app setup with individual authorization for each member's calendar.",
      "Configuração do app OAuth no workspace, com autorização individual da agenda de cada membro.",
    ],
    google_ads: [
      "Advertising performance for CRM analytics. Individual LSA lead import is pending.",
      "Desempenho publicitário para analytics do CRM. A importação individual de leads LSA está pendente.",
    ],
  };
  const entry = copy[provider.key];
  return entry
    ? text(...entry)
    : text(
        "Provider not released for use in this installation.",
        "Provedor ainda não liberado para uso nesta instalação.",
      );
}
function requirements(provider: IntegrationProvider, text: Text) {
  return provider.key === "quo"
    ? text(
        "Generate an API key with an authorized Quo administrator. SMS sending requires provider and carrier authorization. API access does not establish team isolation.",
        "Gere uma chave API com um administrador autorizado do Quo. O envio SMS depende de autorização do fornecedor e da operadora. Acesso à API não estabelece isolamento por time.",
      )
    : provider.key === "jobber"
      ? text(
          "Configure a Jobber OAuth app, its read scopes and exact callback URL. Distribution and account limits depend on provider approval.",
          "Configure um app OAuth Jobber, seus escopos de leitura e a URL exata de callback. Distribuição e limites de contas dependem da aprovação do fornecedor.",
        )
      : provider.key === "google_ads"
        ? text(
            "The installation needs Google OAuth and a Google Ads developer token. Enter an authorized client account and, if needed, a manager ID.",
            "A instalação precisa de OAuth Google e developer token Google Ads. Informe uma conta cliente autorizada e, quando necessário, um ID de gerenciadora.",
          )
        : provider.key === "slack"
          ? text(
              "Create a Slack app with OAuth credentials, signing secret and access to the configured channels. Test-message actions in CRM send real messages only when explicitly requested.",
              "Crie um app Slack com credenciais OAuth, segredo de assinatura e acesso aos canais configurados. Ações de teste de mensagem no CRM enviam mensagens reais somente quando solicitadas explicitamente.",
            )
          : text(
              "Configure a Google Calendar OAuth app and the CRM public URL. Members must authorize their own account and select a destination calendar.",
              "Configure um app OAuth Google Calendar e a URL pública do CRM. Os membros precisam autorizar a própria conta e selecionar uma agenda de destino.",
            );
}
function errorText(failure: unknown, locale: string) {
  const text: Text = (en, pt) => (locale === "pt-BR" ? pt : en);
  const code = failure instanceof Error ? failure.message : "";
  if (code === "integration_changed" || code === "integration_oauth_connection_changed")
    return text(
      "The connection changed. Refresh before retrying; your newer settings were preserved.",
      "A conexão mudou. Atualize antes de tentar novamente; as configurações mais recentes foram preservadas.",
    );
  if (code === "integration_connection_test_failed")
    return text(
      "Credential test failed. Check the key, provider access and connectivity, then retry.",
      "O teste de credenciais falhou. Confira a chave, o acesso no provedor e a conectividade e tente novamente.",
    );
  if (code === "connector_already_configured")
    return text(
      "This provider already has a connection. Manage the existing connection to preserve links.",
      "Este provedor já possui uma conexão. Gerencie a conexão existente para preservar vínculos.",
    );
  if (code === "integration_workspace_url_required")
    return text(
      "Set WORKSPACE_PUBLIC_URL in the API installation before starting OAuth from Workspace.",
      "Configure WORKSPACE_PUBLIC_URL na instalação da API antes de iniciar OAuth pelo Workspace.",
    );
  if (code === "oauth_redirect_uri_not_configured")
    return text(
      "Configure the exact HTTPS OAuth callback in the installation and the provider app before authorizing.",
      "Configure o callback OAuth HTTPS exato na instalação e no app do fornecedor antes de autorizar.",
    );
  if (code === "integration_account_mismatch")
    return text(
      "The account or available channels do not match the existing links. Review access before reconnecting; the links were preserved.",
      "A conta ou os canais disponíveis não correspondem aos vínculos existentes. Revise o acesso antes de reconectar; os vínculos foram preservados.",
    );
  if (code === "integration_credential_test_required")
    return text(
      "Test the replacement credential before importing or sending.",
      "Teste a credencial substituída antes de importar ou enviar.",
    );
  if (code === "secrets_encryption_key_required")
    return text(
      "The installation must configure SECRETS_ENCRYPTION_KEY before saving credentials.",
      "A instalação precisa configurar SECRETS_ENCRYPTION_KEY antes de salvar credenciais.",
    );
  if (code === "permission_denied" || code === "workspace_admin_required")
    return text(
      "An authorized workspace administrator is required.",
      "É necessário um administrador autorizado do workspace.",
    );
  return text(
    "Could not complete the operation. Check the fields, session and installation configuration, then refresh and retry.",
    "Não foi possível concluir a operação. Confira os campos, a sessão e a configuração da instalação; depois atualize e tente novamente.",
  );
}
