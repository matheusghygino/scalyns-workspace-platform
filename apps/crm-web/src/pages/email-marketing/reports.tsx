import { t } from "@scalyns/sdk";

import { crmText as text } from "../../use-crm-locale";
import { PeriodSelector, type OverviewPeriod } from "./overview";
import { CampaignStatusBadge, EmptyPanel, formatNumber, formatPercent, KpiCard, PerformanceChart, SectionCard } from "./shared";
import type { MarketingOverview } from "./types";

export function EmailReports(props: {
  loading: boolean;
  onOpenCampaign: (campaignId: string) => void;
  onPeriodChange: (period: OverviewPeriod) => void;
  overview: MarketingOverview | null;
  period: OverviewPeriod;
}) {
  const kpis = props.overview?.kpis;
  const campaigns = (props.overview?.recentCampaigns ?? []).slice().sort((a, b) => (b.stats?.sent ?? 0) - (a.stats?.sent ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodSelector onChange={props.onPeriodChange} value={props.period} />
        {props.loading ? <span className="text-xs text-text-muted">{t("common.loading")}</span> : null}
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label={text("Emails sent", "E-mails enviados")} value={formatNumber(kpis?.sent)} />
        <KpiCard hint={formatPercent(kpis?.deliveredRate)} label={text("Delivered", "Entregues")} tone="info" value={formatNumber(kpis?.delivered)} />
        <KpiCard hint={formatPercent(kpis?.openRate)} label={text("Opened (unique)", "Aberturas únicas")} tone="warning" value={formatNumber(kpis?.opened)} />
        <KpiCard hint={formatPercent(kpis?.clickRate)} label={text("Clicked (unique)", "Cliques únicos")} tone="success" value={formatNumber(kpis?.clicked)} />
      </div>

      <SectionCard description={text("Aggregated performance for campaigns created in the selected period.", "Desempenho agregado das campanhas criadas no período selecionado.")} title={text("Delivery, opens and clicks", "Entregas, aberturas e cliques")}>
        <PerformanceChart series={props.overview?.series ?? []} visibleMetrics={["sent", "delivered", "opened", "clicked"]} />
      </SectionCard>

      <SectionCard description={text("Unique clicks per link across all campaigns in the period.", "Cliques únicos por link em todas as campanhas do período.")} title={text("Top links", "Principais links")}>
        {(props.overview?.links.length ?? 0) === 0 ? (
          <p className="text-sm text-text-muted">{text("No link clicks recorded in this period.", "Nenhum clique em link registrado neste período.")}</p>
        ) : (
          <div className="space-y-2">
            {props.overview?.links.slice(0, 10).map((link) => {
              const max = props.overview?.links[0]?.clicks || 1;
              return (
                <div className="flex items-center gap-3" key={link.url}>
                  <a className="min-w-0 flex-1 truncate text-xs text-text-primary hover:underline" href={link.url} rel="noopener noreferrer" target="_blank">{link.url}</a>
                  <div className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-surface-panel-muted sm:block"><div className="h-full rounded-full bg-brand" style={{ width: `${(link.clicks / max) * 100}%` }} /></div>
                  <span className="w-20 text-right text-xs text-text-muted">{formatNumber(link.clicks)} ({formatNumber(link.uniqueClicks)})</span>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <SectionCard title={text("Campaign reports", "Relatórios de campanhas")}>
        {campaigns.length === 0 ? (
          <EmptyPanel description={text("Campaigns created in this period will show their results here.", "Campanhas criadas neste período mostrarão os resultados aqui.")} title={text("No campaigns in this period", "Nenhuma campanha neste período")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-text-muted">
                <tr>
                  <th className="py-2 pr-3 font-semibold">{text("Campaign", "Campanha")}</th>
                  <th className="px-3 py-2 font-semibold">{text("Status", "Status")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{text("Sent", "Enviados")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{text("Opens", "Aberturas")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{text("Clicks", "Cliques")}</th>
                  <th className="px-3 py-2 text-right font-semibold">{text("Bounces", "Bounces")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {campaigns.map((campaign) => {
                  const sent = campaign.stats?.sent ?? 0;
                  const open = sent > 0 ? ((campaign.stats?.opened ?? 0) / sent) * 100 : 0;
                  const click = sent > 0 ? ((campaign.stats?.clicked ?? 0) / sent) * 100 : 0;
                  return (
                    <tr key={campaign.id}>
                      <td className="max-w-[280px] py-2 pr-3">
                        <button className="truncate text-sm font-medium text-text-primary hover:text-brand" type="button" onClick={() => props.onOpenCampaign(campaign.id)}>{campaign.name}</button>
                        <div className="truncate text-xs text-text-muted">{campaign.subject}</div>
                      </td>
                      <td className="px-3 py-2"><CampaignStatusBadge status={campaign.status} /></td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(sent)}</td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.opened)} ({formatPercent(open)})</td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.clicked)} ({formatPercent(click)})</td>
                      <td className="px-3 py-2 text-right text-xs text-text-muted">{formatNumber(campaign.stats?.bounced)}</td>
                      <td className="px-3 py-2 text-right"><button className="text-xs font-semibold text-brand hover:underline" type="button" onClick={() => props.onOpenCampaign(campaign.id)}>{text("Open", "Abrir")}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[11px] leading-5 text-text-subtle">{text("Metrics come from delivery events and tracking redirects. Accepted for processing is not the same as delivered. Opens/clicks may be undercounted by privacy protection.", "As métricas vêm de eventos de entrega e redirecionamentos de rastreamento. Aceito para processamento não é o mesmo que entregue. Aberturas/cliques podem ser subestimados por proteções de privacidade.")}</p>
      </SectionCard>
    </div>
  );
}
