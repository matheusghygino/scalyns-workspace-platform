import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { useEffect, useMemo, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { emailApi } from "./api";
import { CampaignStatusBadge, ConfirmDialog, EmailPreview, EmptyPanel, formatDateTime, formatNumber, formatPercent, KpiCard, PerformanceChart, SectionCard, usePick } from "./shared";
import type { CampaignAnalytics, CampaignDetail, CampaignRecipient, EmailAccount, EmailCampaign } from "./types";

type ReportTab = "summary" | "links" | "recipients";

export function CampaignReport(props: {
  accounts: EmailAccount[];
  campaignId: string;
  onBack: () => void;
  onDuplicate: (campaign: EmailCampaign) => void;
  onEdit: (campaign: EmailCampaign) => void;
  onOpenCampaigns: () => void;
  onRefresh: () => Promise<void>;
  permissions: { canManage: boolean; canSend: boolean };
  workspaceId: string;
}) {
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ReportTab>("summary");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [confirmResend, setConfirmResend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [metrics, setMetrics] = useState<Array<"sent" | "delivered" | "opened" | "clicked">>(["delivered", "opened", "clicked"]);

  const campaign = detail?.campaign;
  const sender = campaign?.emailAccountId ? props.accounts.find((account) => account.id === campaign.emailAccountId) : undefined;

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
      const [detailResult, analyticsResult] = await Promise.all([
        emailApi.campaign(props.workspaceId, props.campaignId),
        emailApi.analytics(props.workspaceId, props.campaignId),
      ]);
      setDetail(detailResult);
      setAnalytics(analyticsResult);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }

  async function openPreview() {
    try {
      const preview = await emailApi.preview(props.workspaceId, props.campaignId);
      setPreviewHtml(preview.html);
      setPreviewOpen(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    }
  }

  async function resendUnopened() {
    setBusy(true);
    try {
      const result = await emailApi.resendUnopened(props.workspaceId, props.campaignId);
      setConfirmResend(false);
      await load();
      await props.onRefresh();
      if (result.queued === 0) setError(text("No unopened recipients to resend.", "Nenhum destinatário sem abertura para reenviar."));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  const recipients = detail?.recipients ?? [];
  const filteredRecipients = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return recipients.filter((recipient) => {
      if (statusFilter !== "all" && recipient.status !== statusFilter) return false;
      if (!needle) return true;
      return `${recipient.name ?? ""} ${recipient.email}`.toLowerCase().includes(needle);
    });
  }, [recipients, search, statusFilter]);

  const statusOptions = useMemo(() => Array.from(new Set(recipients.map((recipient) => recipient.status))).sort(), [recipients]);

  if (loading && !detail) {
    return <div className="flex items-center justify-center py-24 text-sm text-text-muted">{t("common.loading")}</div>;
  }

  if (!campaign) {
    return <EmptyPanel action={<button className="rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white" type="button" onClick={props.onBack}>{text("Back to campaigns", "Voltar para campanhas")}</button>} description={error || text("Campaign not found.", "Campanha não encontrada.")} title={text("Unable to load campaign", "Não foi possível carregar a campanha")} />;
  }

  const kpis = analytics?.kpis;
  const series = analytics?.series ?? [];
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
            <p className="mt-1 truncate text-sm text-text-muted">{campaign.subject}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
              <span>{text("Date", "Data")}: {formatDateTime(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</span>
              <span>{text("Audience", "Público")}: {formatNumber(kpis?.total ?? campaign.stats?.total)}</span>
              <span>{text("Sender", "Remetente")}: {sender ? sender.email : "—"}</span>
            </div>
            {progress !== null ? (
              <div className="mt-3 max-w-md">
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-panel-muted"><div className="h-full rounded-full bg-action transition-all" style={{ width: `${progress}%` }} /></div>
                <p className="mt-1 text-[11px] text-text-subtle">{text("Sending", "Enviando")}: {formatNumber(kpis?.sent)} / {formatNumber(kpis?.total)} ({progress}%)</p>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => void openPreview()}>{text("View email", "Ver e-mail")}</button>
            {props.permissions.canManage ? (
              <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => props.onDuplicate(campaign)}>{text("Duplicate", "Duplicar")}</button>
            ) : null}
            {props.permissions.canManage && (campaign.status === "draft" || campaign.status === "scheduled" || campaign.status === "cancelled") ? (
              <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => props.onEdit(campaign)}>{text("Edit campaign", "Editar campanha")}</button>
            ) : null}
            {props.permissions.canSend && campaign.status === "completed" ? (
              <button className="rounded-lg bg-action px-3 py-2 text-sm font-semibold text-white" type="button" onClick={() => setConfirmResend(true)}>{text("Resend to unopened", "Reenviar para quem não abriu")}</button>
            ) : null}
          </div>
        </div>
        {campaign.status === "scheduled" ? (
          <p className="mt-3 rounded-lg border border-sky-200 bg-info-soft px-3 py-2 text-xs text-info">{text("Scheduled. The worker dispatches this campaign at the scheduled time.", "Agendada. O worker dispara esta campanha no horário agendado.")}</p>
        ) : null}
        {campaign.status === "draft" ? (
          <p className="mt-3 rounded-lg border border-surface-border bg-surface-canvas px-3 py-2 text-xs text-text-muted">{text("Draft — audience and content are not final until the campaign is sent.", "Rascunho — público e conteúdo só são definitivos quando a campanha é enviada.")}</p>
        ) : null}
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      </header>

      {kpis ? (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard label={text("Sent", "Enviados")} value={formatNumber(kpis.sent)} />
            <KpiCard hint={formatPercent(kpis.deliveryRate)} label={text("Delivered", "Entregues")} tone="info" value={formatNumber(kpis.delivered)} />
            <KpiCard hint={formatPercent(kpis.openRate)} label={text("Opened (unique)", "Aberturas únicas")} tone="warning" value={formatNumber(kpis.opened)} />
            <KpiCard hint={formatPercent(kpis.clickRate)} label={text("Clicked (unique)", "Cliques únicos")} tone="success" value={formatNumber(kpis.clicked)} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MiniMetric label={text("Bounces", "Bounces")} value={formatNumber(kpis.bounced)} />
            <MiniMetric label={text("Unsubscribes", "Descadastros")} value={formatNumber(kpis.unsubscribed)} />
            <MiniMetric label={text("Complaints", "Reclamações")} value={formatNumber(kpis.complained)} />
            <MiniMetric label={text("Failures", "Falhas")} value={formatNumber(kpis.failed + kpis.pending)} />
          </div>
        </>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {([
          { key: "summary", label: text("Summary", "Resumo") },
          { key: "links", label: text("Links", "Links") },
          { key: "recipients", label: `${text("Recipients", "Destinatários")} (${recipients.length})` },
        ] as Array<{ key: ReportTab; label: string }>).map((item) => (
          <button
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${tab === item.key ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "summary" ? (
        <SectionCard
          actions={(
            <div className="flex flex-wrap gap-1.5">
              {(["sent", "delivered", "opened", "clicked"] as const).map((metric) => (
                <button
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${metrics.includes(metric) ? "border-transparent bg-action text-white" : "border-surface-border text-text-muted"}`}
                  key={metric}
                  type="button"
                  onClick={() => setMetrics((current) => current.includes(metric) ? current.filter((item) => item !== metric) : [...current, metric])}
                >
                  {metric === "sent" ? text("Sent", "Enviados") : metric === "delivered" ? text("Delivered", "Entregues") : metric === "opened" ? text("Opened", "Aberturas") : text("Clicked", "Cliques")}
                </button>
              ))}
            </div>
          )}
          title={text("Performance over time", "Desempenho ao longo do tempo")}
        >
          <PerformanceChart series={series} visibleMetrics={metrics} />
          <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Accepted for processing is not the same as delivered. Opens and clicks come from the tracking pixel and link redirects and can be undercounted by privacy tools.", "Aceito para processamento não significa entregue. Aberturas e cliques vêm do pixel de rastreamento e dos redirecionamentos de link e podem ser subestimados por ferramentas de privacidade.")}</p>
        </SectionCard>
      ) : null}

      {tab === "links" ? (
        <SectionCard description={text("Clicks recorded per URL across this campaign.", "Cliques registrados por URL nesta campanha.")} title={text("Link performance", "Desempenho dos links")}>
          {(analytics?.links.length ?? 0) === 0 ? (
            <p className="text-sm text-text-muted">{text("No link clicks recorded yet.", "Nenhum clique em link registrado ainda.")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-wide text-text-muted">
                  <tr><th className="py-2 pr-3 font-semibold">URL</th><th className="px-3 py-2 text-right font-semibold">{text("Clicks", "Cliques")}</th><th className="px-3 py-2 text-right font-semibold">{text("Unique", "Únicos")}</th><th className="px-3 py-2 text-right font-semibold">{text("Engagement", "Engajamento")}</th></tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {analytics?.links.map((link) => (
                    <tr key={link.url}>
                      <td className="max-w-[420px] truncate py-2 pr-3 text-xs text-text-primary"><a className="hover:underline" href={link.url} rel="noopener noreferrer" target="_blank">{link.url}</a></td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(link.clicks)}</td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(link.uniqueClicks)}</td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{kpis && kpis.sent > 0 ? formatPercent((link.uniqueClicks / kpis.sent) * 100) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
                <RecipientRow key={recipient.id} recipient={recipient} workspaceId={props.workspaceId} />
              ))}
              {filteredRecipients.length > 200 ? <p className="text-xs text-text-subtle">{text("Showing the first 200 recipients.", "Exibindo os primeiros 200 destinatários.")}</p> : null}
            </div>
          )}
        </SectionCard>
      ) : null}

      <Overlay footer={null} onClose={() => setPreviewOpen(false)} open={previewOpen} size="lg" title={`${text("Email preview", "Prévia do e-mail")} — ${campaign.name}`}>
        <EmailPreview height={560} html={previewHtml} />
      </Overlay>

      <ConfirmDialog
        busy={busy}
        confirmLabel={text("Resend", "Reenviar")}
        description={(
          <div className="space-y-2">
            <p>{text("Resend this campaign to recipients who were sent but have not opened it yet?", "Reenviar esta campanha para os destinatários que receberam mas ainda não abriram?")}</p>
            <p>{text("A new recipient entry will be created for each resend so statistics stay auditable.", "Uma nova entrada de destinatário será criada para cada reenvio para manter as estatísticas auditáveis.")}</p>
          </div>
        )}
        onClose={() => setConfirmResend(false)}
        onConfirm={() => void resendUnopened()}
        open={confirmResend}
        title={text("Resend to unopened recipients", "Reenviar para quem não abriu")}
      />
    </div>
  );
}

const recipientStatusLabels: Record<string, [string, string]> = {
  bounced: ["Bounced", "Bounce"],
  cancelled: ["Cancelled", "Cancelado"],
  clicked: ["Clicked", "Clicou"],
  complained: ["Complaint", "Reclamação"],
  delivered: ["Delivered", "Entregue"],
  failed: ["Failed", "Falhou"],
  held: ["Held", "Retido"],
  opened: ["Opened", "Abriu"],
  pending: ["Pending", "Pendente"],
  sent: ["Sent", "Enviado"],
  unsubscribed: ["Unsubscribed", "Descadastrado"],
};

function RecipientRow(props: { recipient: CampaignRecipient; workspaceId: string }) {
  const pick = usePick();
  const recipient = props.recipient;
  const labelPair = recipientStatusLabels[recipient.status];
  const label = labelPair ? pick(labelPair) : recipient.status;
  const tone = recipient.status === "opened" || recipient.status === "clicked" || recipient.status === "delivered" ? "success" : recipient.status === "bounced" || recipient.status === "failed" || recipient.status === "complained" ? "danger" : recipient.status === "unsubscribed" || recipient.status === "held" ? "warning" : "neutral";
  const lastEvent = latestEvent(recipient);
  const events = timeline(recipient);
  return (
    <details className="group rounded-xl border border-surface-border bg-surface-canvas">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2.5">
        <span className={`inline-block size-2 rounded-full ${tone === "success" ? "bg-success" : tone === "danger" ? "bg-danger" : tone === "warning" ? "bg-warning" : "bg-text-subtle"}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">{recipient.name || recipient.email}</span>
        <span className="hidden truncate text-xs text-text-muted sm:inline">{recipient.email}</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone === "success" ? "bg-success-soft text-success" : tone === "danger" ? "bg-danger-soft text-danger" : tone === "warning" ? "bg-warning-soft text-warning" : "bg-surface-panel-muted text-text-muted"}`}>{label}</span>
        <span className="text-[11px] text-text-subtle">{lastEvent ? formatDateTime(lastEvent) : "—"}</span>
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
        {recipient.contactId ? (
          <button className="mt-2 text-xs font-semibold text-brand hover:underline" type="button" onClick={() => navigateCrmPage("contacts", { workspaceId: props.workspaceId })}>
            {text("Open in CRM", "Abrir no CRM")}
          </button>
        ) : null}
      </div>
    </details>
  );
}

function latestEvent(recipient: CampaignRecipient) {
  const dates = [recipient.clickedAt, recipient.openedAt, recipient.complainedAt, recipient.bouncedAt, recipient.failedAt, recipient.heldAt, recipient.deliveredAt, recipient.sentAt].filter(Boolean) as string[];
  return dates.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
}

function timeline(recipient: CampaignRecipient): Array<{ at: string; label: [string, string] }> {
  const rows: Array<{ at: string; label: [string, string] }> = [];
  if (recipient.sentAt) rows.push({ at: recipient.sentAt, label: ["Send processed", "Envio processado"] });
  if (recipient.deliveredAt) rows.push({ at: recipient.deliveredAt, label: ["Delivered", "Entregue"] });
  if (recipient.openedAt) rows.push({ at: recipient.openedAt, label: ["Open recorded", "Abertura registrada"] });
  if (recipient.clickedAt) rows.push({ at: recipient.clickedAt, label: ["Link clicked", "Clique em link"] });
  if (recipient.bouncedAt) rows.push({ at: recipient.bouncedAt, label: ["Bounced", "Bounce"] });
  if (recipient.complainedAt) rows.push({ at: recipient.complainedAt, label: ["Complaint recorded", "Reclamação registrada"] });
  if (recipient.failedAt) rows.push({ at: recipient.failedAt, label: ["Failed", "Falhou"] });
  if (recipient.heldAt) rows.push({ at: recipient.heldAt, label: ["Held", "Retido"] });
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
