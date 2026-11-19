import { t } from "@scalyns/sdk";
import { useEffect, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { emailApi } from "./api";
import { formatDateTime, formatNumber, SectionCard, StatusDot } from "./shared";
import type { EmailAccount, MarketingSettings, SuppressionRow } from "./types";

export function EmailSettings(props: {
  accounts: EmailAccount[];
  canManage: boolean;
  onAccountsChanged: () => Promise<void>;
  onOpenEmailAccounts: () => void;
  onRunJobs: () => Promise<void>;
  workspaceId: string;
}) {
  const [settings, setSettings] = useState<MarketingSettings | null>(null);
  const [suppressions, setSuppressions] = useState<SuppressionRow[]>([]);
  const [suppressionTotal, setSuppressionTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [loadingSuppressions, setLoadingSuppressions] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showSenderForm, setShowSenderForm] = useState(false);
  const [senderDraft, setSenderDraft] = useState({ displayName: "", email: "", replyTo: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void emailApi.marketingSettings(props.workspaceId).then(setSettings).catch(() => undefined);
    void loadSuppressions("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId]);

  async function loadSuppressions(query: string) {
    setLoadingSuppressions(true);
    try {
      const result = await emailApi.suppressions(props.workspaceId, query);
      setSuppressions(result.rows ?? []);
      setSuppressionTotal(result.total ?? 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoadingSuppressions(false);
    }
  }

  async function createSender() {
    if (!senderDraft.email.trim()) {
      setError(text("Sender email is required.", "O e-mail do remetente é obrigatório."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await emailApi.createPostalAccount(props.workspaceId, {
        displayName: senderDraft.displayName.trim() || undefined,
        email: senderDraft.email.trim().toLowerCase(),
        replyTo: senderDraft.replyTo.trim() || undefined,
      });
      setSenderDraft({ displayName: "", email: "", replyTo: "" });
      setShowSenderForm(false);
      setSuccess(text("Sender identity created.", "Identidade de envio criada."));
      await props.onAccountsChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  const marketingAccounts = props.accounts.filter((account) => account.type === "marketing");
  const postalReady = Boolean(settings?.postal.enabled);

  function smtpHostLabel(account: EmailAccount) {
    if (settings?.postal.smtpHost && account.smtpHost && account.smtpHost === settings.postal.smtpHost) return "Postal SMTP";
    return "SMTP";
  }

  return (
    <div className="space-y-5">
      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}
      {success ? <div className="rounded-xl border border-emerald-200 bg-success-soft p-3 text-sm text-success">{success}</div> : null}

      <SectionCard
        actions={(
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-primary" type="button" onClick={props.onOpenEmailAccounts}>{text("Manage email accounts", "Gerenciar contas de e-mail")}</button>
            {props.canManage && postalReady ? <button className="rounded-lg bg-action px-3 py-1.5 text-xs font-semibold text-white" type="button" onClick={() => setShowSenderForm((value) => !value)}>{text("New sender", "Novo remetente")}</button> : null}
          </div>
        )}
        description={text("Marketing identities used as the From address of campaigns.", "Identidades de marketing usadas como remetente das campanhas.")}
        title={text("Senders", "Remetentes")}
      >
        {marketingAccounts.length === 0 ? (
          <p className="text-sm text-text-muted">{text("No marketing sender configured yet. Create one below or register a custom SMTP account in Email Accounts.", "Nenhum remetente de marketing configurado. Crie um abaixo ou registre uma conta SMTP em Contas de e-mail.")}</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {marketingAccounts.map((account) => (
              <div className="flex flex-wrap items-center gap-3 py-2.5" key={account.id}>
                <StatusDot tone={account.status === "connected" ? "success" : account.status === "error" ? "danger" : "muted"} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-text-primary">{account.displayName || account.email}</div>
                  <div className="truncate text-xs text-text-muted">{account.email}{account.replyTo ? ` · ${text("reply-to", "responder para")} ${account.replyTo}` : ""}</div>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${account.status === "connected" ? "bg-success-soft text-success" : account.status === "error" ? "bg-danger-soft text-danger" : "bg-surface-panel-muted text-text-muted"}`}>
                  {smtpHostLabel(account)} · {account.status}
                </span>
              </div>
            ))}
          </div>
        )}
        {showSenderForm ? (
          <div className="mt-4 grid gap-2 rounded-xl border border-surface-border bg-surface-canvas p-3 md:grid-cols-[1fr_1fr_1fr_auto]">
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={text("Display name", "Nome de exibição")} value={senderDraft.displayName} onChange={(event) => setSenderDraft({ ...senderDraft, displayName: event.target.value })} />
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={settings?.postal.defaultDomain ? `marketing@${settings.postal.defaultDomain}` : "marketing@yourdomain.com"} value={senderDraft.email} onChange={(event) => setSenderDraft({ ...senderDraft, email: event.target.value })} />
            <input className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder={text("Reply-to (optional)", "Responder para (opcional)")} value={senderDraft.replyTo} onChange={(event) => setSenderDraft({ ...senderDraft, replyTo: event.target.value })} />
            <button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} type="button" onClick={() => void createSender()}>{busy ? "..." : text("Create", "Criar")}</button>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard title={text("Domains", "Domínios")}>
        {settings?.postal.defaultDomain ? (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusDot tone={postalReady ? "success" : "warning"} />
              <span className="font-medium text-text-primary">{settings.postal.defaultDomain}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${postalReady ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>{postalReady ? text("Ready to send", "Pronto para envio") : text("Configuration incomplete", "Configuração incompleta")}</span>
            </div>
            <p className="text-xs leading-5 text-text-muted">{text("Domain authentication (SPF, DKIM and DMARC) is managed by the platform email provider for this domain. Custom tenant domains are not tracked individually in the CRM yet.", "A autenticação do domínio (SPF, DKIM e DMARC) é gerenciada pelo provedor de e-mail da plataforma para este domínio. Domínios próprios de clientes ainda não são rastreados individualmente no CRM.")}</p>
          </div>
        ) : (
          <p className="text-sm text-text-muted">{text("No platform marketing domain configured on this deployment. Use a custom SMTP marketing account in Email Accounts.", "Nenhum domínio de marketing da plataforma configurado nesta instalação. Use uma conta de marketing SMTP própria em Contas de e-mail.")}</p>
        )}
      </SectionCard>

      <SectionCard title={text("Sending preferences", "Preferências de envio")}>
        <dl className="grid gap-3 text-sm md:grid-cols-3">
          <div><dt className="text-xs text-text-muted">{text("Warm-up limit per campaign", "Limite de aquecimento por campanha")}</dt><dd className="mt-1 text-lg font-semibold text-text-primary">{formatNumber(settings?.limits.maxRecipientsPerCampaign ?? 0)}</dd></div>
          <div><dt className="text-xs text-text-muted">{text("Scheduling", "Agendamento")}</dt><dd className="mt-1 text-sm text-text-primary">{text("Dispatched by the worker when the scheduled time arrives.", "Disparado pelo worker quando chega o horário agendado.")}</dd></div>
          <div><dt className="text-xs text-text-muted">{text("Batching", "Envio gradual")}</dt><dd className="mt-1 text-sm text-text-muted">{text("Not available — campaign sending processes the queue in order.", "Não disponível — o envio processa a fila em ordem.")}</dd></div>
        </dl>
      </SectionCard>

      <SectionCard title={text("Tracking", "Rastreamento")}>
        <ul className="space-y-1.5 text-xs leading-5 text-text-muted">
          <li>• {text("Opens are recorded by a tracking pixel embedded in the email HTML.", "Aberturas são registradas por um pixel de rastreamento embutido no HTML do e-mail.")}</li>
          <li>• {text("Clicks go through redirect links created at send time.", "Cliques passam por links de redirecionamento criados no momento do envio.")}</li>
          <li>• {text("Privacy tools, image proxies and link scanners can undercount opens and clicks.", "Ferramentas de privacidade, proxies de imagem e scanners de links podem subestimar aberturas e cliques.")}</li>
        </ul>
      </SectionCard>

      <SectionCard
        actions={<button className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-primary" type="button" onClick={() => void loadSuppressions(search)}>{text("Refresh", "Atualizar")}</button>}
        description={`${formatNumber(suppressionTotal)} ${text("opted-out addresses for this workspace.", "endereços descadastrados neste workspace.")}`}
        title={text("Unsubscribes and suppressions", "Descadastro e supressões")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input className="h-9 w-64 rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary" placeholder={text("Search email...", "Buscar e-mail...")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          <button className="rounded-lg border border-surface-border px-3 py-2 text-xs text-text-primary" type="button" onClick={() => void loadSuppressions(search)}>{text("Search", "Buscar")}</button>
        </div>
        <div className="mt-3 overflow-x-auto">
          {loadingSuppressions ? (
            <p className="text-sm text-text-muted">{t("common.loading")}</p>
          ) : suppressions.length === 0 ? (
            <p className="text-sm text-text-muted">{text("No suppressions found.", "Nenhuma supressão encontrada.")}</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-text-muted"><tr><th className="py-2 pr-3 font-semibold">{text("Email", "E-mail")}</th><th className="px-3 py-2 font-semibold">{text("Opted out at", "Descadastrado em")}</th><th className="px-3 py-2 font-semibold">{text("Source", "Origem")}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {suppressions.map((row) => (
                  <tr key={`${row.email}-${row.optedOutAt}`}>
                    <td className="py-2 pr-3 text-xs text-text-primary">{row.email}</td>
                    <td className="px-3 py-2 text-xs text-text-muted">{formatDateTime(row.optedOutAt)}</td>
                    <td className="px-3 py-2 text-xs text-text-muted">{row.source ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </SectionCard>

      <SectionCard title={text("Diagnostics", "Diagnóstico")}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><StatusDot tone={postalReady ? "success" : "warning"} /> {text("Platform marketing engine", "Motor de marketing da plataforma")}</div>
            <p className="mt-1 text-xs text-text-muted">{postalReady ? text("Postal SMTP is configured for this deployment.", "O Postal SMTP está configurado nesta instalação.") : text("Not configured. Custom SMTP senders can still be used.", "Não configurado. Remetentes SMTP próprios ainda podem ser usados.")}</p>
          </div>
          <div className="rounded-xl border border-surface-border bg-surface-canvas p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-text-primary"><StatusDot tone={marketingAccounts.some((account) => account.lastError) ? "danger" : "success"} /> {text("Sender errors", "Erros de remetente")}</div>
            {marketingAccounts.some((account) => account.lastError) ? (
              <ul className="mt-1 space-y-1 text-xs text-danger">{marketingAccounts.filter((account) => account.lastError).map((account) => <li key={account.id}>{account.email}: {account.lastError}</li>)}</ul>
            ) : (
              <p className="mt-1 text-xs text-text-muted">{text("No sender errors reported.", "Nenhum erro de remetente reportado.")}</p>
            )}
          </div>
        </div>
        <button className="mt-3 rounded-lg border border-surface-border px-3 py-2 text-xs font-medium text-text-primary" type="button" onClick={() => void props.onRunJobs()}>{text("Process delivery queue now", "Processar fila de envio agora")}</button>
      </SectionCard>
    </div>
  );
}
