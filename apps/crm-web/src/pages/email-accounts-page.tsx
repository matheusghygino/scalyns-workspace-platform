import { fetchJson, t } from "@scalyns/sdk";
import { Alert, PageHeader, Tabs } from "@scalyns/ui";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { AccountsTab } from "./email-account-components";
import { AccountType, EmailAccount, PostalMarketingConfig, providerPresets } from "./email-account-model";
import { ComposeTab, EmailMessage, EmailThread, InboxTab } from "./email-communication-components";

type EmailAccountsTab = "accounts" | "inbox" | "compose";

const tabs: Array<{ label: string; value: EmailAccountsTab }> = [
  { label: "Contas", value: "accounts" },
  { label: "Caixa de entrada", value: "inbox" },
  { label: "Enviar", value: "compose" },
];

export function EmailAccountsPage(props: { workspaceId: string }) {
  const [tab, setTab] = useState<EmailAccountsTab>("accounts");
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [threads, setThreads] = useState<EmailThread[]>([]);
  const [selectedThread, setSelectedThread] = useState<{ messages: EmailMessage[]; thread: EmailThread } | null>(null);
  const [postalConfig, setPostalConfig] = useState<PostalMarketingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [inboxAccountId, setInboxAccountId] = useState("all");
  const [inboxFolder, setInboxFolder] = useState("inbox");

  const loadAll = useCallback(async function loadAll() {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const [accountsResponse, threadsResponse, postalConfigResponse] = await Promise.all([
        fetchJson("/email/accounts", { workspaceId: props.workspaceId }),
        fetchJson(emailThreadsPath(inboxAccountId, inboxFolder), { workspaceId: props.workspaceId }),
        fetchJson("/email/marketing/postal-config", { workspaceId: props.workspaceId }),
      ]);
      await applyJson(accountsResponse, (payload) => setAccounts(arrayValue<EmailAccount>(payload.accounts)));
      if (threadsResponse.ok) {
        const threadItems = arrayValue<EmailThread>((await threadsResponse.json()).threads);
        setThreads(threadItems);
        setSelectedThread((current) => current && threadItems.some((thread) => thread.id === current.thread.id) ? current : null);
      }
      if (postalConfigResponse.ok) setPostalConfig(((await postalConfigResponse.json()).postal as PostalMarketingConfig) ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }, [props.workspaceId, inboxAccountId, inboxFolder]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function applyJson(response: Response, apply: (payload: Record<string, unknown>) => void) {
    const payload = await response.json();
    if (!response.ok) throw new Error(getApiErrorMessage(payload));
    apply(payload);
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const type = value(form, "type") as AccountType;
    const providerPreset = value(form, "providerPreset");
    const preset = providerPresets[providerPreset] ?? providerPresets.custom!;
    const serverHost = value(form, "serverHost");
    const smtpHost = value(form, "smtpHost") || serverHost;
    const imapHost = value(form, "imapHost") || serverHost;
    const email = value(form, "email").toLowerCase();
    if (accounts.some((account) => account.email.toLowerCase() === email)) {
      setError("Esta conta de email ja foi adicionada.");
      return;
    }
    if (providerPreset === "postal" && postalConfig?.enabled && !value(form, "smtpPassword")) {
      await request("/email/accounts/scalyns-postal", "POST", removeEmpty({ displayName: value(form, "displayName"), email, replyTo: value(form, "replyTo") }), "Conta Postal criada");
      formElement.reset();
      return;
    }
    const payload = removeEmpty({
      displayName: value(form, "displayName"),
      email,
      imapHost: preset.smtpOnly ? "" : imapHost,
      imapPassword: preset.smtpOnly ? "" : value(form, "imapPassword"),
      imapPort: preset.smtpOnly ? undefined : numberValue(form, "imapPort"),
      imapSecure: preset.smtpOnly ? undefined : value(form, "imapSecure") !== "false",
      imapUsername: preset.smtpOnly ? "" : value(form, "imapUsername"),
      replyTo: value(form, "replyTo"),
      smtpHost,
      smtpPassword: value(form, "smtpPassword"),
      smtpPort: numberValue(form, "smtpPort"),
      smtpSecure: value(form, "smtpSecure") !== "false",
      smtpUsername: value(form, "smtpUsername"),
      type,
    });
    await request("/email/accounts", "POST", payload, "Conta criada");
    formElement.reset();
  }

  async function updateAccount(accountId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const type = value(form, "type") as AccountType;
    const email = value(form, "email").toLowerCase();
    if (accounts.some((account) => account.id !== accountId && account.email.toLowerCase() === email)) {
      setError("Esta conta de email ja foi adicionada.");
      return;
    }
    await request(`/email/accounts/${accountId}`, "PATCH", removeEmpty({
      displayName: value(form, "displayName"),
      email,
      imapHost: value(form, "imapHost"),
      imapPassword: value(form, "imapPassword"),
      imapPort: numberValue(form, "imapPort"),
      imapSecure: value(form, "imapSecure") !== "false",
      imapUsername: value(form, "imapUsername"),
      replyTo: value(form, "replyTo"),
      smtpHost: value(form, "smtpHost"),
      smtpPassword: value(form, "smtpPassword"),
      smtpPort: numberValue(form, "smtpPort"),
      smtpSecure: value(form, "smtpSecure") !== "false",
      smtpUsername: value(form, "smtpUsername"),
      type,
    }), "Conta atualizada");
  }

  async function deleteAccount(accountId: string) {
    if (!confirm("Excluir esta conta de email?")) return;
    await request(`/email/accounts/${accountId}`, "DELETE", {}, "Conta removida");
  }

  async function accountAction(accountId: string, action: "test" | "sync") {
    await request(`/email/accounts/${accountId}/${action}`, "POST", action === "sync" ? { limit: 50 } : {}, action === "sync" ? "Sincronizacao concluida" : "Conexao testada");
  }

  async function syncInbox() {
    const inboxAccounts = accounts.filter((account) => account.imapHost && account.type !== "marketing");
    if (inboxAccounts.length === 0) {
      setError("Nenhuma conta com IMAP configurado para sincronizar.");
      return;
    }
    setBusy("sync-inbox");
    setError("");
    setSuccess("");
    try {
      let created = 0;
      for (const account of inboxAccounts) {
        const response = await fetchJson(`/email/accounts/${account.id}/sync`, { body: { limit: 50 }, csrf: true, method: "POST", workspaceId: props.workspaceId });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(getApiErrorMessage(payload));
        created += Number((payload as { created?: unknown }).created ?? 0);
      }
      setSuccess(created > 0 ? `${created} email(s) novo(s) sincronizado(s)` : "Caixa de entrada sincronizada; nenhum email novo.");
      await loadAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy("");
    }
  }

  async function sendEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request("/email/messages/send", "POST", removeEmpty({ accountId: value(form, "accountId"), htmlBody: value(form, "htmlBody"), subject: value(form, "subject"), textBody: value(form, "textBody"), to: splitEmails(value(form, "to")) }), "Email enviado");
    formElement.reset();
  }

  async function loadThread(threadId: string) {
    setBusy(threadId);
    const response = await fetchJson(`/email/threads/${threadId}`, { workspaceId: props.workspaceId });
    const payload = await response.json();
    setBusy("");
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setSelectedThread(payload);
    setThreads((current) => current.map((thread) => thread.id === threadId ? { ...thread, unreadCount: 0 } : thread));
  }

  async function markMessageRead(messageId: string, read: boolean) {
    const response = await fetchJson(`/email/messages/${messageId}/read`, { body: { read }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setSelectedThread((current) => current ? { ...current, messages: current.messages.map((message) => message.id === messageId ? { ...message, readAt: read ? new Date().toISOString() : null } : message) } : current);
    await loadAll();
  }

  async function request(path: string, method: string, body: Record<string, unknown>, message: string) {
    setBusy(path);
    setError("");
    setSuccess("");
    try {
      const response = await fetchJson(path, { body, csrf: true, method, workspaceId: props.workspaceId });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(getApiErrorMessage(payload));
        return;
      }
      setSuccess(message);
      await loadAll();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy("");
    }
  }

  const personalAccounts = accounts.filter((account) => account.type === "personal");
  const sharedAccounts = accounts.filter((account) => account.type === "shared");
  const marketingAccounts = accounts.filter((account) => account.type === "marketing");

  if (loading) return <div className="flex items-center justify-center py-20"><p className="text-sm text-text-muted">{t("common.loading")}</p></div>;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Comunicacao" title={t("nav.email_accounts")} description="Conecte contas SMTP/IMAP, sincronize a caixa de entrada e envie emails 1:1 pelo CRM." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Contas" value={accounts.length} />
        <Metric label="Caixa do time" value={sharedAccounts.length} />
        <Metric label="Minhas contas" value={personalAccounts.length} />
        <Metric label="Marketing" value={marketingAccounts.length} />
      </div>
      <Tabs<EmailAccountsTab> value={tab} items={tabs} onChange={setTab} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}
      {tab === "accounts" ? <AccountsTab accounts={accounts} busy={busy} postalConfig={postalConfig} onAction={accountAction} onCreate={createAccount} onDelete={deleteAccount} onUpdate={updateAccount} /> : null}
      {tab === "inbox" ? <InboxTab accounts={accounts} busy={busy} folder={inboxFolder} accountId={inboxAccountId} selectedThread={selectedThread} threads={threads} onAccountChange={setInboxAccountId} onFolderChange={setInboxFolder} onCloseThread={() => setSelectedThread(null)} onLoadThread={loadThread} onMarkRead={markMessageRead} onSend={sendEmail} onSyncInbox={syncInbox} /> : null}
      {tab === "compose" ? <ComposeTab accounts={[...sharedAccounts, ...personalAccounts]} onSubmit={sendEmail} /> : null}
    </div>
  );
}

function Metric(props: { label: string; value: number }) {
  return <div className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm"><div className="text-2xl font-semibold text-text-primary">{props.value}</div><div className="mt-1 text-xs font-semibold uppercase tracking-wide text-text-muted">{props.label}</div></div>;
}

function value(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function numberValue(form: FormData, key: string) {
  const raw = value(form, key);
  return raw ? Number(raw) : undefined;
}

function splitCsv(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function splitEmails(value: string) {
  return splitCsv(value).map((email) => ({ email }));
}

function removeEmpty(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0)));
}

function arrayValue<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function emailThreadsPath(accountId: string, folder: string) {
  const params = new URLSearchParams();
  if (accountId && accountId !== "all") params.set("accountId", accountId);
  params.set("folder", folder || "all");
  return `/email/threads?${params.toString()}`;
}

function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload) {
    const message = String((payload as { message?: unknown }).message);
    if (message === "email_account_already_exists") return "Esta conta de email ja foi adicionada.";
    return message;
  }
  if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}
