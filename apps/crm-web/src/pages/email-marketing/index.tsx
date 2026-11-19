import { t } from "@scalyns/sdk";
import { Alert, Button, PageHeader, Tabs } from "@scalyns/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

import { navigateCrmPage } from "../../navigation-events";
import { crmText as text } from "../../use-crm-locale";
import { HowToGuideButton } from "../../components/how-to-guide";
import { emailMarketingGuide } from "../../guides";
import { emailApi } from "./api";
import { EmailCampaigns } from "./campaigns";
import { CampaignReport } from "./report";
import { EmailOverview, type OverviewPeriod } from "./overview";
import { EmailReports } from "./reports";
import { EmailSequences } from "./sequences";
import { EmailSettings } from "./settings";
import { ConfirmDialog } from "./shared";
import { EmailTemplates } from "./templates";
import type { EmailAccount, EmailCampaign, EmailTemplate, MarketingOverview } from "./types";
import { EmailWizard, type WizardLaunch } from "./wizard";

type MarketingTab = "overview" | "campaigns" | "templates" | "sequences" | "reports" | "settings";

export function EmailMarketingPage(props: { demo?: boolean; permissions: string[]; workspaceId: string }) {
  const [tab, setTab] = useState<MarketingTab>("overview");
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [overview, setOverview] = useState<MarketingOverview | null>(null);
  const [period, setPeriod] = useState<OverviewPeriod>({ preset: "30" });
  const [loading, setLoading] = useState(true);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [wizard, setWizard] = useState<WizardLaunch | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<EmailCampaign | null>(null);
  const [busy, setBusy] = useState(false);

  const canManage = props.permissions.includes("email.campaigns.manage.workspace");
  const canSend = props.permissions.includes("email.campaigns.send.workspace");
  const canManageTemplates = props.permissions.includes("email.templates.manage.workspace");
  const canReadSequences = props.permissions.includes("email.sequences.read.workspace");
  const canManageSequences = props.permissions.includes("email.sequences.manage.workspace");
  const canSendSequences = props.permissions.includes("email.sequences.send.workspace");
  const marketingAccounts = useMemo(() => accounts.filter((account) => account.type === "marketing"), [accounts]);

  const periodRange = useMemo(() => resolvePeriod(period), [period]);

  const loadOverview = useCallback(async (range: { from: Date; to: Date }) => {
    setOverviewLoading(true);
    try {
      setOverview(await emailApi.overview(props.workspaceId, range.from, range.to));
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
      const [accountsResult, templatesResult, campaignsResult] = await Promise.all([
        emailApi.accounts(props.workspaceId),
        emailApi.listTemplates(props.workspaceId),
        emailApi.listCampaigns(props.workspaceId),
      ]);
      setAccounts(accountsResult.accounts ?? []);
      setTemplates(templatesResult.templates ?? []);
      setCampaigns(campaignsResult.campaigns ?? []);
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

  function notify(message: string) {
    setSuccess(message);
    setError("");
  }

  function fail(caught: unknown) {
    setError(caught instanceof Error ? caught.message : t("error.request_failed"));
  }

  async function refreshCampaigns() {
    const result = await emailApi.listCampaigns(props.workspaceId);
    setCampaigns(result.campaigns ?? []);
    await loadOverview(periodRange);
  }

  async function refreshTemplates() {
    const result = await emailApi.listTemplates(props.workspaceId);
    setTemplates(result.templates ?? []);
  }

  async function runJobs() {
    setBusy(true);
    try {
      const result = await emailApi.runJobs(props.workspaceId);
      notify(text(`Queue processed: ${result.completed} sent, ${result.failed} failed.`, `Fila processada: ${result.completed} enviados, ${result.failed} falhas.`));
      await refreshCampaigns();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  async function cancelCampaign(campaign: EmailCampaign) {
    setBusy(true);
    try {
      const result = await emailApi.cancelCampaign(props.workspaceId, campaign.id);
      notify(text(`Campaign cancelled. ${result.cancelled} pending recipients were cancelled.`, `Campanha cancelada. ${result.cancelled} destinatários pendentes foram cancelados.`));
      await refreshCampaigns();
      setCancelTarget(null);
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  async function duplicateCampaign(campaign: EmailCampaign) {
    setBusy(true);
    try {
      const template = templates.find((item) => item.id === campaign.templateId);
      let templateId = campaign.templateId ?? "";
      if (template) {
        const copy = await emailApi.createTemplate(props.workspaceId, {
          designJson: template.designJson ?? undefined,
          editorType: template.editorType ?? "visual",
          htmlBody: template.htmlBody ?? undefined,
          name: `${template.name} (${text("copy", "cópia")})`,
          previewText: template.previewText ?? undefined,
          status: "active",
          subject: template.subject,
          textBody: template.textBody ?? undefined,
          variables: template.variables ?? [],
        });
        templateId = copy.template.id;
        await refreshTemplates();
      }
      const created = await emailApi.createCampaign(props.workspaceId, {
        emailAccountId: campaign.emailAccountId,
        name: `${campaign.name} (${text("copy", "cópia")})`,
        segmentConfig: campaign.segmentConfig ?? {},
        status: "draft",
        subject: campaign.subject,
        templateId,
      });
      notify(text("Campaign duplicated as a draft.", "Campanha duplicada como rascunho."));
      await refreshCampaigns();
      setWizard({ campaignId: created.campaign.id, mode: "edit" });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  async function archiveCampaign(campaign: EmailCampaign) {
    setBusy(true);
    try {
      await emailApi.deleteCampaign(props.workspaceId, campaign.id);
      notify(text("Campaign archived.", "Campanha arquivada."));
      await refreshCampaigns();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  if (wizard) {
    return (
      <EmailWizard
        accounts={marketingAccounts}
        campaignId={wizard.campaignId}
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
      <CampaignReport
        accounts={accounts}
        campaignId={reportId}
        onBack={() => { setReportId(null); void refreshCampaigns(); }}
        onDuplicate={duplicateCampaign}
        onEdit={(campaign) => { setReportId(null); setTab("campaigns"); setWizard({ campaignId: campaign.id, mode: "edit" }); }}
        onOpenCampaigns={() => { setReportId(null); setTab("campaigns"); }}
        onRefresh={refreshCampaigns}
        permissions={{ canManage, canSend }}
        workspaceId={props.workspaceId}
      />
    );
  }

  const tabs: Array<{ label: string; value: MarketingTab }> = [
    { label: text("Overview", "Visão geral"), value: "overview" },
    { label: text("Campaigns", "Campanhas"), value: "campaigns" },
    { label: text("Templates", "Templates"), value: "templates" },
    ...(canReadSequences ? [{ label: text("Sequences", "Sequencias"), value: "sequences" as const }] : []),
    { label: text("Reports", "Relatórios"), value: "reports" },
    ...(!props.demo ? [{ label: text("Settings", "Configurações"), value: "settings" as const }] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <HowToGuideButton guide={emailMarketingGuide} />
            <Button onClick={() => navigateCrmPage("sms-marketing", { workspaceId: props.workspaceId })}>{text("SMS Marketing", "SMS Marketing")}</Button>
            {canSend ? (
              <Button disabled={busy} onClick={() => void runJobs()}>
                {text("Process queue", "Processar fila")}
              </Button>
            ) : null}
            {canManage ? (
              <Button disabled={marketingAccounts.length === 0} onClick={() => setWizard({ mode: "new" })} variant="primary">
                + {text("New campaign", "Nova campanha")}
              </Button>
            ) : null}
          </div>
        )}
        description={text("Create, send and track email campaigns without dealing with deliverability details.", "Crie, envie e acompanhe campanhas de e-mail sem lidar com detalhes técnicos de entrega.")}
        eyebrow={text("Marketing", "Marketing")}
        title={text("Email Marketing", "Email Marketing")}
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      {props.demo ? <Alert tone="info">{text("Explore templates and draft content. Sender configuration and real delivery are disabled in the demo.", "Explore os modelos e o conteúdo dos rascunhos. Configuração de remetentes e envios reais ficam desabilitados na demonstração.")}</Alert> : null}
      {marketingAccounts.length === 0 && !loading && !props.demo ? (
        <Alert tone="warning" title={text("No sender configured", "Nenhum remetente configurado")}>
          {text("Campaigns need a marketing sender identity. Configure one in Settings before creating a campaign.", "Campanhas precisam de uma identidade de envio de marketing. Configure uma em Configurações antes de criar uma campanha.")}
        </Alert>
      ) : null}

      <Tabs<MarketingTab> items={tabs} onChange={(value) => { setTab(value); setReportId(null); }} value={tab} />

      {loading ? (
        <div className="flex items-center justify-center py-20"><div className="text-sm text-text-muted">{t("common.loading")}</div></div>
      ) : (
        <>
          {tab === "overview" ? (
            <EmailOverview
              campaigns={campaigns}
              canManage={canManage}
              loading={overviewLoading}
              marketingAccounts={marketingAccounts}
              onNewCampaign={(launch) => setWizard(launch ?? { mode: "new" })}
              onOpenCampaign={(campaignId) => setReportId(campaignId)}
              onOpenSettings={() => props.demo ? setError(text("Sender configuration is unavailable in the demo.", "Configuração de remetentes indisponível na demonstração.")) : setTab("settings")}
              onPeriodChange={setPeriod}
              onSeeAll={() => setTab("campaigns")}
              overview={overview}
              period={period}
            />
          ) : null}
          {tab === "campaigns" ? (
            <EmailCampaigns
              accounts={accounts}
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
            <EmailTemplates
              canManage={canManageTemplates}
              onCreateCampaign={(template, launch) => setWizard({ mode: "new", presetTemplateId: template?.id, ...launch })}
              onTemplatesChanged={refreshTemplates}
              templates={templates}
              workspaceId={props.workspaceId}
            />
          ) : null}
          {tab === "sequences" && canReadSequences ? <EmailSequences accounts={accounts} canManage={canManageSequences} canSend={canSendSequences} templates={templates} workspaceId={props.workspaceId} /> : null}
          {tab === "reports" ? (
            <EmailReports
              loading={overviewLoading}
              onOpenCampaign={(campaignId) => setReportId(campaignId)}
              onPeriodChange={setPeriod}
              overview={overview}
              period={period}
            />
          ) : null}
          {tab === "settings" && !props.demo ? (
            <EmailSettings
              accounts={accounts}
              canManage={canManage}
              onAccountsChanged={async () => { const result = await emailApi.accounts(props.workspaceId); setAccounts(result.accounts ?? []); }}
              onRunJobs={runJobs}
              onOpenEmailAccounts={() => { window.location.href = `${window.location.origin}${window.location.pathname}?page=email-accounts`; }}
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
            <p>{text("Pending recipients and queued delivery jobs will be cancelled immediately. Recipients already sent cannot be recalled.", "Destinatários pendentes e envios na fila serão cancelados imediatamente. Destinatários já enviados não podem ser recuperados.")}</p>
          </div>
        ) : ""}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => cancelTarget && void cancelCampaign(cancelTarget)}
        open={Boolean(cancelTarget)}
        title={text("Cancel scheduled campaign?", "Cancelar campanha agendada?")}
        tone="danger"
      />
    </div>
  );
}

function resolvePeriod(period: OverviewPeriod): { from: Date; to: Date } {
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
