import { getLocale } from "@scalyns/sdk";
import { useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { crmText as text } from "../../use-crm-locale";
import { CampaignStatusBadge, EmptyPanel, formatDate, formatNumber, formatPercent, KpiCard, SectionCard } from "../email-marketing/shared";
import { smsLibraryTemplates } from "./library";
import type { SmsCampaign, SmsChannel, SmsOverview as SmsOverviewData, SmsSeriesPoint } from "./types";
import type { SmsWizardLaunch } from "./wizard";

export interface SmsPeriod {
  from?: string;
  preset: "7" | "30" | "90" | "custom";
  to?: string;
}

type SmsMetric = "sent" | "delivered" | "clicked" | "replied" | "failed";

const SUGGESTIONS_KEY = "scalyns.sms.suggestions.dismissed";

export function SmsOverview(props: {
  campaigns: SmsCampaign[];
  canManage: boolean;
  channels: SmsChannel[];
  loading: boolean;
  onNewCampaign: (launch?: SmsWizardLaunch) => void;
  onOpenCampaign: (campaignId: string) => void;
  onOpenIntegrations: () => void;
  onPeriodChange: (period: SmsPeriod) => void;
  onSeeAll: () => void;
  overview: SmsOverviewData | null;
  period: SmsPeriod;
}) {
  const [metrics, setMetrics] = useState<SmsMetric[]>(["sent", "delivered", "clicked", "replied"]);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(() => {
    try { return window.localStorage.getItem(SUGGESTIONS_KEY) === "1"; } catch { return false; }
  });
  const kpis = props.overview?.kpis;
  const previous = props.overview?.previous;
  const recent = props.overview?.recentCampaigns ?? props.campaigns.slice(0, 6);
  const locale: "en" | "pt" = typeof document !== "undefined" && document.documentElement.lang === "pt-BR" ? "pt" : "en";
  const suggestions = smsLibraryTemplates().filter((item) => ["winback", "reminder", "promo", "welcome"].includes(item.category));

  function dismissSuggestions() {
    setSuggestionsDismissed(true);
    try { window.localStorage.setItem(SUGGESTIONS_KEY, "1"); } catch { /* Optional */ }
  }

  function toggleMetric(metric: SmsMetric) {
    setMetrics((current) => current.includes(metric) ? current.filter((item) => item !== metric) : [...current, metric]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SmsPeriodSelector onChange={props.onPeriodChange} value={props.period} />
        {props.loading ? <span className="text-xs text-text-muted">{text("Loading...", "Carregando...")}</span> : null}
      </div>

      {props.campaigns.length === 0 ? (
        <SmsOnboarding canManage={props.canManage} hasChannel={props.channels.length > 0} onNewCampaign={() => props.onNewCampaign()} onOpenIntegrations={props.onOpenIntegrations} />
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard hint={delta(previous?.sent, kpis?.sent)} label={text("SMS sent", "SMS enviados")} value={formatNumber(kpis?.sent)} />
        <KpiCard hint={delta(previous?.deliveryRate, kpis?.deliveryRate)} label={text("Delivery rate", "Taxa de entrega")} tone="info" value={formatPercent(kpis?.deliveryRate)} />
        <KpiCard hint={delta(previous?.clickRate, kpis?.clickRate)} label={text("Click rate", "Taxa de cliques")} tone="success" value={formatPercent(kpis?.clickRate)} />
        <KpiCard hint={delta(previous?.replyRate, kpis?.replyRate)} label={text("Reply rate", "Taxa de resposta")} tone="warning" value={formatPercent(kpis?.replyRate)} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SmallMetric label={text("Delivered", "Entregues")} value={formatNumber(kpis?.delivered)} />
        <SmallMetric label={text("Failed", "Falhas")} value={formatNumber(kpis?.failed)} />
        <SmallMetric label={text("Opt-outs", "Descadastros")} value={formatNumber(kpis?.optedOut)} />
        <SmallMetric label={text("Pending", "Pendentes")} value={formatNumber(kpis?.pending)} />
      </div>

      <SectionCard
        actions={(
          <div className="flex flex-wrap gap-1.5">
            {(["sent", "delivered", "clicked", "replied", "failed"] as const).map((metric) => (
              <button
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${metrics.includes(metric) ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
                key={metric}
                type="button"
                onClick={() => toggleMetric(metric)}
              >
                {smsMetricLabel(metric)}
              </button>
            ))}
          </div>
        )}
        description={text("Sends, deliveries, clicks and replies recorded for campaigns created in the selected period.", "Envios, entregas, cliques e respostas registrados para campanhas criadas no período selecionado.")}
        title={text("Performance", "Desempenho")}
      >
        <SmsChart series={props.overview?.series ?? []} visibleMetrics={metrics} />
        <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Clicks are tracked through link redirects. Replies come from inbound messages matched to the campaign phone numbers.", "Cliques são rastreados por redirecionamento de links. Respostas vêm de mensagens recebidas associadas aos números da campanha.")}</p>
      </SectionCard>

      <SectionCard
        actions={<button className="text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onSeeAll}>{text("View all campaigns", "Ver todas as campanhas")}</button>}
        title={text("Recent campaigns", "Campanhas recentes")}
      >
        {recent.length === 0 ? (
          <EmptyPanel description={text("Your recent SMS campaigns will appear here.", "Suas campanhas SMS recentes aparecerão aqui.")} title={text("No campaigns yet", "Nenhuma campanha ainda")} />
        ) : (
          <div className="divide-y divide-surface-border">
            {recent.map((campaign) => {
              const sent = campaign.stats?.sent ?? 0;
              return (
                <button className="grid w-full grid-cols-2 items-center gap-2 py-3 text-left transition hover:bg-surface-panel-muted md:grid-cols-[minmax(0,1.6fr)_auto_auto_auto_auto]" key={campaign.id} type="button" onClick={() => props.onOpenCampaign(campaign.id)}>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-text-primary">{campaign.name}</div>
                    <div className="truncate text-xs text-text-muted">{campaign.body}</div>
                  </div>
                  <div className="hidden md:block"><CampaignStatusBadge status={campaign.status} /></div>
                  <div className="text-right text-xs text-text-muted md:text-left">{formatDate(campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt)}</div>
                  <div className="text-right text-xs text-text-muted">{formatNumber(campaign.stats?.total)} {text("recipients", "destinatários")}</div>
                  <div className="text-right text-xs text-text-muted">{formatNumber(campaign.stats?.clicked)} {text("clicks", "cliques")}</div>
                  <div className="text-right text-xs text-text-muted">{sent > 0 ? formatPercent(((campaign.stats?.replied ?? 0) / sent) * 100) : "—"} {text("replies", "respostas")}</div>
                </button>
              );
            })}
          </div>
        )}
      </SectionCard>

      {!suggestionsDismissed ? (
        <SectionCard
          actions={<button className="text-xs font-medium text-text-muted hover:text-text-primary" type="button" onClick={dismissSuggestions}>{text("Dismiss", "Dispensar")}</button>}
          description={text("Start from a goal with a ready-to-edit SMS template.", "Comece por um objetivo com um template SMS pronto para editar.")}
          title={text("Start with a campaign", "Comece com uma campanha")}
        >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {suggestions.map((preset) => (
              <button
                className="rounded-xl border border-surface-border bg-surface-canvas p-4 text-left transition hover:-translate-y-0.5 hover:border-surface-border-strong hover:shadow-sm"
                key={preset.key}
                type="button"
                disabled={!props.channels.length}
                onClick={() => props.onNewCampaign({ mode: "new", presetKey: preset.key })}
              >
                <div className="text-sm font-semibold text-text-primary">{locale === "pt" ? preset.name[1] : preset.name[0]}</div>
                <p className="mt-1 line-clamp-3 text-xs leading-5 text-text-muted">{locale === "pt" ? preset.body[1] : preset.body[0]}</p>
                <span className="mt-3 inline-block text-xs font-semibold text-brand">{text("Start", "Começar")} →</span>
              </button>
            ))}
          </div>
        </SectionCard>
      ) : null}
    </div>
  );
}

function SmsOnboarding(props: { canManage: boolean; hasChannel: boolean; onNewCampaign: () => void; onOpenIntegrations: () => void }) {
  return (
    <section className="rounded-2xl border border-surface-border bg-surface-panel p-6 shadow-sm">
      <h3 className="text-base font-semibold text-text-primary">{text("Get started with SMS Marketing", "Comece a utilizar SMS Marketing")}</h3>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <Step done={props.hasChannel} index={1} text={text("Connect Quo to load your SMS phone numbers.", "Conecte o Quo para carregar seus números de SMS.")} title={text("Connect a sender", "Conecte um remetente")}
          action={!props.hasChannel && props.canManage ? <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onOpenIntegrations}>{text("Open Integrations", "Abrir Integrações")}</button> : undefined} />
        <Step done={false} index={2} text={text("Use contacts, tags or pipeline filters to define the audience.", "Use contatos, tags ou filtros de pipeline para definir o público.")} title={text("Select your contacts", "Selecione seus contatos")} />
        <Step done={false} index={3} text={text("Pick a template, review and send.", "Escolha um template, revise e envie.")} title={text("Create your first campaign", "Crie sua primeira campanha")}
          action={props.canManage ? <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={props.onNewCampaign}>{text("Create first campaign", "Criar primeira campanha")}</button> : undefined} />
      </div>
    </section>
  );
}

function Step(props: { action?: React.ReactNode; done: boolean; index: number; text: string; title: string }) {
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

export function SmsChart(props: { series: SmsSeriesPoint[]; visibleMetrics: SmsMetric[] }) {
  const locale = getLocale();
  const labels: Record<SmsMetric, [string, string]> = { sent: ["Sent", "Enviados"], delivered: ["Delivered", "Entregues"], clicked: ["Clicked", "Cliques"], replied: ["Replied", "Respostas"], failed: ["Failed", "Falhas"] };
  const colors: Record<SmsMetric, string> = { sent: "#64748b", delivered: "#0ea5e9", clicked: "#00b989", replied: "#8062e8", failed: "#ef4444" };
  if (props.series.length === 0) {
    return <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-surface-border text-sm text-text-muted">{text("No performance data for this period yet.", "Ainda não há dados de desempenho neste período.")}</div>;
  }
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer height="100%" width="100%">
        <LineChart data={props.series} margin={{ bottom: 0, left: -8, right: 8, top: 8 }}>
          <CartesianGrid stroke="var(--scalyns-surface-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis axisLine={false} dataKey="date" fontSize={11} stroke="var(--scalyns-text-subtle)" tickFormatter={shortDay} tickLine={false} />
          <YAxis allowDecimals={false} axisLine={false} fontSize={11} stroke="var(--scalyns-text-subtle)" tickLine={false} width={40} />
          <Tooltip contentStyle={{ background: "var(--scalyns-surface-panel)", border: "1px solid var(--scalyns-surface-border)", borderRadius: 12, color: "var(--scalyns-text-primary)", fontSize: 12 }} labelFormatter={(value) => shortDay(String(value))} />
          <Legend formatter={(value) => <span className="text-xs text-text-muted">{labels[String(value) as SmsMetric] ? labels[String(value) as SmsMetric][locale === "pt-BR" ? 1 : 0] : String(value)}</span>} iconType="circle" iconSize={8} />
          {props.visibleMetrics.map((metric) => (
            <Line dataKey={metric} dot={false} key={metric} name={labels[metric][locale === "pt-BR" ? 1 : 0]} stroke={colors[metric]} strokeWidth={2.2} type="monotone" />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SmsPeriodSelector(props: { onChange: (period: SmsPeriod) => void; value: SmsPeriod }) {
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

function SmallMetric(props: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-surface-border bg-surface-canvas px-4 py-3">
      <div className="text-[11px] font-medium text-text-muted">{props.label}</div>
      <div className="mt-0.5 text-lg font-semibold text-text-primary">{props.value}</div>
    </div>
  );
}

function smsMetricLabel(metric: SmsMetric) {
  return metric === "sent" ? text("Sent", "Enviados") : metric === "delivered" ? text("Delivered", "Entregues") : metric === "clicked" ? text("Clicked", "Cliques") : metric === "replied" ? text("Replied", "Respostas") : text("Failed", "Falhas");
}

function shortDay(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(getLocale() === "pt-BR" ? "pt-BR" : "en-US", { day: "2-digit", month: "short" });
}

function delta(previous: number | undefined, current: number | undefined) {
  if (!previous || previous <= 0 || current === undefined) return undefined;
  const change = ((current - previous) / previous) * 100;
  if (!Number.isFinite(change)) return undefined;
  return `${change > 0 ? "+" : ""}${change.toFixed(1)}% ${text("vs previous period", "vs período anterior")}`;
}

