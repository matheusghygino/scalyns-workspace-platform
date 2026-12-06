import { fetchJson, getLocale } from "@scalyns/sdk";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  LoadingState,
  Overlay,
  PageHeader,
  Select,
} from "@scalyns/ui";
import { FormEvent, useEffect, useMemo, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { socialApi } from "./api";
import {
  EmptySocialState,
  SocialAccountAvatar,
  SocialPlatformBadge,
  SocialStatusBadge,
  socialFormatDateTime,
} from "./shared";
import {
  capabilityLabel,
  platformLabel,
  type SocialAccount,
  type SocialClient,
  type SocialConfig,
  type SocialDiscovery,
} from "./types";

interface OrganizationOption {
  id: string;
  name: string;
}

export function SocialAccountsPage(props: { permissions: string[]; workspaceId: string }) {
  const canManage = props.permissions.includes("social.accounts.manage.workspace");
  const canManageClients = props.permissions.includes("social.clients.manage.workspace");
  const [config, setConfig] = useState<SocialConfig | null>(null);
  const [clients, setClients] = useState<SocialClient[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [clientOpen, setClientOpen] = useState(false);
  const [clientDraft, setClientDraft] = useState({
    name: "",
    organizationId: "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  const [discovery, setDiscovery] = useState<SocialDiscovery | null>(null);
  const [selection, setSelection] = useState<
    Record<string, { clientId: string; selected: boolean }>
  >({});
  const [discoveryClientName, setDiscoveryClientName] = useState("");

  useEffect(() => {
    void loadAll();
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("socialError");
    if (oauthError)
      setError(
        oauthError === "access_denied"
          ? text("Meta authorization was cancelled.", "A autorização da Meta foi cancelada.")
          : text(
              `Could not connect Meta (${oauthError}).`,
              `Não foi possível conectar a Meta (${oauthError}).`,
            ),
      );
    if (params.get("socialConnected"))
      setNotice(
        text(
          "Meta authorization completed. Choose the accounts to connect.",
          "Autorização da Meta concluída. Escolha as contas para conectar.",
        ),
      );
    const discoveryId = params.get("socialDiscovery");
    if (discoveryId) void openDiscovery(discoveryId);
  }, [props.workspaceId]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [configPayload, clientsPayload, accountsPayload] = await Promise.all([
        socialApi.config(props.workspaceId),
        socialApi.clients(props.workspaceId),
        socialApi.accounts(props.workspaceId),
      ]);
      setConfig(configPayload);
      setClients(clientsPayload.clients ?? []);
      setAccounts(accountsPayload.accounts ?? []);
      if (canManageClients) {
        const response = await fetchJson("/organizations?limit=200", {
          workspaceId: props.workspaceId,
        });
        if (response.ok) {
          const payload = (await response.json()) as { organizations?: OrganizationOption[] };
          setOrganizations(payload.organizations ?? []);
        }
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : text("Request failed", "Falha na requisição"),
      );
    } finally {
      setLoading(false);
    }
  }

  async function openDiscovery(id: string) {
    try {
      const [payload, clientPayload] = await Promise.all([
        socialApi.discovery(props.workspaceId, id),
        socialApi.clients(props.workspaceId),
      ]);
      const availableClients = clientPayload.clients ?? [];
      setClients(availableClients);
      setDiscovery(payload);
      const next: Record<string, { clientId: string; selected: boolean }> = {};
      for (const account of payload.accounts) {
        const existing = payload.existingAccounts.find(
          (item) =>
            item.platform === account.platform &&
            item.externalAccountId === account.externalAccountId,
        );
        next[account.key] = {
          clientId: existing?.socialClientId ?? availableClients[0]?.id ?? "",
          selected: true,
        };
      }
      setSelection(next);
      const url = new URL(window.location.href);
      url.searchParams.delete("socialDiscovery");
      url.searchParams.delete("socialConnected");
      window.history.replaceState(null, "", url);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text(
              "Could not load discovered accounts.",
              "Não foi possível carregar as contas descobertas.",
            ),
      );
    }
  }

  async function connectMeta() {
    setBusy("oauth");
    setError("");
    try {
      const payload = await socialApi.startMetaOauth(props.workspaceId);
      window.location.href = payload.authorizationUrl;
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text(
              "Could not start Meta authorization.",
              "Não foi possível iniciar a autorização da Meta.",
            ),
      );
      setBusy(null);
    }
  }

  async function createClient(event: FormEvent) {
    event.preventDefault();
    if (!clientDraft.name.trim() && !clientDraft.organizationId) return;
    setBusy("client");
    setError("");
    try {
      const payload = await socialApi.createClient(props.workspaceId, {
        name: clientDraft.name.trim() || undefined,
        organizationId: clientDraft.organizationId || null,
        timezone: clientDraft.timezone || "UTC",
      });
      setClients((items) => [...items, { ...payload.client, accountCount: 0 }]);
      setClientOpen(false);
      setClientDraft({
        name: "",
        organizationId: "",
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      setNotice(text("Client created.", "Cliente criado."));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not create client.", "Não foi possível criar o cliente."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function createClientForDiscovery() {
    if (!discoveryClientName.trim()) return;
    setBusy("discovery-client");
    try {
      const payload = await socialApi.createClient(props.workspaceId, {
        name: discoveryClientName.trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      setClients((items) => [...items, { ...payload.client, accountCount: 0 }]);
      setSelection((current) =>
        Object.fromEntries(
          Object.entries(current).map(([key, value]) => [
            key,
            { ...value, clientId: value.clientId || payload.client.id },
          ]),
        ),
      );
      setDiscoveryClientName("");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not create client.", "Não foi possível criar o cliente."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function finalizeDiscovery() {
    if (!discovery) return;
    const accountsToConnect = discovery.accounts.filter(
      (account) => selection[account.key]?.selected,
    );
    if (!accountsToConnect.length) {
      setError(text("Select at least one account.", "Selecione pelo menos uma conta."));
      return;
    }
    if (accountsToConnect.some((account) => !selection[account.key]?.clientId)) {
      setError(
        text(
          "Choose a client for every selected account.",
          "Escolha um cliente para cada conta selecionada.",
        ),
      );
      return;
    }
    setBusy("finalize");
    setError("");
    try {
      await socialApi.finalizeDiscovery(props.workspaceId, {
        accounts: accountsToConnect.map((account) => ({
          externalAccountId: account.externalAccountId,
          platform: account.platform,
          socialClientId: selection[account.key]!.clientId,
        })),
        discoveryId: discovery.id,
      });
      setDiscovery(null);
      setNotice(text("Accounts connected.", "Contas conectadas."));
      await loadAll();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not connect accounts.", "Não foi possível conectar as contas."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function accountAction(
    account: SocialAccount,
    action: "test" | "sync" | "pause" | "resume" | "disconnect",
  ) {
    setBusy(`${action}:${account.id}`);
    setError("");
    try {
      if (action === "test") await socialApi.testAccount(props.workspaceId, account.id);
      else if (action === "sync") await socialApi.syncAccount(props.workspaceId, account.id);
      else if (action === "pause")
        await socialApi.updateAccount(props.workspaceId, account.id, { status: "paused" });
      else if (action === "resume")
        await socialApi.updateAccount(props.workspaceId, account.id, { status: "connected" });
      else if (action === "disconnect")
        await socialApi.disconnectAccount(props.workspaceId, account.id);
      await loadAll();
      setNotice(
        action === "disconnect"
          ? text(
              "Account disconnected. History is preserved.",
              "Conta desconectada. O histórico foi preservado.",
            )
          : text("Account updated.", "Conta atualizada."),
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Account action failed.", "A ação na conta falhou."),
      );
    } finally {
      setBusy(null);
    }
  }

  async function changeAccountClient(account: SocialAccount, socialClientId: string) {
    setBusy(`client:${account.id}`);
    try {
      await socialApi.updateAccount(props.workspaceId, account.id, { socialClientId });
      setAccounts((items) =>
        items.map((item) =>
          item.id === account.id
            ? {
                ...item,
                socialClientId,
                clientName:
                  clients.find((client) => client.id === socialClientId)?.name ?? item.clientName,
              }
            : item,
        ),
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : text("Could not move account.", "Não foi possível mover a conta."),
      );
    } finally {
      setBusy(null);
    }
  }

  const accountsByClient = useMemo(() => {
    const map = new Map<string, SocialAccount[]>();
    for (const account of accounts) {
      const list = map.get(account.socialClientId) ?? [];
      list.push(account);
      map.set(account.socialClientId, list);
    }
    return map;
  }, [accounts]);

  if (loading) return <LoadingState label={text("Loading accounts", "Carregando contas")} />;

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            {canManageClients ? (
              <Button onClick={() => setClientOpen(true)}>
                {text("New client", "Novo cliente")}
              </Button>
            ) : null}
            <Button
              disabled={!canManage || !config?.metaConfigured || busy === "oauth"}
              onClick={() => void connectMeta()}
              variant="primary"
            >
              {busy === "oauth"
                ? text("Opening Meta...", "Abrindo Meta...")
                : text("Connect Instagram / Facebook", "Conectar Instagram / Facebook")}
            </Button>
          </div>
        }
        description={text(
          "Connect multiple Instagram and Facebook accounts, group them by client and monitor token health.",
          "Conecte várias contas do Instagram e Facebook, agrupe por cliente e acompanhe a saúde dos tokens.",
        )}
        eyebrow="Social media"
        title={text("Accounts and clients", "Contas e clientes")}
      />

      {error ? (
        <Alert tone="danger" title={text("Action failed", "A ação falhou")}>
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert tone="success" title={text("Done", "Concluído")}>
          {notice}
        </Alert>
      ) : null}
      {!config?.metaConfigured ? (
        <Alert
          tone="warning"
          title={text("Meta credentials are missing", "Credenciais da Meta ausentes")}
        >
          {text(
            "Configure META_SOCIAL_APP_ID, META_SOCIAL_APP_SECRET and META_SOCIAL_REDIRECT_URI to enable the connection flow.",
            "Configure META_SOCIAL_APP_ID, META_SOCIAL_APP_SECRET e META_SOCIAL_REDIRECT_URI para habilitar o fluxo de conexão.",
          )}
        </Alert>
      ) : null}
      {config && !config.webhookConfigured ? (
        <Alert
          tone="warning"
          title={text("Meta webhook token is missing", "Token de webhook da Meta ausente")}
        >
          {text(
            "Comments and reviews will still be fetched by polling, but webhooks need META_WEBHOOK_VERIFY_TOKEN.",
            "Comentários e avaliações ainda serão buscados por polling, mas os webhooks precisam de META_WEBHOOK_VERIFY_TOKEN.",
          )}
        </Alert>
      ) : null}

      {clients.length === 0 ? (
        <EmptySocialState
          action={
            canManageClients ? (
              <Button onClick={() => setClientOpen(true)}>
                {text("Create the first client", "Criar o primeiro cliente")}
              </Button>
            ) : undefined
          }
          description={text(
            "Create a client group before connecting social accounts.",
            "Crie um grupo de cliente antes de conectar contas sociais.",
          )}
          title={text("No social clients yet", "Nenhum cliente social ainda")}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {clients.map((client) => {
            const clientAccounts = accountsByClient.get(client.id) ?? [];
            return (
              <Card
                key={client.id}
                description={
                  client.organizationName
                    ? `${text("Organization", "Organização")}: ${client.organizationName} · ${client.timezone}`
                    : `${client.timezone}`
                }
                title={client.name}
              >
                {clientAccounts.length === 0 ? (
                  <p className="py-4 text-sm text-text-muted">
                    {text(
                      "No accounts connected for this client.",
                      "Nenhuma conta conectada para este cliente.",
                    )}
                  </p>
                ) : (
                  <ul className="divide-y divide-surface-border">
                    {clientAccounts.map((account) => (
                      <li className="py-3" key={account.id}>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <SocialAccountAvatar
                              avatarUrl={account.avatarUrl}
                              name={account.displayName}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-text-primary">
                                  {account.displayName}
                                </span>
                                <SocialPlatformBadge platform={account.platform} />
                                <SocialStatusBadge status={account.status} />
                              </div>
                              <div className="mt-0.5 text-xs text-text-muted">
                                {account.username ? `@${account.username} · ` : ""}
                                {text("last sync", "última sync")}:{" "}
                                {socialFormatDateTime(account.lastSyncedAt)}
                              </div>
                              {account.lastError ? (
                                <div className="mt-1 text-xs text-danger">{account.lastError}</div>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {canManage ? (
                              <Select
                                className="h-8 py-1 text-xs"
                                value={account.socialClientId}
                                onChange={(event) =>
                                  void changeAccountClient(account, event.target.value)
                                }
                              >
                                {clients.map((option) => (
                                  <option key={option.id} value={option.id}>
                                    {option.name}
                                  </option>
                                ))}
                              </Select>
                            ) : null}
                            <Button
                              size="sm"
                              disabled={busy === `test:${account.id}`}
                              onClick={() => void accountAction(account, "test")}
                            >
                              {text("Test", "Testar")}
                            </Button>
                            <Button
                              size="sm"
                              disabled={busy === `sync:${account.id}`}
                              onClick={() => void accountAction(account, "sync")}
                            >
                              {text("Sync", "Sincronizar")}
                            </Button>
                            {canManage ? (
                              <Button
                                size="sm"
                                disabled={busy === `pause:${account.id}`}
                                onClick={() =>
                                  void accountAction(
                                    account,
                                    account.status === "paused" ? "resume" : "pause",
                                  )
                                }
                              >
                                {account.status === "paused"
                                  ? text("Resume", "Retomar")
                                  : text("Pause", "Pausar")}
                              </Button>
                            ) : null}
                            {canManage ? (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busy === `disconnect:${account.id}`}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      text(
                                        "Disconnect this account? Published history is preserved.",
                                        "Desconectar esta conta? O histórico publicado é preservado.",
                                      ),
                                    )
                                  )
                                    void accountAction(account, "disconnect");
                                }}
                              >
                                {text("Disconnect", "Desconectar")}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Overlay
        open={clientOpen}
        onClose={() => setClientOpen(false)}
        size="md"
        title={text("New social client", "Novo cliente social")}
      >
        <form className="space-y-4" onSubmit={(event) => void createClient(event)}>
          <Field
            label={text("Organization (optional)", "Organização (opcional)")}
            description={text(
              "Link an existing CRM organization as the client.",
              "Vincule uma organização existente do CRM como cliente.",
            )}
          >
            <Select
              value={clientDraft.organizationId}
              onChange={(event) => {
                const organizationId = event.target.value;
                const organization = organizations.find((item) => item.id === organizationId);
                setClientDraft((draft) => ({
                  ...draft,
                  name: organization?.name ?? draft.name,
                  organizationId,
                }));
              }}
            >
              <option value="">{text("No organization", "Sem organização")}</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={text("Client name", "Nome do cliente")}>
            <Input
              required={!clientDraft.organizationId}
              value={clientDraft.name}
              onChange={(event) =>
                setClientDraft((draft) => ({ ...draft, name: event.target.value }))
              }
            />
          </Field>
          <Field
            label={text("Timezone", "Fuso horário")}
            description="IANA timezone, e.g. America/New_York"
          >
            <Input
              value={clientDraft.timezone}
              onChange={(event) =>
                setClientDraft((draft) => ({ ...draft, timezone: event.target.value }))
              }
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setClientOpen(false)} type="button">
              {text("Cancel", "Cancelar")}
            </Button>
            <Button disabled={busy === "client"} type="submit" variant="primary">
              {busy === "client"
                ? text("Creating...", "Criando...")
                : text("Create client", "Criar cliente")}
            </Button>
          </div>
        </form>
      </Overlay>

      <Overlay
        open={Boolean(discovery)}
        onClose={() => setDiscovery(null)}
        size="lg"
        title={text(
          "Choose Instagram and Facebook accounts",
          "Escolha as contas do Instagram e Facebook",
        )}
      >
        {discovery ? (
          <div className="space-y-4">
            <p className="text-sm text-text-muted">
              {text("Meta authorization", "Autorização da Meta")}:{" "}
              <strong>{discovery.label}</strong>.{" "}
              {text(
                "Select the accounts to connect and assign each one to a client.",
                "Selecione as contas para conectar e atribua cada uma a um cliente.",
              )}
            </p>
            <div className="max-h-[50vh] space-y-2 overflow-auto pr-1">
              {discovery.accounts.map((account) => {
                const row = selection[account.key];
                const [enPlatform, ptPlatform] = platformLabel(account.platform);
                return (
                  <div
                    className={`rounded-xl border p-3 ${row?.selected ? "border-brand bg-brand-soft/40" : "border-surface-border bg-surface-panel"}`}
                    key={account.key}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        checked={row?.selected ?? false}
                        type="checkbox"
                        onChange={(event) =>
                          setSelection((current) => ({
                            ...current,
                            [account.key]: {
                              clientId: current[account.key]?.clientId ?? clients[0]?.id ?? "",
                              selected: event.target.checked,
                            },
                          }))
                        }
                      />
                      <SocialAccountAvatar
                        avatarUrl={account.avatarUrl}
                        name={account.displayName}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-text-primary">
                            {account.displayName}
                          </span>
                          <SocialPlatformBadge platform={account.platform} />
                          {discovery.existingAccounts.some(
                            (item) =>
                              item.platform === account.platform &&
                              item.externalAccountId === account.externalAccountId,
                          ) ? (
                            <span className="text-[11px] font-semibold text-info">
                              {text("already connected", "já conectada")}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-text-muted">
                          {account.username ? `@${account.username}` : account.externalAccountId} ·{" "}
                          {getLocale() === "pt-BR" ? ptPlatform : enPlatform} ·{" "}
                          {account.capabilities
                            .map(
                              (capability) =>
                                capabilityLabel(capability)[getLocale() === "pt-BR" ? 1 : 0],
                            )
                            .filter(Boolean)
                            .slice(0, 3)
                            .join(", ")}
                        </div>
                      </div>
                      <Select
                        className="h-9 w-56 text-sm"
                        disabled={!row?.selected}
                        value={row?.clientId ?? ""}
                        onChange={(event) =>
                          setSelection((current) => ({
                            ...current,
                            [account.key]: {
                              clientId: event.target.value,
                              selected: current[account.key]?.selected ?? true,
                            },
                          }))
                        }
                      >
                        <option value="">{text("Select a client", "Selecione um cliente")}</option>
                        {clients.map((client) => (
                          <option key={client.id} value={client.id}>
                            {client.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-surface-border p-3">
              <Input
                className="max-w-xs"
                placeholder={text(
                  "New client name for these accounts",
                  "Nome do novo cliente para estas contas",
                )}
                value={discoveryClientName}
                onChange={(event) => setDiscoveryClientName(event.target.value)}
              />
              <Button
                disabled={busy === "discovery-client" || !discoveryClientName.trim()}
                onClick={() => void createClientForDiscovery()}
                type="button"
              >
                {text("Create client", "Criar cliente")}
              </Button>
              <span className="text-xs text-text-subtle">
                {text(
                  "Creates a standalone client and uses it for accounts without a client.",
                  "Cria um cliente independente e o usa para contas sem cliente.",
                )}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setDiscovery(null)} type="button">
                {text("Cancel", "Cancelar")}
              </Button>
              <Button
                disabled={busy === "finalize"}
                onClick={() => void finalizeDiscovery()}
                variant="primary"
              >
                {busy === "finalize"
                  ? text("Connecting...", "Conectando...")
                  : text("Connect selected accounts", "Conectar contas selecionadas")}
              </Button>
            </div>
          </div>
        ) : null}
      </Overlay>
    </div>
  );
}
