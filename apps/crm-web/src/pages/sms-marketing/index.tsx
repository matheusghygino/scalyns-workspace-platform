import { t } from "@scalyns/sdk";
import { Alert, Button, PageHeader, Tabs } from "@scalyns/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { HowToGuideButton } from "../../components/how-to-guide";
import { smsMarketingGuide } from "../../guides";
import { smsApi } from "./api";
import { SmsCampaigns } from "./campaigns";
import { SmsOverview, type SmsPeriod } from "./overview";
import { SmsReport } from "./report";
import { SmsSettings } from "./settings";
import { ConfirmDialog } from "../email-marketing/shared";
import { SmsTemplates } from "./templates";
import type { SmsCampaign, SmsChannel, SmsOverview as SmsOverviewData, SmsTemplate } from "./types";
import { SmsWizard, type SmsWizardLaunch } from "./wizard";

type SmsTab = "overview" | "campaigns" | "templates" | "settings";

export function SmsMarketingPage(props: { demo?: boolean; permissions: string[]; workspaceId: string }) {
  const [tab, setTab] = useState<SmsTab>("overview");
  const [channels, setChannels] = useState<SmsChannel[]>([]);
  const [templates, setTemplates] = useState<SmsTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<SmsCampaign[]>([]);
  const [overview, setOverview] = useState<SmsOverviewData | null>(null);
  const [period, setPeriod] = useState<SmsPeriod>({ preset: "30" });
  const [loading, setLoading] = useState(true);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [wizard, setWizard] = useState<SmsWizardLaunch | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SmsCampaign | null>(null);
  const [busy, setBusy] = useState(false);

  const canManage = props.permissions.includes("sms.campaigns.manage.workspace");
  const canSend = props.permissions.includes("sms.campaigns.send.workspace");
  const canManageTemplates = props.permissions.includes("sms.templates.manage.workspace");
  const smsChannels = useMemo(() => channels.filter((channel) => channel.channel === "sms" || channel.provider === "quo"), [channels]);
  const periodRange = useMemo(() => resolveSmsPeriod(period), [period]);

  const loadOverview = useCallback(async (range: { from: Date; to: Date }) => {
    setOverviewLoading(true);
    try {
      setOverview(await smsApi.overview(props.workspaceId, range.from, range.to));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setOverviewLoading(false);
    }
  }, [props.workspaceId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [channelResult, templateResult, campaignResult] = await Promise.all([
        smsApi.channels(props.workspaceId),
        smsApi.listTemplates(props.workspaceId),
        smsApi.listCampaigns(props.workspaceId),
      ]);
      setChannels(channelResult.channels ?? []);
      setTemplates(templateResult.templates ?? []);
      setCampaigns(campaignResult.campaigns ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoading(false);
    }
  }, [props.workspaceId]);

  useEffect(() => { void loadAll(); }, [loadAll]);
  useEffect(() => { void loadOverview(periodRange); }, [loadOverview, periodRange]);
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(""), 4000);
    return () => window.clearTimeout(timer);
  }, [success]);

  function notify(message: string) { setSuccess(message); setError(""); }
  function fail(caught: unknown) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }

  async function refreshCampaigns() {
    const result = await smsApi.listCampaigns(props.workspaceId);
    setCampaigns(result.campaigns ?? []);
    await loadOverview(periodRange);
  }

  async function refreshTemplates() {
    const result = await smsApi.listTemplates(props.workspaceId);
    setTemplates(result.templates ?? []);
  }

  async function runJobs() {
    setBusy(true);
    try {
      const result = await smsApi.runJobs(props.workspaceId);
      notify(text(`Queue processed: ${result.completed} sent, ${result.failed} failed.`, `Fila processada: ${result.completed} enviados, ${result.failed} falhas.`));
      await refreshCampaigns();
    } catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  async function cancelCampaign(campaign: SmsCampaign) {
    setBusy(true);
    try {
      const result = await smsApi.cancelCampaign(props.workspaceId, campaign.id);
      notify(text(`Campaign cancelled. ${result.cancelled} pending recipients were cancelled.`, `Campanha cancelada. ${result.cancelled} destinatários pendentes foram cancelados.`));
      await refreshCampaigns();
      setCancelTarget(null);
    } catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  async function duplicateCampaign(campaign: SmsCampaign) {
    setBusy(true);
    try {
      const created = await smsApi.createCampaign(props.workspaceId, {
        body: campaign.body,
        channelId: campaign.channelId,
        name: `${campaign.name} (${text("copy", "cópia")})`,
        segmentConfig: campaign.segmentConfig ?? {},
        status: "draft",
        templateId: campaign.templateId ?? undefined,
      });
      notify(text("Campaign duplicated as a draft.", "Campanha duplicada como rascunho."));
      await refreshCampaigns();
      setWizard({ campaignId: created.campaign.id, mode: "edit" });
    } catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  async function archiveCampaign(campaign: SmsCampaign) {
    setBusy(true);
    try {
      await smsApi.archiveCampaign(props.workspaceId, campaign.id);
      notify(text("Campaign archived.", "Campanha arquivada."));
      await refreshCampaigns();
    } catch (caught) { fail(caught); }
    finally { setBusy(false); }
  }

  if (wizard) {
    return (
      <SmsWizard
        campaignId={wizard.campaignId}
        channels={smsChannels}
        launch={wizard}
        onClose={() => { setWizard(null); void refreshCampaigns(); void refreshTemplates(); }}
        onCompleted={(campaignId) => { setWizard(null); setReportId(campaignId); setTab("campaigns"); void refreshCampaigns(); void refreshTemplates(); }}
        onDirtySaved={() => { void refreshCampaigns(); void refreshTemplates(); }}
        permissions={{ canManage, canSend }}
        templates={templates}
        workspaceId={props.workspaceId}
      />
    );
  }

  if (reportId) {
    return (
      <SmsReport
        campaignId={reportId}
        channels={smsChannels}
        onBack={() => { setReportId(null); void refreshCampaigns(); }}
        onDuplicate={duplicateCampaign}
        onEdit={(campaign) => { setReportId(null); setTab("campaigns"); setWizard({ campaignId: campaign.id, mode: "edit" }); }}
        onRefresh={refreshCampaigns}
        permissions={{ canManage, canSend }}
        workspaceId={props.workspaceId}
      />
    );
  }

  const tabs: Array<{ label: string; value: SmsTab }> = [
    { label: text("Overview", "Visão geral"), value: "overview" },
    { label: text("Campaigns", "Campanhas"), value: "campaigns" },
    { label: text("Templates", "Templates"), value: "templates" },
    ...(!props.demo ? [{ label: text("Settings", "Configurações"), value: "settings" as const }] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <HowToGuideButton guide={smsMarketingGuide} />
            <Button onClick={() => navigateCrmPage("email-marketing", { workspaceId: props.workspaceId })}>{text("Email Marketing", "Email Marketing")}</Button>
            {canSend ? <Button disabled={busy} onClick={() => void runJobs()}>{text("Process queue", "Processar fila")}</Button> : null}
            {canManage ? (
              <Button disabled={smsChannels.length === 0} onClick={() => setWizard({ mode: "new" })} variant="primary">
                + {text("New campaign", "Nova campanha")}
              </Button>
            ) : null}
          </div>
        )}
        description={text("Send SMS campaigns from the CRM, track delivery and replies, and keep opt-outs compliant.", "Envie campanhas SMS pelo CRM, acompanhe entregas e respostas e mantenha os descadastros em conformidade.")}
        eyebrow={text("Marketing", "Marketing")}
        title={text("SMS Marketing", "SMS Marketing")}
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      {smsChannels.length === 0 && !loading ? (
        <Alert tone="warning" title={text("No SMS channel connected", "Nenhum canal SMS conectado")}>
          <div className="flex flex-wrap items-center gap-3">
            <span>{text("SMS campaigns use Quo phone numbers. Connect Quo in Integrations to enable sending.", "Campanhas SMS usam números do Quo. Conecte o Quo em Integrações para habilitar o envio.")}</span>
            <button className="rounded-lg bg-action px-3 py-1.5 text-xs font-semibold text-white" type="button" onClick={() => navigateCrmPage("connectors", { workspaceId: props.workspaceId })}>
              {text("Open Integrations", "Abrir Integrações")}
            </button>
          </div>
        </Alert>
      ) : null}

      <Tabs<SmsTab> items={tabs} onChange={(value) => { setTab(value); setReportId(null); }} value={tab} />

      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-text-muted">{t("common.loading")}</div>
      ) : (
        <>
          {tab === "overview" ? (
            <SmsOverview
              campaigns={campaigns}
              canManage={canManage}
              channels={smsChannels}
              loading={overviewLoading}
              onNewCampaign={(launch) => setWizard(launch ?? { mode: "new" })}
              onOpenCampaign={(campaignId) => setReportId(campaignId)}
              onSeeAll={() => setTab("campaigns")}
              onPeriodChange={setPeriod}
              onOpenIntegrations={() => navigateCrmPage("connectors", { workspaceId: props.workspaceId })}
              overview={overview}
              period={period}
            />
          ) : null}
          {tab === "campaigns" ? (
            <SmsCampaigns
              busy={busy}
              campaigns={campaigns}
              onArchive={archiveCampaign}
              onCancel={(campaign) => setCancelTarget(campaign)}
              onCreate={() => setWizard({ mode: "new" })}
              onDuplicate={duplicateCampaign}
              onEdit={(campaign) => setWizard({ campaignId: campaign.id, mode: "edit" })}
              onOpen={(campaignId) => setReportId(campaignId)}
              permissions={{ canManage, canSend }}
            />
          ) : null}
          {tab === "templates" ? (
            <SmsTemplates
              canManage={canManageTemplates}
              onCreateCampaign={(template, launch) => setWizard({ mode: "new", presetTemplateId: template?.id, ...launch })}
              onTemplatesChanged={refreshTemplates}
              templates={templates}
              workspaceId={props.workspaceId}
            />
          ) : null}
          {tab === "settings" && !props.demo ? (
            <SmsSettings
              canManage={canManage}
              channels={smsChannels}
              onOpenIntegrations={() => navigateCrmPage("connectors", { workspaceId: props.workspaceId })}
              onRunJobs={runJobs}
              workspaceId={props.workspaceId}
            />
          ) : null}
        </>
      )}

      <ConfirmDialog
        busy={busy}
        confirmLabel={text("Cancel campaign", "Cancelar campanha")}
        description={cancelTarget ? (
          <div className="space-y-2">
            <p>{text("Cancel", "Cancelar")} <strong>{cancelTarget.name}</strong>?</p>
            <p>{text("Pending recipients and queued delivery jobs will be cancelled immediately. Messages already sent cannot be recalled.", "Destinatários pendentes e envios na fila serão cancelados imediatamente. Mensagens já enviadas não podem ser recuperadas.")}</p>
          </div>
        ) : ""}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => cancelTarget && void cancelCampaign(cancelTarget)}
        open={Boolean(cancelTarget)}
        title={text("Cancel SMS campaign?", "Cancelar campanha SMS?")}
        tone="danger"
      />
    </div>
  );
}

function resolveSmsPeriod(period: SmsPeriod): { from: Date; to: Date } {
  if (period.preset === "custom" && period.from && period.to) {
    const from = new Date(`${period.from}T00:00:00`);
    const to = new Date(`${period.to}T23:59:59`);
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) return { from, to };
  }
  const days = Number(period.preset) || 30;
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from, to };
}
