import { t } from "@scalyns/sdk";
import { useEffect, useMemo, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { smsApi } from "./api";
import { SmsChart } from "./overview";
import { CampaignStatusBadge, ConfirmDialog, EmptyPanel, formatDateTime, formatNumber, formatPercent, KpiCard, SectionCard, usePick } from "../email-marketing/shared";
import type { SmsAnalytics, SmsCampaign, SmsChannel, SmsRecipient } from "./types";

type SmsReportTab = "summary" | "recipients";

export function SmsReport(props: {
  campaignId: string;
  channels: SmsChannel[];
  onBack: () => void;
  onDuplicate: (campaign: SmsCampaign) => void;
  onEdit: (campaign: SmsCampaign) => void;
  onRefresh: () => Promise<void>;
  permissions: { canManage: boolean; canSend: boolean };
  workspaceId: string;
}) {
  const [campaign, setCampaign] = useState<SmsCampaign | null>(null);
  const [recipients, setRecipients] = useState<SmsRecipient[]>([]);
  const [analytics, setAnalytics] = useState<SmsAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<SmsReportTab>("summary");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [metrics, setMetrics] = useState<Array<"sent" | "delivered" | "clicked" | "replied" | "failed">>(["delivered", "clicked", "replied"]);

  const channel = campaign?.channelId ? props.channels.find((item) => item.id === campaign.channelId) : undefined;

  useEffect(() => { void load(); }, [props.campaignId]);
  useEffect(() => {
    if (!campaign || campaign.status !== "sending") return;
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign?.status]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [detail, analyticsResult] = await Promise.all([
        smsApi.campaign(props.workspaceId, props.campaignId),
        smsApi.analytics(props.workspaceId, props.campaignId),
      ]);
      setCampaign(detail.campaign);
      setRecipients(detail.recipients ?? []);
      setAnalytics(analyticsResult);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  async function cancelCampaign() {
    setBusy(true);
    try {
      await smsApi.cancelCampaign(props.workspaceId, props.campaignId);
      setConfirmCancel(false);
      await load();
      await props.onRefresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function retryFailed(recipientIds?: string[]) {
    setRetrying(true);
    setError("");
    try {
      const result = await smsApi.retryFailed(props.workspaceId, props.campaignId, recipientIds);
      await load();
      await props.onRefresh();
      if (result.queued === 0) setError(text("No failed recipients to retry.", "Nenhum destinatário falho para tentar novamente."));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setRetrying(false);
    }
  }

  const filteredRecipients = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return recipients.filter((recipient) => {
      if (statusFilter !== "all" && recipient.status !== statusFilter) return false;
      if (!needle) return true;
      return `${recipient.name ?? ""} ${recipient.phone}`.toLowerCase().includes(needle);
    });
  }, [recipients, search, statusFilter]);
  const statusOptions = useMemo(() => Array.from(new Set(recipients.map((recipient) => recipient.status))).sort(), [recipients]);

  if (loading && !campaign) {
    return <div className="flex items-center justify-center py-24 text-sm text-text-muted">{t("common.loading")}</div>;
  }

  if (!campaign) {
    return <EmptyPanel action={<button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={props.onBack}>{text("Back to campaigns", "Voltar para campanhas")}</button>} description={error || text("Campaign not found.", "Campanha não encontrada.")} title={text("Unable to load campaign", "Não foi possível carregar a campanha")} />;
  }

  const kpis = analytics?.kpis;
  const progress = campaign.status === "sending" && kpis && kpis.total > 0 ? Math.round((kpis.sent / kpis.total) * 100) : null;

  return (
    <div className="space-y-5">
      <button className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition hover:text-text-primary" type="button" onClick={props.onBack}>
        <svg className="size-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        {text("Campaigns", "Campanhas")} <span className="text-text-subtle">/</span> <span className="text-text-primary">{campaign.name}</span>
      </button>

      <header className="rounded-2xl border border-surface-border bg-surface-panel p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-2xl font-semibold tracking-tight text-text-primary">{campaign.name}</h2>
              <CampaignStatusBadge status={campaign.status} />
              {loading ? <span className="text-xs text-text-subtle">{t("common.loading")}</span> : null}
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-text-muted">{campaign.body}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
              <span>{text("Date", "Data")}: {formatDateTime(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</span>
              <span>{text("Audience", "Público")}: {formatNumber(kpis?.total ?? campaign.stats?.total)}</span>
              <span>{text("Sender", "Remetente")}: {channel ? `${channel.label}${channel.address ? ` (${channel.address})` : ""}` : "—"}</span>
            </div>
            {progress !== null ? (
              <div className="mt-3 max-w-md">
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-panel-muted"><div className="h-full rounded-full bg-action transition-all" style={{ width: `${progress}%` }} /></div>
                <p className="mt-1 text-[11px] text-text-subtle">{text("Sending", "Enviando")}: {formatNumber(kpis?.sent)} / {formatNumber(kpis?.total)} ({progress}%)</p>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {props.permissions.canManage ? <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => props.onDuplicate(campaign)}>{text("Duplicate", "Duplicar")}</button> : null}
            {props.permissions.canManage && (campaign.status === "draft" || campaign.status === "scheduled" || campaign.status === "cancelled") ? (
              <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => props.onEdit(campaign)}>{text("Edit campaign", "Editar campanha")}</button>
            ) : null}
            {props.permissions.canSend && kpis && kpis.failed > 0 ? (
              <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm font-semibold text-text-primary disabled:opacity-50" disabled={retrying} type="button" onClick={() => void retryFailed()}>{retrying ? text("Retrying…", "Tentando…") : `${text("Retry failed", "Tentar falhos")} (${formatNumber(kpis.failed)})`}</button>
            ) : null}
            {props.permissions.canSend && (campaign.status === "scheduled" || campaign.status === "sending") ? (
              <button className="rounded-lg bg-danger px-3 py-2 text-sm font-semibold text-white" type="button" onClick={() => setConfirmCancel(true)}>{text("Cancel campaign", "Cancelar campanha")}</button>
            ) : null}
          </div>
        </div>
        {campaign.status === "scheduled" ? <p className="mt-3 rounded-lg border border-sky-200 bg-info-soft px-3 py-2 text-xs text-info">{text("Scheduled. The worker dispatches this campaign at the scheduled time.", "Agendada. O worker dispara esta campanha no horário agendado.")}</p> : null}
        {campaign.status === "draft" ? <p className="mt-3 rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 text-xs text-text-muted">{text("Draft — audience and content are not final until the campaign is sent.", "Rascunho — público e conteúdo só são definitivos quando a campanha é enviada.")}</p> : null}
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      </header>

      {kpis ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label={text("Sent", "Enviados")} value={formatNumber(kpis.sent)} />
            <KpiCard hint={formatPercent(kpis.deliveryRate)} label={text("Delivered", "Entregues")} tone="info" value={formatNumber(kpis.delivered)} />
            <KpiCard hint={formatPercent(kpis.clickRate)} label={text("Clicked (unique)", "Cliques únicos")} tone="success" value={formatNumber(kpis.clicked)} />
            <KpiCard hint={formatPercent(kpis.replyRate)} label={text("Replied", "Respostas")} tone="warning" value={formatNumber(kpis.replied)} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MiniMetric label={text("Failures", "Falhas")} value={formatNumber(kpis.failed)} />
            <MiniMetric label={text("Opt-outs", "Descadastros")} value={formatNumber(kpis.optedOut)} />
            <MiniMetric label={text("Pending", "Pendentes")} value={formatNumber(kpis.pending)} />
            <MiniMetric label={text("Total clicks", "Cliques totais")} value={formatNumber(kpis.clicks)} />
          </div>
        </>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {([
          { key: "summary", label: text("Summary", "Resumo") },
          { key: "recipients", label: `${text("Recipients", "Destinatários")} (${recipients.length})` },
        ] as Array<{ key: SmsReportTab; label: string }>).map((item) => (
          <button className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${tab === item.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`} key={item.key} type="button" onClick={() => setTab(item.key)}>{item.label}</button>
        ))}
      </div>

      {tab === "summary" ? (
        <SectionCard
          actions={(
            <div className="flex flex-wrap gap-1.5">
              {(["sent", "delivered", "clicked", "replied", "failed"] as const).map((metric) => (
                <button className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${metrics.includes(metric) ? "border-transparent bg-action text-white" : "border-surface-border text-text-muted"}`} key={metric} type="button" onClick={() => setMetrics((current) => current.includes(metric) ? current.filter((item) => item !== metric) : [...current, metric])}>
                  {metric === "sent" ? text("Sent", "Enviados") : metric === "delivered" ? text("Delivered", "Entregues") : metric === "clicked" ? text("Clicked", "Cliques") : metric === "replied" ? text("Replied", "Respostas") : text("Failed", "Falhas")}
                </button>
              ))}
            </div>
          )}
          title={text("Performance over time", "Desempenho ao longo do tempo")}
        >
          <SmsChart series={analytics?.series ?? []} visibleMetrics={metrics} />
          <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Accepted for processing is not the same as delivered. Clicks come from link redirects and replies from matched inbound messages.", "Aceito para processamento não significa entregue. Cliques vêm de redirecionamentos de link e respostas de mensagens recebidas associadas.")}</p>
        </SectionCard>
      ) : null}

      {tab === "recipients" ? (
        <SectionCard
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              <input className="h-9 w-56 rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary" placeholder={text("Search recipients...", "Buscar destinatários...")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
              <select className="h-9 rounded-lg border border-surface-border bg-surface-panel px-2 text-xs text-text-primary" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">{text("All statuses", "Todos os status")}</option>
                {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>
          )}
          title={text("Recipients", "Destinatários")}
        >
          {filteredRecipients.length === 0 ? (
            <p className="text-sm text-text-muted">{text("No recipients match this filter.", "Nenhum destinatário corresponde a este filtro.")}</p>
          ) : (
            <div className="space-y-2">
              {filteredRecipients.slice(0, 200).map((recipient) => (
                <RecipientRow key={recipient.id} recipient={recipient} workspaceId={props.workspaceId} canRetry={props.permissions.canSend && recipient.status === "failed" && !retrying} onRetry={() => void retryFailed([recipient.id])} />
              ))}
              {filteredRecipients.length > 200 ? <p className="text-xs text-text-subtle">{text("Showing the first 200 recipients.", "Exibindo os primeiros 200 destinatários.")}</p> : null}
            </div>
          )}
        </SectionCard>
      ) : null}

      <ConfirmDialog
        busy={busy}
        confirmLabel={text("Cancel campaign", "Cancelar campanha")}
        description={text("Pending recipients and queued messages will be cancelled immediately. Messages already sent cannot be recalled.", "Destinatários pendentes e mensagens na fila serão cancelados imediatamente. Mensagens já enviadas não podem ser recuperadas.")}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => void cancelCampaign()}
        open={confirmCancel}
        title={text("Cancel SMS campaign?", "Cancelar campanha SMS?")}
        tone="danger"
      />
    </div>
  );
}

