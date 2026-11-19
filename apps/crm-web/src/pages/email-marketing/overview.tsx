import { t } from "@scalyns/sdk";
import { useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { CampaignStatusBadge, EmptyPanel, formatDate, formatNumber, formatPercent, KpiCard, PerformanceChart, SectionCard } from "./shared";
import type { EmailAccount, EmailCampaign, MarketingOverview } from "./types";
import type { WizardLaunch } from "./wizard";

export interface OverviewPeriod {
  from?: string;
  preset: "7" | "30" | "90" | "custom";
  to?: string;
}

type ChartMetric = "sent" | "delivered" | "opened" | "clicked";

const SUGGESTIONS_KEY = "scalyns.email.suggestions.dismissed";

export function EmailOverview(props: {
  campaigns: EmailCampaign[];
  canManage: boolean;
  loading: boolean;
  marketingAccounts: EmailAccount[];
  onNewCampaign: (launch?: WizardLaunch) => void;
  onOpenCampaign: (campaignId: string) => void;
  onOpenSettings: () => void;
  onPeriodChange: (period: OverviewPeriod) => void;
  onSeeAll: () => void;
  overview: MarketingOverview | null;
  period: OverviewPeriod;
}) {
  const [metrics, setMetrics] = useState<ChartMetric[]>(["sent", "delivered", "opened", "clicked"]);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(() => {
    try { return window.localStorage.getItem(SUGGESTIONS_KEY) === "1"; } catch { return false; }
  });

  const kpis = props.overview?.kpis;
  const previous = props.overview?.previous;
  const series = props.overview?.series ?? [];
  const recent = props.overview?.recentCampaigns ?? props.campaigns.slice(0, 6);

  function dismissSuggestions() {
    setSuggestionsDismissed(true);
    try { window.localStorage.setItem(SUGGESTIONS_KEY, "1"); } catch { /* Optional */ }
  }

  function toggleMetric(metric: ChartMetric) {
    setMetrics((current) => current.includes(metric) ? current.filter((item) => item !== metric) : [...current, metric]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodSelector onChange={props.onPeriodChange} value={props.period} />
        {props.loading ? <span className="text-xs text-text-muted">{t("common.loading")}</span> : null}
      </div>

      {props.campaigns.length === 0 ? (
        <Onboarding canManage={props.canManage} hasSender={props.marketingAccounts.length > 0} onNewCampaign={() => props.onNewCampaign()} onOpenSettings={props.onOpenSettings} />
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard hint={delta(previous?.sent, kpis?.sent)} label={text("Emails sent", "E-mails enviados")} value={formatNumber(kpis?.sent)} />
        <KpiCard hint={delta(previous?.deliveredRate, kpis?.deliveredRate, true)} label={text("Delivery rate", "Taxa de entrega")} tone="info" value={formatPercent(kpis?.deliveredRate)} />
        <KpiCard hint={delta(previous?.openRate, kpis?.openRate, true)} label={text("Open rate", "Taxa de abertura")} tone="warning" value={formatPercent(kpis?.openRate)} />
        <KpiCard hint={delta(previous?.clickRate, kpis?.clickRate, true)} label={text("Click rate", "Taxa de cliques")} tone="success" value={formatPercent(kpis?.clickRate)} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SmallMetric label={text("Delivered", "Entregues")} value={formatNumber(kpis?.delivered)} />
        <SmallMetric label={text("Bounces", "Bounces")} value={formatNumber(kpis?.bounced)} />
        <SmallMetric label={text("Unsubscribes", "Descadastros")} value={formatNumber(kpis?.unsubscribed)} />
        <SmallMetric label={text("Failures", "Falhas")} value={formatNumber(kpis?.failed)} />
      </div>

      <SectionCard
        actions={(
          <div className="flex flex-wrap gap-1.5">
            {(["sent", "delivered", "opened", "clicked"] as const).map((metric) => (
              <button
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${metrics.includes(metric) ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
                key={metric}
                type="button"
                onClick={() => toggleMetric(metric)}
              >
                {metricLabel(metric)}
              </button>
            ))}
          </div>
        )}
        description={text("Deliveries, opens and clicks recorded for campaigns created in the selected period.", "Entregas, aberturas e cliques registrados para campanhas criadas no período selecionado.")}
        title={text("Performance", "Desempenho")}
      >
        <PerformanceChart series={series} visibleMetrics={metrics} />
        <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Opens and clicks are measured by tracking pixels and link redirects; privacy tools and image blocking can undercount them.", "Aberturas e cliques são medidos por pixel de rastreamento e redirecionamento de links; ferramentas de privacidade e bloqueio de imagens podem subestimar os números.")}</p>
      </SectionCard>

      <SectionCard
        actions={<button className="text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onSeeAll}>{text("View all campaigns", "Ver todas as campanhas")}</button>}
        title={text("Recent campaigns", "Campanhas recentes")}
      >
        {recent.length === 0 ? (
          <EmptyPanel description={text("Your recent campaigns will appear here once you create one.", "Suas campanhas recentes aparecerão aqui assim que você criar uma.")} title={text("No campaigns yet", "Nenhuma campanha ainda")} />
        ) : (
          <div className="divide-y divide-surface-border">
            {recent.map((campaign) => (
              <button className="grid w-full grid-cols-2 items-center gap-2 py-3 text-left transition hover:bg-surface-panel-muted md:grid-cols-[minmax(0,1.6fr)_auto_auto_auto_auto]" key={campaign.id} type="button" onClick={() => props.onOpenCampaign(campaign.id)}>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-text-primary">{campaign.name}</div>
                  <div className="truncate text-xs text-text-muted">{campaign.subject}</div>
                </div>
                <div className="hidden md:block"><CampaignStatusBadge status={campaign.status} /></div>
                <div className="text-right text-xs text-text-muted md:text-left">{formatDate(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</div>
                <div className="text-right text-xs text-text-muted">{formatNumber(campaign.stats?.total)} {text("recipients", "destinatários")}</div>
                <div className="text-right text-xs text-text-muted">{formatPercent(openRate(campaign))} {text("open", "abertura")}</div>
                <div className="text-right text-xs text-text-muted">{formatPercent(clickRate(campaign))} {text("clicks", "cliques")}</div>
              </button>
            ))}
          </div>
        )}
      </SectionCard>

      {!suggestionsDismissed ? (
        <SectionCard
          actions={<button className="text-xs font-medium text-text-muted hover:text-text-primary" type="button" onClick={dismissSuggestions}>{text("Dismiss", "Dispensar")}</button>}
          description={text("Start from a goal and we pre-load a matching template.", "Comece por um objetivo e carregamos um template correspondente.")}
          title={text("Start with a campaign", "Comece com uma campanha")}
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Suggestion
              description={text("Reactivate contacts that have not bought or booked in a while.", "Reative contatos que não compram ou agendam há algum tempo.")}
              onClick={() => props.onNewCampaign({ mode: "new", presetKey: "winback" })}
              title={text("Win back old customers", "Recuperar clientes antigos")}
            />
            <Suggestion
              description={text("Resume conversations with leads that went quiet.", "Retome o contato com oportunidades que perderam engajamento.")}
              onClick={() => props.onNewCampaign({ mode: "new", presetKey: "followup" })}
              title={text("Re-engage leads", "Reengajar leads")}
            />
            <Suggestion
              description={text("Present a promotion to a selected audience.", "Apresente uma promoção aos clientes selecionados.")}
              onClick={() => props.onNewCampaign({ mode: "new", presetKey: "promo" })}
              title={text("Share an offer", "Divulgar uma oferta")}
            />
            <Suggestion
              description={text("Share news and content with your audience.", "Compartilhe novidades e conteúdos com sua audiência.")}
              onClick={() => props.onNewCampaign({ mode: "new", presetKey: "newsletter" })}
              title={text("Send a newsletter", "Enviar uma newsletter")}
            />
          </div>
        </SectionCard>
      ) : null}
    </div>
  );
}

function Onboarding(props: { canManage: boolean; hasSender: boolean; onNewCampaign: () => void; onOpenSettings: () => void }) {
  return (
    <section className="rounded-2xl border border-surface-border bg-surface-panel p-6 shadow-sm">
      <h3 className="text-base font-semibold text-text-primary">{text("Get started with Email Marketing", "Comece a utilizar Email Marketing")}</h3>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <OnboardingStep
          action={props.hasSender ? undefined : props.canManage ? (
            <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onOpenSettings}>{text("Configure sender", "Configurar remetente")}</button>
          ) : undefined}
          done={props.hasSender}
          index={1}
          text={text("Add a marketing sender identity for your organization.", "Cadastre uma identidade de envio de marketing para sua organização.")}
          title={text("Verify your sender", "Verifique seu remetente")}
        />
        <OnboardingStep
          done={false}
          index={2}
          text={text("Use your contacts, tags or pipeline filters to define the audience.", "Use seus contatos, tags ou filtros de pipeline para definir o público.")}
          title={text("Select your contacts", "Selecione seus contatos")}
        />
        <OnboardingStep
          action={props.canManage ? (
            <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onNewCampaign}>{text("Create first campaign", "Criar primeira campanha")}</button>
          ) : undefined}
          done={false}
          index={3}
          text={text("Pick a template, review the audience and send.", "Escolha um template, revise o público e envie.")}
          title={text("Create your first campaign", "Crie sua primeira campanha")}
        />
      </div>
    </section>
  );
}

function OnboardingStep(props: { action?: React.ReactNode; done: boolean; index: number; text: string; title: string }) {
  return (
    <div className={`rounded-xl border p-4 ${props.done ? "border-emerald-200 bg-success-soft" : "border-surface-border bg-surface-canvas"}`}>
      <div className="flex items-center gap-2">
        <span className={`flex size-6 items-center justify-center rounded-full text-xs font-semibold ${props.done ? "bg-success text-white" : "bg-surface-panel-muted text-text-muted"}`}>{props.done ? "✓" : props.index}</span>
        <span className="text-sm font-semibold text-text-primary">{props.title}</span>
      </div>
      <p className="mt-2 text-xs leading-5 text-text-muted">{props.text}</p>
      {props.action}
    </div>
  );
}

function Suggestion(props: { description: string; onClick: () => void; title: string }) {
  return (
    <button className="rounded-xl border border-surface-border bg-surface-canvas p-4 text-left transition hover:-translate-y-0.5 hover:border-surface-border-strong hover:shadow-sm" type="button" onClick={props.onClick}>
      <div className="text-sm font-semibold text-text-primary">{props.title}</div>
      <p className="mt-1 text-xs leading-5 text-text-muted">{props.description}</p>
      <span className="mt-3 inline-block text-xs font-semibold text-brand">{text("Start", "Começar")} →</span>
    </button>
  );
}

function SmallMetric(props: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-surface-border bg-surface-canvas px-4 py-3">
      <div className="text-[11px] font-medium text-text-muted">{props.label}</div>
      <div className="mt-0.5 text-lg font-semibold text-text-primary">{props.value}</div>
    </div>
  );
}

export function PeriodSelector(props: { onChange: (period: OverviewPeriod) => void; value: OverviewPeriod }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1 rounded-xl border border-surface-border bg-surface-panel p-1">
        {(["7", "30", "90", "custom"] as const).map((preset) => (
          <button
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${props.value.preset === preset ? "bg-action text-white" : "text-text-muted hover:text-text-primary"}`}
            key={preset}
            type="button"
            onClick={() => props.onChange(preset === "custom" ? { ...props.value, preset } : { preset })}
          >
            {preset === "custom" ? text("Custom", "Personalizado") : text(`Last ${preset} days`, `Últimos ${preset} dias`)}
          </button>
        ))}
      </div>
      {props.value.preset === "custom" ? (
        <div className="flex flex-wrap items-center gap-2">
          <input className="rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs text-text-primary" type="date" value={props.value.from ?? ""} onChange={(event) => props.onChange({ ...props.value, from: event.target.value })} />
          <span className="text-xs text-text-subtle">→</span>
          <input className="rounded-lg border border-surface-border bg-surface-panel px-2.5 py-1.5 text-xs text-text-primary" type="date" value={props.value.to ?? ""} onChange={(event) => props.onChange({ ...props.value, to: event.target.value })} />
        </div>
      ) : null}
    </div>
  );
}

function metricLabel(metric: ChartMetric) {
  return metric === "sent" ? text("Sent", "Enviados") : metric === "delivered" ? text("Delivered", "Entregues") : metric === "opened" ? text("Opened", "Aberturas") : text("Clicked", "Cliques");
}

function openRate(campaign: EmailCampaign) {
  const sent = campaign.stats?.sent ?? 0;
  return sent > 0 ? ((campaign.stats?.opened ?? 0) / sent) * 100 : 0;
}

function clickRate(campaign: EmailCampaign) {
  const sent = campaign.stats?.sent ?? 0;
  return sent > 0 ? ((campaign.stats?.clicked ?? 0) / sent) * 100 : 0;
}

function delta(previous: number | undefined, current: number | undefined, percent = false) {
  if (!previous || previous <= 0 || current === undefined) return undefined;
  const change = ((current - previous) / previous) * 100;
  if (!Number.isFinite(change)) return undefined;
  const prefix = change > 0 ? "+" : "";
  return `${prefix}${change.toFixed(1)}% ${text("vs previous period", "vs período anterior")}${percent ? "" : ""}`;
}

