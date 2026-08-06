import { fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

type EmailTab = "accounts" | "inbox" | "compose" | "templates" | "campaigns";
type AccountType = "personal" | "shared" | "marketing";

interface EmailAccount {
  displayName?: string | null;
  email: string;
  id: string;
  imapHost?: string | null;
  lastError?: string | null;
  lastSyncAt?: string | null;
  smtpHost?: string | null;
  status: string;
  type: AccountType;
}
interface EmailThread {
  emailAccountId?: string | null;
  folder?: string | null;
  id: string;
  lastMessageAt?: string | null;
  participants?: Array<{ email: string; name?: string }>;
  subject?: string | null;
  unreadCount?: number;
}
interface EmailMessage {
  createdAt?: string;
  direction: string;
  error?: string | null;
  fromEmail: string;
  folder?: string | null;
  htmlBody?: string | null;
  id: string;
  readAt?: string | null;
  receivedAt?: string | null;
  sentAt?: string | null;
  status: string;
  subject?: string | null;
  textBody?: string | null;
  toRecipients?: Array<{ email: string; name?: string }>;
}
interface EmailTemplate {
  htmlBody?: string | null;
  id: string;
  name: string;
  status: string;
  subject: string;
  textBody?: string | null;
}
interface EmailCampaign {
  id: string;
  name: string;
  status: string;
  subject: string;
  createdAt?: string;
  resendUnopenedAfterHours?: number | null;
}

interface EmailProviderPreset {
  description: string;
  imapHost: string;
  imapPort: string;
  imapSecure: string;
  label: string;
  serverHostLabel?: string;
  smtpHost: string;
  smtpOnly?: boolean;
  smtpPort: string;
  smtpSecure: string;
  usesServerHost?: boolean;
}
interface CampaignRecipient {
  clickedAt?: string | null;
  email: string;
  error?: string | null;
  id: string;
  name?: string | null;
  openedAt?: string | null;
  sentAt?: string | null;
  status: string;
}

const tabs: Array<{ id: EmailTab; label: string }> = [
  { id: "accounts", label: "Contas" },
  { id: "inbox", label: "Inbox" },
  { id: "compose", label: "Enviar" },
  { id: "templates", label: "Templates" },
  { id: "campaigns", label: "Campanhas" },
];
const inputClass =
  "w-full rounded-2xl border border-surface-border bg-slate-50 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:bg-white";
const primaryButtonClass =
  "rounded-2xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50";
const secondaryButtonClass =
  "rounded-2xl border border-surface-border px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

const providerPresets: Record<string, EmailProviderPreset> = {
  brevo: {
    description: "Envio SMTP only. Use a chave SMTP do Brevo como senha.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Brevo SMTP only",
    smtpHost: "smtp-relay.brevo.com",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  cpanel: {
    description: "Use o servidor informado pelo painel de hospedagem. Normalmente o usuario e o email completo.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "cPanel / Hostinger / generic IMAP",
    serverHostLabel: "Servidor de email",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
    usesServerHost: true,
  },
  custom: {
    description: "Preencha os dados manuais do seu provedor.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "Manual / outro provedor",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
  },
  google: {
    description: "Pode exigir senha de app se a conta usa 2FA.",
    imapHost: "imap.gmail.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Google Workspace / Gmail",
    smtpHost: "smtp.gmail.com",
    smtpPort: "587",
    smtpSecure: "false",
  },
  microsoft: {
    description: "Pode exigir permissao de SMTP autenticado na conta Microsoft 365.",
    imapHost: "outlook.office365.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Microsoft 365 / Outlook",
    smtpHost: "smtp.office365.com",
    smtpPort: "587",
    smtpSecure: "false",
  },
  mailcow: {
    description: "Servidor proprio/open-source. Informe o host publico do Mailcow, como mail.seudominio.com.",
    imapHost: "",
    imapPort: "993",
    imapSecure: "true",
    label: "Mailcow / servidor proprio",
    serverHostLabel: "Host do Mailcow",
    smtpHost: "",
    smtpPort: "587",
    smtpSecure: "false",
    usesServerHost: true,
  },
  mailgun: {
    description: "Envio SMTP only. Mailgun nao sincroniza inbox IMAP tradicional.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Mailgun SMTP only",
    smtpHost: "smtp.mailgun.org",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  titan: {
    description: "Email Titan usado por HostGator. Normalmente usuario SMTP/IMAP e o email completo.",
    imapHost: "imap.titan.email",
    imapPort: "993",
    imapSecure: "true",
    label: "Titan / HostGator",
    smtpHost: "smtp.titan.email",
    smtpPort: "465",
    smtpSecure: "true",
  },
  ses: {
    description: "Envio SMTP only. Use as credenciais SMTP geradas no Amazon SES.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "Amazon SES SMTP only",
    smtpHost: "email-smtp.us-east-1.amazonaws.com",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  sendgrid: {
    description: "Envio SMTP only. Usuario geralmente e apikey e a senha e a API key.",
    imapHost: "",
    imapPort: "",
    imapSecure: "true",
    label: "SendGrid SMTP only",
    smtpHost: "smtp.sendgrid.net",
    smtpOnly: true,
    smtpPort: "587",
    smtpSecure: "false",
  },
  zoho: {
    description: "Pode exigir senha de app se a conta usa 2FA.",
    imapHost: "imap.zoho.com",
    imapPort: "993",
    imapSecure: "true",
    label: "Zoho Mail",
    smtpHost: "smtp.zoho.com",
    smtpPort: "465",
    smtpSecure: "true",
  },
};

export function EmailPage(props: { workspaceId: string }) {
  const [tab, setTab] = useState<EmailTab>("accounts");
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [threads, setThreads] = useState<EmailThread[]>([]);
  const [selectedThread, setSelectedThread] = useState<{
    messages: EmailMessage[];
    thread: EmailThread;
  } | null>(null);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState<{
    campaign: EmailCampaign;
    recipients: CampaignRecipient[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [inboxAccountId, setInboxAccountId] = useState("all");
  const [inboxFolder, setInboxFolder] = useState("inbox");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    void loadAll();
  }, [props.workspaceId, inboxAccountId, inboxFolder]);

  async function loadAll() {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const [accountsResponse, threadsResponse, templatesResponse, campaignsResponse] =
        await Promise.all([
          fetchJson("/email/accounts", { workspaceId: props.workspaceId }),
          fetchJson(emailThreadsPath(inboxAccountId, inboxFolder), { workspaceId: props.workspaceId }),
          fetchJson("/email/templates", { workspaceId: props.workspaceId }),
          fetchJson("/email/campaigns", { workspaceId: props.workspaceId }),
        ]);
      await applyJson(accountsResponse, (payload) =>
        setAccounts(arrayValue<EmailAccount>(payload.accounts)),
      );
      if (threadsResponse.ok) {
        const threadItems = arrayValue<EmailThread>((await threadsResponse.json()).threads);
        setThreads(threadItems);
        setSelectedThread((current) => current && threadItems.some((thread) => thread.id === current.thread.id) ? current : null);
      }
      if (templatesResponse.ok)
        setTemplates(arrayValue<EmailTemplate>((await templatesResponse.json()).templates));
      if (campaignsResponse.ok)
        setCampaigns(arrayValue<EmailCampaign>((await campaignsResponse.json()).campaigns));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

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
    const payload = removeEmpty({
      displayName: value(form, "displayName"),
      email: value(form, "email"),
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

  async function accountAction(accountId: string, action: "test" | "sync") {
    await request(
      `/email/accounts/${accountId}/${action}`,
      "POST",
      action === "sync" ? { limit: 50 } : {},
      action === "sync" ? "Sincronizacao concluida" : "Conexao testada",
    );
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
        const response = await fetchJson(`/email/accounts/${account.id}/sync`, {
          body: { limit: 50 },
          csrf: true,
          method: "POST",
          workspaceId: props.workspaceId,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(getApiErrorMessage(payload));
        created += Number((payload as { created?: unknown }).created ?? 0);
      }
      setSuccess(created > 0 ? `${created} email(s) novo(s) sincronizado(s)` : "Inbox sincronizada; nenhum email novo.");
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
    const payload = removeEmpty({
      accountId: value(form, "accountId"),
      htmlBody: value(form, "htmlBody"),
      subject: value(form, "subject"),
      textBody: value(form, "textBody"),
      to: splitEmails(value(form, "to")),
    });
    await request("/email/messages/send", "POST", payload, "Email enviado");
    formElement.reset();
  }

  async function createTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await request(
      "/email/templates",
      "POST",
      removeEmpty({
        htmlBody: value(form, "htmlBody"),
        name: value(form, "name"),
        status: value(form, "status"),
        subject: value(form, "subject"),
        textBody: value(form, "textBody"),
        variables: value(form, "variables")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
      }),
      "Template criado",
    );
    formElement.reset();
  }

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = removeEmpty({
      emailAccountId: value(form, "emailAccountId"),
      name: value(form, "name"),
      resendUnopenedAfterHours: numberValue(form, "resendUnopenedAfterHours"),
      segmentConfig: removeEmpty({
        contactIds: splitCsv(value(form, "contactIds")),
        contactTags: splitCsv(value(form, "contactTags")),
        leadIds: splitCsv(value(form, "leadIds")),
        leadTags: splitCsv(value(form, "leadTags")),
        ownerMembershipId: value(form, "ownerMembershipId"),
        pipelineId: value(form, "pipelineId"),
        stageId: value(form, "stageId"),
      }),
      status: "draft",
      subject: value(form, "subject"),
      templateId: value(form, "templateId"),
    });
    await request("/email/campaigns", "POST", payload, "Campanha criada");
    formElement.reset();
  }

  async function loadThread(threadId: string) {
    setBusy(threadId);
    const response = await fetchJson(`/email/threads/${threadId}`, {
      workspaceId: props.workspaceId,
    });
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
    const response = await fetchJson(`/email/messages/${messageId}/read`, {
      body: { read },
      csrf: true,
      method: "PATCH",
      workspaceId: props.workspaceId,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setSelectedThread((current) => current ? { ...current, messages: current.messages.map((message) => message.id === messageId ? { ...message, readAt: read ? new Date().toISOString() : null } : message) } : current);
    await loadAll();
  }

  async function loadCampaign(campaignId: string) {
    setBusy(campaignId);
    const response = await fetchJson(`/email/campaigns/${campaignId}`, {
      workspaceId: props.workspaceId,
    });
    const payload = await response.json();
    setBusy("");
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setSelectedCampaign(payload);
  }

  async function campaignAction(campaignId: string, action: "send" | "resend-unopened") {
    await request(
      `/email/campaigns/${campaignId}/${action}`,
      "POST",
      {},
      action === "send" ? "Campanha enfileirada" : "Reenvio enfileirado",
    );
    await loadCampaign(campaignId);
  }

  async function runJobs() {
    await request("/email/jobs/run", "POST", { limit: 50 }, "Jobs processados");
  }

  async function request(
    path: string,
    method: string,
    body: Record<string, unknown>,
    message: string,
  ) {
    setBusy(path);
    setError("");
    setSuccess("");
    try {
      const response = await fetchJson(path, {
        body,
        csrf: true,
        method,
        workspaceId: props.workspaceId,
      });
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
  const sentRecipients =
    selectedCampaign?.recipients.filter((recipient) => recipient.sentAt).length ?? 0;
  const openedRecipients =
    selectedCampaign?.recipients.filter((recipient) => recipient.openedAt).length ?? 0;

  if (loading)
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      </div>
    );

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[28px] border border-surface-border bg-white shadow-sm">
        <div className="bg-gradient-to-br from-violet-950 via-slate-950 to-slate-900 p-4 text-white sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-violet-200">
            Email engine
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Inbox e campanhas</h2>
          <p className="mt-2 max-w-3xl text-sm text-violet-100">
            Conecte SMTP/IMAP, envie emails 1:1, crie campanhas e acompanhe abertura, clique e
            opt-out.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="Contas" value={accounts.length} />
            <Metric label="Threads" value={threads.length} />
            <Metric label="Templates" value={templates.length} />
            <Metric label="Campanhas" value={campaigns.length} />
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto border-t border-slate-800 bg-slate-950/95 p-3">
          {tabs.map((item) => (
            <button
              className={`whitespace-nowrap rounded-2xl px-4 py-2 text-sm font-medium ${tab === item.id ? "bg-white text-slate-950" : "text-slate-300 hover:bg-white/10"}`}
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner tone="success">{success}</Banner> : null}

      {tab === "accounts" ? (
        <AccountsTab
          accounts={accounts}
          busy={busy}
          onAction={accountAction}
          onCreate={createAccount}
        />
      ) : null}
      {tab === "inbox" ? (
        <InboxTab
          accounts={accounts}
          busy={busy}
          folder={inboxFolder}
          accountId={inboxAccountId}
          selectedThread={selectedThread}
          threads={threads}
          onAccountChange={setInboxAccountId}
          onFolderChange={setInboxFolder}
          onCloseThread={() => setSelectedThread(null)}
          onLoadThread={loadThread}
          onMarkRead={markMessageRead}
          onSend={sendEmail}
          onSyncInbox={syncInbox}
        />
      ) : null}
      {tab === "compose" ? (
        <ComposeTab
          accounts={[...sharedAccounts, ...personalAccounts]}
          onSubmit={sendEmail}
        />
      ) : null}
      {tab === "templates" ? (
        <TemplatesTab templates={templates} onCreate={createTemplate} />
      ) : null}
      {tab === "campaigns" ? (
        <CampaignsTab
          busy={busy}
          campaigns={campaigns}
          marketingAccounts={marketingAccounts}
          openedRecipients={openedRecipients}
          selectedCampaign={selectedCampaign}
          sentRecipients={sentRecipients}
          templates={templates}
          onAction={campaignAction}
          onCreate={createCampaign}
          onLoad={loadCampaign}
          onRunJobs={runJobs}
        />
      ) : null}
    </div>
  );
}

function AccountsTab(props: {
  accounts: EmailAccount[];
  busy: string;
  onAction: (id: string, action: "test" | "sync") => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [provider, setProvider] = useState("titan");
  const preset = providerPresets[provider] ?? providerPresets.custom!;
  const sharedAccounts = props.accounts.filter((account) => account.type === "shared");
  const personalAccounts = props.accounts.filter((account) => account.type === "personal");
  const marketingAccounts = props.accounts.filter((account) => account.type === "marketing");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
      <Card
        title="Adicionar email"
        description="Escolha o tipo e o provedor. O CRM preenche host, porta e seguranca para os provedores comuns."
      >
        <form className="space-y-3" onSubmit={props.onCreate}>
          <Select
            name="type"
            label="Visibilidade"
            options={[
              { label: "Team inbox (todo o time)", value: "shared" },
              { label: "Personal inbox (so eu)", value: "personal" },
              { label: "Marketing", value: "marketing" },
            ]}
          />
          <Select
            name="providerPreset"
            label="Provedor"
            options={Object.entries(providerPresets).map(([value, item]) => ({ label: item.label, value }))}
            value={provider}
            onChange={(event) => setProvider(event.currentTarget.value)}
          />
          <Input name="displayName" label="Nome exibido" />
          <Input name="email" label="Email" placeholder="contact@company.com" type="email" />
          <Input name="replyTo" label="Reply-to" type="email" optional />
          <div className="rounded-2xl border border-surface-border bg-slate-50 p-4 text-sm text-slate-600">
            {preset.description}
          </div>
          {preset.usesServerHost ? (
            <Input
              name="serverHost"
              label={preset.serverHostLabel ?? "Servidor"}
              placeholder="mail.seudominio.com"
            />
          ) : null}
          <div className="grid gap-3 md:grid-cols-2" key={`smtp-${provider}`}>
            <Input name="smtpUsername" label="SMTP usuario" placeholder="Mesmo email completo" />
            <Input name="smtpPassword" label="SMTP senha" type="password" />
            <Input name="smtpHost" label="SMTP host" defaultValue={preset.smtpHost} optional={preset.usesServerHost} />
            <Input name="smtpPort" label="SMTP porta" defaultValue={preset.smtpPort} />
            <Select
              name="smtpSecure"
              label="SMTP seguro"
              defaultValue={preset.smtpSecure}
              options={[
                { label: "Sim", value: "true" },
                { label: "Nao", value: "false" },
              ]}
            />
          </div>
          {preset.smtpOnly ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              Este provedor e SMTP only: o CRM podera enviar emails, mas nao sincronizara inbox por IMAP.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2" key={`imap-${provider}`}>
              <Input name="imapUsername" label="IMAP usuario" placeholder="Mesmo email completo" optional />
              <Input name="imapPassword" label="IMAP senha" type="password" optional />
              <Input name="imapHost" label="IMAP host" defaultValue={preset.imapHost} optional />
              <Input name="imapPort" label="IMAP porta" defaultValue={preset.imapPort} optional />
              <Select
                name="imapSecure"
                label="IMAP seguro"
                defaultValue={preset.imapSecure}
                options={[
                  { label: "Sim", value: "true" },
                  { label: "Nao", value: "false" },
                ]}
              />
            </div>
          )}
          <button className={`${primaryButtonClass} w-full`} type="submit">
            Salvar conta
          </button>
        </form>
      </Card>
      <Card
        title="Contas conectadas"
        description="Teste SMTP/IMAP e sincronize inbox quando houver IMAP."
      >
        <div className="space-y-3">
          <AccountGroup accounts={sharedAccounts} busy={props.busy} title="Team inbox" onAction={props.onAction} />
          <AccountGroup accounts={personalAccounts} busy={props.busy} title="Minhas contas" onAction={props.onAction} />
          <AccountGroup accounts={marketingAccounts} busy={props.busy} title="Marketing" onAction={props.onAction} />
          {props.accounts.length === 0 ? <Empty text="Nenhuma conta criada." /> : null}
        </div>
      </Card>
    </div>
  );
}

function AccountGroup(props: {
  accounts: EmailAccount[];
  busy: string;
  title: string;
  onAction: (id: string, action: "test" | "sync") => void;
}) {
  if (props.accounts.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{props.title}</h3>
      {props.accounts.map((account) => (
            <div className="rounded-2xl border border-surface-border p-4" key={account.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{account.displayName || account.email}</div>
                  <div className="text-sm text-slate-500">
                    {account.email} · {account.type} · {account.status}
                  </div>
                  {account.lastError ? (
                    <div className="mt-1 text-xs text-red-600">{account.lastError}</div>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <button
                    className={secondaryButtonClass}
                    disabled={props.busy.includes(account.id)}
                    type="button"
                    onClick={() => props.onAction(account.id, "test")}
                  >
                    Testar
                  </button>
                  <button
                    className={secondaryButtonClass}
                    disabled={props.busy.includes(account.id)}
                    type="button"
                    onClick={() => props.onAction(account.id, "sync")}
                  >
                    Sync
                  </button>
                </div>
              </div>
            </div>
          ))}
    </div>
  );
}

function InboxTab(props: {
  accountId: string;
  accounts: EmailAccount[];
  busy: string;
  folder: string;
  onAccountChange: (value: string) => void;
  onCloseThread: () => void;
  onFolderChange: (value: string) => void;
  onSend: (event: FormEvent<HTMLFormElement>) => void;
  onMarkRead: (messageId: string, read: boolean) => void;
  selectedThread: { messages: EmailMessage[]; thread: EmailThread } | null;
  threads: EmailThread[];
  onLoadThread: (id: string) => void;
  onSyncInbox: () => void;
}) {
  const canSync = props.accounts.some((account) => account.imapHost && account.type !== "marketing");
  const selectedId = props.selectedThread?.thread.id;
  const sendAccounts = props.accounts.filter((account) => account.type !== "marketing");
  const [composer, setComposer] = useState<{ body: string; subject: string; to: string; type: "reply" | "forward" } | null>(null);
  const selectedThreadId = props.selectedThread?.thread.id;

  useEffect(() => {
    setComposer(null);
  }, [selectedThreadId]);

  function replyTo(message: EmailMessage) {
    setComposer({
      body: quotedBody(message),
      subject: replySubject(message.subject || props.selectedThread?.thread.subject),
      to: message.fromEmail,
      type: "reply",
    });
  }

  function forward(message: EmailMessage) {
    setComposer({
      body: forwardedBody(message),
      subject: forwardSubject(message.subject || props.selectedThread?.thread.subject),
      to: "",
      type: "forward",
    });
  }

  return (
    <section className="h-[calc(100vh-150px)] min-h-[560px] overflow-hidden rounded-[24px] border border-surface-border bg-white shadow-sm sm:rounded-[28px] lg:h-[calc(100vh-190px)] lg:min-h-[680px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border bg-slate-50 px-5 py-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-950">Inbox</h3>
          <p className="text-sm text-slate-500">Emails enviados pelo CRM e recebidos via IMAP.</p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-none sm:flex sm:flex-wrap sm:items-center">
          <select className="rounded-2xl border border-surface-border bg-white px-3 py-2 text-sm" value={props.accountId} onChange={(event) => props.onAccountChange(event.currentTarget.value)}>
            <option value="all">Todas as contas</option>
            {props.accounts.filter((account) => account.type !== "marketing").map((account) => (
              <option key={account.id} value={account.id}>{account.displayName || account.email}</option>
            ))}
          </select>
          <select className="rounded-2xl border border-surface-border bg-white px-3 py-2 text-sm" value={props.folder} onChange={(event) => props.onFolderChange(event.currentTarget.value)}>
            <option value="inbox">Recebidos</option>
            <option value="sent">Enviados</option>
            <option value="spam">Spam/Junk</option>
            <option value="all">Todos</option>
          </select>
          <button
            className={secondaryButtonClass}
            disabled={!canSync || props.busy === "sync-inbox"}
            type="button"
            onClick={props.onSyncInbox}
          >
            {props.busy === "sync-inbox" ? "Sincronizando..." : "Sincronizar"}
          </button>
        </div>
      </div>
      <div className="grid h-[calc(100%-129px)] min-h-0 sm:h-[calc(100%-73px)] lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className={`min-h-0 border-b border-surface-border lg:block lg:border-b-0 lg:border-r ${props.selectedThread ? "hidden" : "block"}`}>
          <div className="border-b border-surface-border px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
            Conversas ({props.threads.length})
          </div>
          <div className="h-[calc(100%-45px)] overflow-y-auto">
            {props.threads.map((thread) => (
              <button
                className={`block w-full border-b border-surface-border px-4 py-4 text-left transition hover:bg-slate-50 ${selectedId === thread.id ? "bg-violet-50" : "bg-white"}`}
                key={thread.id}
                type="button"
                onClick={() => props.onLoadThread(thread.id)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className={`truncate text-slate-950 ${thread.unreadCount ? "font-bold" : "font-semibold"}`}>{thread.subject || "(sem assunto)"}</div>
                    <div className="mt-1 truncate text-sm text-slate-500">
                      {thread.participants?.map((item) => item.name || item.email).join(", ") || "Sem participantes"}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{folderLabel(thread.folder)}</span>
                      {thread.unreadCount ? <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">{thread.unreadCount} novo(s)</span> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-xs text-slate-400">{formatShortDate(thread.lastMessageAt)}</div>
                </div>
              </button>
            ))}
            {props.threads.length === 0 ? (
              <div className="p-4">
                <Empty text="Nenhuma conversa ainda. Clique em Sincronizar inbox depois de receber um email." />
              </div>
            ) : null}
          </div>
        </aside>
        <main className={`min-h-0 min-w-0 overflow-hidden lg:block ${props.selectedThread ? "block" : "hidden"}`}>
          {props.selectedThread ? (
            <div className="flex h-full min-h-0 flex-col">
              <div className="shrink-0 border-b border-surface-border px-6 py-5">
                <button className="mb-3 rounded-xl border border-surface-border px-3 py-2 text-sm font-medium text-slate-700 lg:hidden" type="button" onClick={props.onCloseThread}>
                  Voltar para conversas
                </button>
                <h3 className="truncate text-2xl font-semibold tracking-tight text-slate-950">
                  {props.selectedThread.thread.subject || "(sem assunto)"}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {props.selectedThread.messages.length} mensagem(ns) nesta conversa
                </p>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50 p-5">
                {props.selectedThread.messages.map((message) => (
                  <EmailMessageCard key={message.id} message={message} fallbackSubject={props.selectedThread?.thread.subject} onForward={forward} onMarkRead={props.onMarkRead} onReply={replyTo} />
                ))}
              </div>
              {composer ? (
                <InlineComposer accounts={sendAccounts} composer={composer} onCancel={() => setComposer(null)} onSubmit={props.onSend} />
              ) : null}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center p-8">
              <Empty text="Selecione uma conversa para ler o conteudo." />
            </div>
          )}
        </main>
      </div>
    </section>
  );
}

function EmailMessageCard(props: { fallbackSubject?: string | null; message: EmailMessage; onForward: (message: EmailMessage) => void; onMarkRead: (messageId: string, read: boolean) => void; onReply: (message: EmailMessage) => void }) {
  const message = props.message;
  const date = message.sentAt ?? message.receivedAt ?? message.createdAt;
  const unread = message.direction === "inbound" && !message.readAt;
  return (
    <article className={`max-w-full overflow-hidden rounded-3xl border p-5 shadow-sm ${message.direction === "outbound" ? "border-blue-100 bg-blue-50/70" : unread ? "border-blue-200 bg-white" : "border-surface-border bg-white"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-950">{message.subject || props.fallbackSubject || "(sem assunto)"}</div>
          <div className="mt-1 text-xs text-slate-500">
            <span className="font-medium">De:</span> {message.fromEmail}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            <span className="font-medium">Para:</span> {message.toRecipients?.map((item) => item.email).join(", ") || "-"}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${message.direction === "outbound" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>
            {message.direction === "outbound" ? "Enviado" : "Recebido"} · {message.status}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{folderLabel(message.folder)}</span>
          {unread ? <span className="rounded-full bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white">Nao lido</span> : null}
          <span className="text-xs text-slate-400">{formatDate(date)}</span>
        </div>
      </div>
      {message.error ? <div className="mt-3 rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">{message.error}</div> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50" type="button" onClick={() => props.onReply(message)}>
          Responder
        </button>
        <button className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50" type="button" onClick={() => props.onForward(message)}>
          Encaminhar
        </button>
        {message.direction === "inbound" ? (
          <button className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50" type="button" onClick={() => props.onMarkRead(message.id, unread)}>
            {unread ? "Marcar lido" : "Marcar nao lido"}
          </button>
        ) : null}
      </div>
      <EmailBody html={message.htmlBody} text={message.textBody} />
    </article>
  );
}

function EmailBody(props: { html?: string | null; text?: string | null }) {
  if (props.html) {
    return (
      <div className="mt-4 max-h-[520px] max-w-full overflow-auto rounded-2xl border border-surface-border bg-white">
        <iframe className="h-[500px] w-full min-w-0" sandbox="" srcDoc={emailFrameHtml(props.html)} title="Email HTML" />
      </div>
    );
  }
  return (
    <div className="mt-4 max-h-[520px] max-w-full overflow-auto break-words rounded-2xl bg-white/80 p-4 text-sm leading-6 text-slate-800 [overflow-wrap:anywhere]">
      {props.text || "Sem corpo"}
    </div>
  );
}

function InlineComposer(props: { accounts: EmailAccount[]; composer: { body: string; subject: string; to: string; type: "reply" | "forward" }; onCancel: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form className="shrink-0 border-t border-surface-border bg-white p-4 shadow-[0_-12px_30px_rgba(15,23,42,0.08)]" onSubmit={props.onSubmit}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-sm font-semibold text-slate-950">{props.composer.type === "reply" ? "Responder" : "Encaminhar"}</div>
        <button className="text-sm text-slate-500 hover:text-slate-900" type="button" onClick={props.onCancel}>Fechar</button>
      </div>
      <div className="grid gap-3 lg:grid-cols-[220px_1fr]">
        <Select name="accountId" label="Conta" options={props.accounts.map((account) => ({ label: account.displayName || account.email, value: account.id }))} />
        <Input defaultValue={props.composer.to} name="to" label="Para" optional={props.composer.type === "forward"} />
      </div>
      <div className="mt-3">
        <Input defaultValue={props.composer.subject} name="subject" label="Assunto" />
      </div>
      <div className="mt-3">
        <Textarea defaultValue={props.composer.body} name="textBody" label="Mensagem" />
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button className={secondaryButtonClass} type="button" onClick={props.onCancel}>Cancelar</button>
        <button className={primaryButtonClass} disabled={props.accounts.length === 0} type="submit">Enviar</button>
      </div>
    </form>
  );
}

function ComposeTab(props: {
  accounts: EmailAccount[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Card title="Enviar email" description="Envio 1:1 usando uma conta SMTP conectada.">
      <form className="space-y-3" onSubmit={props.onSubmit}>
        <Select
          name="accountId"
          label="Conta"
          options={props.accounts.map((account) => ({
            label: `${account.displayName || account.email} (${account.type})`,
            value: account.id,
          }))}
        />
        <Input name="to" label="Destinatarios" placeholder="email@exemplo.com, outro@exemplo.com" />
        <Input name="subject" label="Assunto" />
        <Textarea name="textBody" label="Texto" />
        <Textarea name="htmlBody" label="HTML opcional" optional />
        <button className={primaryButtonClass} disabled={props.accounts.length === 0} type="submit">
          Enviar
        </button>
      </form>
    </Card>
  );
}

function TemplatesTab(props: {
  templates: EmailTemplate[];
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
      <Card
        title="Novo template"
        description="Use variaveis como {{contact.firstName}}, {{contact.email}} e {{unsubscribeUrl}}."
      >
        <form className="space-y-3" onSubmit={props.onCreate}>
          <Input name="name" label="Nome" />
          <Input name="subject" label="Assunto" />
          <Textarea name="textBody" label="Texto" />
          <Textarea name="htmlBody" label="HTML" optional />
          <Input
            name="variables"
            label="Variaveis"
            placeholder="contact.firstName, unsubscribeUrl"
            optional
          />
          <Select
            name="status"
            label="Status"
            options={[
              { label: "Draft", value: "draft" },
              { label: "Active", value: "active" },
            ]}
          />
          <button className={`${primaryButtonClass} w-full`} type="submit">
            Criar template
          </button>
        </form>
      </Card>
      <Card title="Templates" description="Conteudo reutilizavel para campanhas.">
        <div className="space-y-2">
          {props.templates.map((template) => (
            <div className="rounded-2xl border border-surface-border p-4" key={template.id}>
              <div className="font-semibold">{template.name}</div>
              <div className="text-sm text-slate-600">{template.subject}</div>
              <div className="mt-1 text-xs text-slate-500">{template.status}</div>
            </div>
          ))}
          {props.templates.length === 0 ? <Empty text="Nenhum template criado." /> : null}
        </div>
      </Card>
    </div>
  );
}

function CampaignsTab(props: {
  busy: string;
  campaigns: EmailCampaign[];
  marketingAccounts: EmailAccount[];
  openedRecipients: number;
  selectedCampaign: { campaign: EmailCampaign; recipients: CampaignRecipient[] } | null;
  sentRecipients: number;
  templates: EmailTemplate[];
  onAction: (id: string, action: "send" | "resend-unopened") => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onLoad: (id: string) => void;
  onRunJobs: () => void;
}) {
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button className={secondaryButtonClass} type="button" onClick={props.onRunJobs}>
          Processar jobs pendentes
        </button>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_2fr]">
        <Card title="Nova campanha" description="Segmentos aceitam listas separadas por virgula.">
          <form className="space-y-3" onSubmit={props.onCreate}>
            <Input name="name" label="Nome" />
            <Select
              name="emailAccountId"
              label="Conta marketing"
              options={props.marketingAccounts.map((account) => ({
                label: account.displayName || account.email,
                value: account.id,
              }))}
            />
            <Select
              name="templateId"
              label="Template"
              options={props.templates.map((template) => ({
                label: template.name,
                value: template.id,
              }))}
            />
            <Input name="subject" label="Assunto" />
            <Input name="contactTags" label="Tags de contatos" optional />
            <Input name="leadTags" label="Tags de leads" optional />
            <Input name="contactIds" label="IDs de contatos" optional />
            <Input name="leadIds" label="IDs de leads" optional />
            <Input name="pipelineId" label="Pipeline ID" optional />
            <Input name="stageId" label="Stage ID" optional />
            <Input name="ownerMembershipId" label="Owner membership ID" optional />
            <Input name="resendUnopenedAfterHours" label="Reenviar apos horas" optional />
            <button
              className={`${primaryButtonClass} w-full`}
              disabled={props.marketingAccounts.length === 0 || props.templates.length === 0}
              type="submit"
            >
              Criar campanha
            </button>
          </form>
        </Card>
        <Card title="Campanhas" description="Envie, acompanhe recipients e reprocesse jobs.">
          <div className="space-y-2">
            {props.campaigns.map((campaign) => (
              <div className="rounded-2xl border border-surface-border p-4" key={campaign.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">{campaign.name}</div>
                    <div className="text-sm text-slate-600">{campaign.subject}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {campaign.status} · {formatDate(campaign.createdAt)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={secondaryButtonClass}
                      type="button"
                      onClick={() => props.onLoad(campaign.id)}
                    >
                      Detalhes
                    </button>
                    <button
                      className={primaryButtonClass}
                      disabled={props.busy.includes(campaign.id)}
                      type="button"
                      onClick={() => props.onAction(campaign.id, "send")}
                    >
                      Enviar
                    </button>
                    <button
                      className={secondaryButtonClass}
                      type="button"
                      onClick={() => props.onAction(campaign.id, "resend-unopened")}
                    >
                      Reenviar nao abertos
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {props.campaigns.length === 0 ? <Empty text="Nenhuma campanha criada." /> : null}
          </div>
        </Card>
      </div>
      {props.selectedCampaign ? (
        <Card
          title={`Recipients: ${props.selectedCampaign.campaign.name}`}
          description={`${props.sentRecipients} enviados · ${props.openedRecipients} abertos`}
        >
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-3 pr-4">Email</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Enviado</th>
                  <th className="px-4 py-3">Aberto</th>
                  <th className="px-4 py-3">Clique</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {props.selectedCampaign.recipients.map((recipient) => (
                  <tr key={recipient.id}>
                    <td className="py-3 pr-4">
                      <div className="font-medium">{recipient.name || recipient.email}</div>
                      <div className="text-xs text-slate-500">{recipient.email}</div>
                      {recipient.error ? (
                        <div className="text-xs text-red-600">{recipient.error}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{recipient.status}</td>
                    <td className="px-4 py-3">{formatDate(recipient.sentAt)}</td>
                    <td className="px-4 py-3">{formatDate(recipient.openedAt)}</td>
                    <td className="px-4 py-3">{formatDate(recipient.clickedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Card(props: { children: React.ReactNode; description?: string; title: string }) {
  return (
    <section className="rounded-[24px] border border-surface-border bg-white p-6 shadow-sm">
      <div className="mb-5">
        <h3 className="text-lg font-semibold tracking-tight">{props.title}</h3>
        {props.description ? (
          <p className="mt-1 text-sm text-slate-500">{props.description}</p>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}
function Field(props: { children: React.ReactNode; label: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
        {props.label}
      </span>
      {props.children}
    </label>
  );
}
function Input(props: {
  defaultValue?: string;
  label: string;
  name: string;
  optional?: boolean;
  placeholder?: string;
  type?: string;
}) {
  return (
    <Field label={props.label}>
      <input
        className={inputClass}
        defaultValue={props.defaultValue}
        name={props.name}
        placeholder={props.placeholder}
        required={!props.optional}
        type={props.type ?? "text"}
      />
    </Field>
  );
}
function Textarea(props: { defaultValue?: string; label: string; name: string; optional?: boolean }) {
  return (
    <Field label={props.label}>
      <textarea className={`${inputClass} min-h-32`} defaultValue={props.defaultValue} name={props.name} required={!props.optional} />
    </Field>
  );
}
function Select(props: {
  defaultValue?: string;
  label: string;
  name: string;
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  options: Array<{ label: string; value: string }>;
  value?: string;
}) {
  return (
    <Field label={props.label}>
      <select className={inputClass} defaultValue={props.defaultValue} name={props.name} required value={props.value} onChange={props.onChange}>
        <option value="">Selecionar</option>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
function Metric(props: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/10 p-4">
      <div className="text-2xl font-semibold">{props.value}</div>
      <div className="mt-1 text-xs uppercase tracking-wide text-violet-200">{props.label}</div>
    </div>
  );
}
function Banner(props: { children: React.ReactNode; tone: "danger" | "success" }) {
  return (
    <div
      className={`rounded-2xl border px-4 py-3 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
    >
      {props.children}
    </div>
  );
}
function Empty(props: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-surface-border p-6 text-center text-sm text-slate-500">
      {props.text}
    </div>
  );
}
function value(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}
function numberValue(form: FormData, key: string) {
  const raw = value(form, key);
  return raw ? Number(raw) : undefined;
}
function splitCsv(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
function splitEmails(value: string) {
  return splitCsv(value).map((email) => ({ email }));
}
function removeEmpty(input: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([, value]) =>
        value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0),
    ),
  );
}
function arrayValue<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
function formatDate(value?: string | null) {
  return value ? new Date(value).toLocaleString() : "-";
}
function formatShortDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return date.toLocaleDateString([], { day: "2-digit", month: "short" });
}
function folderLabel(value?: string | null) {
  if (value === "sent") return "Enviados";
  if (value === "spam") return "Spam";
  if (value === "inbox") return "Recebidos";
  return "Todos";
}
function emailThreadsPath(accountId: string, folder: string) {
  const params = new URLSearchParams();
  if (accountId && accountId !== "all") params.set("accountId", accountId);
  params.set("folder", folder || "all");
  return `/email/threads?${params.toString()}`;
}
function stripHtml(value?: string | null) {
  return value
    ? value
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";
}
function emailFrameHtml(html: string) {
  const cleanHtml = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<iframe[\s\S]*?<\/iframe>/gi, "");
  return `<!doctype html><html><head><base target="_blank"><style>html,body{margin:0;padding:12px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a;overflow-wrap:anywhere;word-break:break-word;}img,video,canvas,svg{max-width:100%!important;height:auto!important;}table{max-width:100%!important;width:auto!important;}pre{white-space:pre-wrap;overflow-wrap:anywhere;}a{color:#2563eb;}</style></head><body>${cleanHtml}</body></html>`;
}
function replySubject(subject?: string | null) {
  const clean = subject?.trim() || "(sem assunto)";
  return /^re:/i.test(clean) ? clean : `Re: ${clean}`;
}
function forwardSubject(subject?: string | null) {
  const clean = subject?.trim() || "(sem assunto)";
  return /^fwd?:/i.test(clean) ? clean : `Fwd: ${clean}`;
}
function quotedBody(message: EmailMessage) {
  const body = message.textBody || stripHtml(message.htmlBody) || "";
  return `\n\n--- Mensagem original ---\nDe: ${message.fromEmail}\nData: ${formatDate(message.sentAt ?? message.receivedAt ?? message.createdAt)}\n\n${body}`;
}
function forwardedBody(message: EmailMessage) {
  const body = message.textBody || stripHtml(message.htmlBody) || "";
  return `\n\n--- Email encaminhado ---\nDe: ${message.fromEmail}\nPara: ${message.toRecipients?.map((item) => item.email).join(", ") || "-"}\nData: ${formatDate(message.sentAt ?? message.receivedAt ?? message.createdAt)}\nAssunto: ${message.subject || "(sem assunto)"}\n\n${body}`;
}
function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "message" in payload)
    return String((payload as { message?: unknown }).message);
  if (payload && typeof payload === "object" && "error" in payload)
    return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}