const recipientStatusLabels: Record<string, [string, string]> = {
  cancelled: ["Cancelled", "Cancelado"],
  clicked: ["Clicked", "Clicou"],
  delivered: ["Delivered", "Entregue"],
  failed: ["Failed", "Falhou"],
  opted_out: ["Opted out", "Descadastrado"],
  pending: ["Pending", "Pendente"],
  replied: ["Replied", "Respondeu"],
  sent: ["Sent", "Enviado"],
};

function RecipientRow(props: { canRetry: boolean; onRetry: () => void; recipient: SmsRecipient; workspaceId: string }) {
  const pick = usePick();
  const recipient = props.recipient;
  const diagnostic = recipient.errorDetails?.diagnostics?.[0];
  const pair = recipientStatusLabels[recipient.status];
  const label = pair ? pick(pair) : recipient.status;
  const tone = recipient.status === "delivered" || recipient.status === "clicked" || recipient.status === "replied" ? "success" : recipient.status === "failed" ? "danger" : recipient.status === "opted_out" ? "warning" : "neutral";
  const events = timeline(recipient);
  return (
    <details className="group rounded-xl border border-surface-border bg-surface-canvas">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2.5">
        <span className={`inline-block size-2 rounded-full ${tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : tone === "warning" ? "bg-warning" : "bg-text-subtle"}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">{recipient.name || recipient.phone}</span>
        <span className="hidden truncate text-xs text-text-muted sm:inline">{recipient.phone}</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone === "success" ? "bg-success-soft text-success" : tone === "danger" ? "bg-danger-soft text-danger" : tone === "warning" ? "bg-warning-soft text-warning" : "bg-surface-panel-muted text-text-muted"}`}>{label}</span>
        <span className="text-[11px] text-text-subtle">{events.length ? formatDateTime(events[events.length - 1]?.at) : "—"}</span>
      </summary>
      <div className="border-t border-surface-border px-3 py-2.5">
        <ol className="space-y-1.5">
          {events.map((event, index) => (
            <li className="flex items-center justify-between gap-3 text-xs" key={`${event.at}-${index}`}>
              <span className="text-text-muted">{pick(event.label)}</span>
              <span className="text-text-primary">{formatDateTime(event.at)}</span>
            </li>
          ))}
        </ol>
        {recipient.error ? <p className="mt-2 text-xs text-danger">{recipient.error}</p> : null}
        {diagnostic ? <dl className="mt-2 grid gap-1 rounded-lg border border-surface-border bg-surface-panel p-2 text-[11px] sm:grid-cols-2">
          {[
            [text("Provider status", "Status do provedor"), diagnostic.upstreamStatus ? `HTTP ${diagnostic.upstreamStatus}` : "—"],
            [text("Provider code", "Código do provedor"), diagnostic.providerCode || "—"],
            [text("Provider title", "Título do provedor"), diagnostic.title || "—"],
            [text("Provider message", "Mensagem do provedor"), diagnostic.providerMessage || "—"],
            [text("Trace", "Trace"), diagnostic.trace || "—"],
            [text("Correlation", "Correlação"), diagnostic.correlationId || "—"],
          ].map(([label, value]) => <div key={label}><dt className="text-text-muted">{label}</dt><dd className="break-words text-text-primary">{value}</dd></div>)}
        </dl> : null}
        {props.canRetry ? <button className="mt-2 rounded-lg border border-surface-border px-2.5 py-1 text-xs font-semibold text-text-primary" type="button" onClick={props.onRetry}>{text("Retry this recipient", "Tentar este destinatário")}</button> : null}
        {recipient.contactId ? (
          <button className="mt-2 text-xs font-semibold text-brand hover:underline" type="button" onClick={() => navigateCrmPage("contacts", { workspaceId: props.workspaceId })}>{text("Open in CRM", "Abrir no CRM")}</button>
        ) : null}
      </div>
    </details>
  );
}

function timeline(recipient: SmsRecipient): Array<{ at: string; label: [string, string] }> {
  const rows: Array<{ at: string; label: [string, string] }> = [];
  if (recipient.sentAt) rows.push({ at: recipient.sentAt, label: ["Send processed", "Envio processado"] });
  if (recipient.deliveredAt) rows.push({ at: recipient.deliveredAt, label: ["Delivered", "Entregue"] });
  if (recipient.clickedAt) rows.push({ at: recipient.clickedAt, label: ["Link clicked", "Clique em link"] });
  if (recipient.repliedAt) rows.push({ at: recipient.repliedAt, label: ["Reply received", "Resposta recebida"] });
  if (recipient.failedAt) rows.push({ at: recipient.failedAt, label: ["Failed", "Falhou"] });
  return rows.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

function MiniMetric(props: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-surface-border bg-surface-canvas px-3 py-2">
      <div className="text-[10px] text-text-muted">{props.label}</div>
      <div className="text-sm font-semibold text-text-primary">{props.value}</div>
    </div>
  );
}
