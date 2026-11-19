import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { workspaces, type db } from "@scalyns/db";

import type { AnalyticsScope } from "../../shared/rbac/analytics-scope.js";
import { findMetric } from "../analytics/analytics.catalog.js";
import { runAnalyticsQuery } from "../analytics/analytics.query-engine.js";
import { loadAcquisitionModel } from "../acquisition/acquisition-cycle.service.js";
import { normalizeAnalyticsFilters } from "../analytics/analytics.period.js";
import { leadAnalyticsVisibilityWhere } from "../pipelines/pipeline.repository.js";
import { getMarketingOverview } from "../email/email.service.js";
import { getSmsMarketingOverview } from "../sms-marketing/sms-marketing.service.js";
import { getDashboardFilterOptions } from "./dashboard.repository.js";
import { getDashboardInsights } from "./dashboard.service.js";

export type ReportTemplateKey = "executive" | "marketing" | "operations" | "origins" | "sales" | "team";
export type ReportLocale = "en" | "pt";

type ReportActor = { canEdit: boolean; membershipId: string; permissions: string[]; scope: AnalyticsScope; userId: string; workspaceId: string };
type ReportFilters = { comparePeriod?: boolean; ownerMembershipId?: string; period?: { from?: string; to?: string; endExclusive?: boolean }; pipelineId?: string; source?: string; stageId?: string; tag?: string; timezone?: string };
type MetricFormat = "currency" | "decimal" | "number" | "percentage";

export interface ReportKpi {
  deltaPct?: number;
  format: MetricFormat;
  key: string;
  label: string;
  previous?: number;
  value: number;
}

export interface ReportColumn { format?: MetricFormat; key: string; label: string }

export interface ReportSection {
  columns?: ReportColumn[];
  id: string;
  kpis?: ReportKpi[];
  rows?: Array<Record<string, unknown>>;
  title: string;
  type: "kpis" | "series" | "table";
}

export interface ReportAttentionItem { key: string; label: string; severity: string; value: string }

export interface DashboardReportModel {
  attention: ReportAttentionItem[];
  definitions: Array<{ label: string; text: string }>;
  filters: Array<{ label: string; value: string }>;
  generatedAt: string;
  locale: ReportLocale;
  periodLabel: string;
  sections: ReportSection[];
  template: ReportTemplateKey;
  title: string;
  workspaceName: string;
}

const templateTitles: Record<ReportTemplateKey, { en: string; pt: string }> = {
  executive: { en: "Executive summary", pt: "Resumo executivo" },
  marketing: { en: "Marketing performance", pt: "Desempenho de marketing" },
  operations: { en: "Operations and productivity", pt: "Operação e produtividade" },
  origins: { en: "Origins and acquisition", pt: "Origens e aquisição" },
  sales: { en: "Sales and conversion", pt: "Vendas e conversão" },
  team: { en: "Team performance", pt: "Desempenho da equipe" },
};

const metricDefinitions: Record<string, { en: string; pt: string }> = {
  total_leads: { en: "Unique customer acquisition cycles by the original request date. A new request after more than 90 days without service is a reactivation. Duplicate cards, recurring requests and imports without historical dates are excluded.", pt: "Ciclos únicos de aquisição por cliente, pela data original da solicitação. Nova solicitação após mais de 90 dias sem serviço é uma reativação. Cards duplicados, pedidos recorrentes e importações sem data histórica são excluídos." },
  won_leads: { en: "Acquisition cycles whose first completed cleaning occurred in the period. Moving a card to Won or booking a service does not establish a win.", pt: "Ciclos de aquisição cuja primeira limpeza realizada ocorreu no período. Mover um card para Won ou agendar um serviço não estabelece um ganho." },
  lost_leads: { en: "Acquisition cycles without a completed first cleaning, lost in the period.", pt: "Ciclos de aquisição sem primeira limpeza realizada, perdidos no período." },
  win_rate: { en: "First-cleaning wins divided by wins plus losses recorded in the period; not the conversion rate of requests received in the same period.", pt: "Ganhos pela primeira limpeza divididos por ganhos mais perdas registrados no período; não é a conversão da coorte de solicitações recebidas no mesmo período." },
  won_revenue: { en: "Known commercial values of cycles reaching their first cleaning, separated by currency. Reactivations use their own confirmed service value; the previous sale is never reused.", pt: "Valores comerciais conhecidos dos ciclos que chegaram à primeira limpeza, separados por moeda. Reativações usam o valor confirmado do próprio serviço; a venda anterior não é reutilizada." },
  average_ticket: { en: "Average known value of acquisition cycles reaching their first cleaning, separated by currency. Unknown values are excluded.", pt: "Valor médio conhecido dos ciclos de aquisição que chegaram à primeira limpeza, separado por moeda. Valores desconhecidos são excluídos." },
  open_pipeline_value: { en: "Current commercial value of open deals (current stock, not period-scoped).", pt: "Valor comercial atual dos negócios abertos (saldo atual, sem recorte de período)." },
  average_sales_cycle_days: { en: "Average elapsed days from the original request to the cycle's first completed cleaning, for first cleanings in the period.", pt: "Média de dias entre a solicitação original e a primeira limpeza realizada do ciclo, para primeiras limpezas no período." },
  stale_open_leads: { en: "Open leads without any update for 14 days or more (current stock).", pt: "Leads abertos sem atualização há 14 dias ou mais (saldo atual)." },
  overdue_activities: { en: "Activities not completed whose due date is in the past (current stock).", pt: "Atividades não concluídas com vencimento no passado (saldo atual)." },
  completed_activities: { en: "Activities completed inside the selected period (completion date).", pt: "Atividades concluídas dentro do período selecionado (data de conclusão)." },
  leads_by_source: { en: "Unique acquisition cycles starting in the period, grouped by source. Imported source arrivals are separate and can include recurring customers.", pt: "Ciclos únicos de aquisição iniciados no período, agrupados por origem. Chegadas importadas da fonte são contadas separadamente e podem incluir clientes recorrentes." },
  source_win_rates: { en: "Win rate by source considering deals closed in the period. Small samples are informational only.", pt: "Taxa de ganho por origem considerando negócios encerrados no período. Amostras pequenas são apenas informativas." },
  leads_by_stage: { en: "Current distribution of open and closed leads across pipeline stages.", pt: "Distribuição atual dos leads abertos e encerrados entre as etapas do pipeline." },
  lost_reasons: { en: "Lost deals in the period grouped by the recorded lost reason.", pt: "Negócios perdidos no período agrupados pelo motivo de perda registrado." },
};

export async function buildDashboardReport(database: typeof db, actor: ReportActor, template: ReportTemplateKey, rawFilters: ReportFilters & { locale?: ReportLocale }): Promise<DashboardReportModel> {
  const locale: ReportLocale = rawFilters.locale ?? "en";
  const filters = normalizeFilters(rawFilters);
  const generatedAt = new Date().toISOString();
  const [workspaceRow] = await database.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, actor.workspaceId)).limit(1);
  const options = await getDashboardFilterOptions(database, actor.workspaceId, actor.membershipId);
  const cycleModel = await loadAcquisitionModel(database, actor.workspaceId, await leadAnalyticsVisibilityWhere(database, actor.workspaceId, actor.membershipId), { timezone: typeof filters.timezone === "string" ? filters.timezone : undefined, includeUnmatched: actor.scope === "workspace" });
  const queryMetric = async (dataset: string, metricKey: string, config: { dimensions?: string[]; limit?: number; timeGrain?: "day" | "month" | "week" } = {}) => runAnalyticsQuery(database, {
    comparePeriod: filters.comparePeriod === true,
    dataset,
    dimensions: config.dimensions ?? [],
    filters,
    limit: config.limit ?? 100,
    metrics: [metricKey],
    timeGrain: config.timeGrain ?? "month",
  }, actor, { cycleModel });
  const kpi = async (dataset: string, metricKey: string): Promise<ReportKpi[]> => {
    const result = await queryMetric(dataset, metricKey);
    const metric = findMetric(dataset, metricKey);
    const format = (metric?.format ?? "number") as MetricFormat;
    const previousRows = ((result.meta.comparison as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? []);
    if (format === "currency") {
      return result.rows.map((row) => {
        const currency = String(row.label ?? "");
        const previous = previousRows.find((candidate) => candidate.label === row.label);
        return buildKpi(`${metricKey}:${currency}`, `${localizedMetric(dataset, metricKey, locale)} (${currency})`, Number(row.value ?? 0), previous ? Number(previous.value ?? 0) : undefined, format);
      });
    }
    const row = result.rows[0];
    const previous = previousRows[0];
    return [buildKpi(metricKey, localizedMetric(dataset, metricKey, locale), Number(row?.value ?? 0), previous ? Number(previous.value ?? 0) : undefined, format)];
  };
  const series = async (id: string, title: string, definitions: Array<{ key: string; metricKey: string; dataset: string }>): Promise<ReportSection> => {
    const merged = new Map<string, Record<string, unknown>>();
    for (const definition of definitions) {
      const result = await queryMetric(definition.dataset, definition.metricKey);
      for (const row of result.rows) {
        const label = String(row.label ?? "");
        if (!label) continue;
        const entry = merged.get(label) ?? { label };
        entry[definition.key] = Number(row.value ?? 0);
        merged.set(label, entry);
      }
    }
    return {
      columns: [{ key: "label", label: text(locale, "Period", "Período") }, ...definitions.map((definition) => ({ format: metricFormat(definition.dataset, definition.metricKey), key: definition.key, label: localizedMetric(definition.dataset, definition.metricKey, locale) }))],
      id,
      rows: Array.from(merged.values()).sort((a, b) => String(a.label).localeCompare(String(b.label))),
      title,
      type: "series",
    };
  };
  const table = (id: string, title: string, columns: ReportColumn[], rows: Array<Record<string, unknown>>): ReportSection => ({ columns, id, rows, title, type: "table" });
  const sections: ReportSection[] = [];
  const usedMetrics: Array<{ dataset: string; metricKey: string }> = [];
  const useKpis = async (definitions: Array<{ dataset: string; metricKey: string }>) => {
    const resolved: ReportKpi[] = [];
    for (const definition of definitions) {
      resolved.push(...await kpi(definition.dataset, definition.metricKey));
      usedMetrics.push(definition);
    }
    sections.push({ id: "kpis", kpis: resolved, title: text(locale, "Key indicators", "Indicadores principais"), type: "kpis" });
  };
  const salesKpis = [
    { dataset: "sales_overview", metricKey: "total_leads" },
    { dataset: "sales_overview", metricKey: "won_leads" },
    { dataset: "sales_overview", metricKey: "lost_leads" },
    { dataset: "sales_overview", metricKey: "win_rate" },
    { dataset: "sales_overview", metricKey: "won_revenue" },
    { dataset: "sales_overview", metricKey: "open_pipeline_value" },
    { dataset: "sales_overview", metricKey: "average_ticket" },
    { dataset: "sales_overview", metricKey: "average_sales_cycle_days" },
  ];
  const operationsKpis = [
    { dataset: "activities_summary", metricKey: "overdue_activities" },
    { dataset: "activities_summary", metricKey: "completed_activities" },
    { dataset: "sales_overview", metricKey: "open_leads" },
    { dataset: "sales_overview", metricKey: "stale_open_leads" },
  ];

  if (template === "executive" || template === "sales") {
    await useKpis(template === "executive" ? salesKpis.slice(0, 6) : salesKpis);
    const created = await queryMetric("pipeline_performance", "leads_created_over_time");
    const wonLost = await queryMetric("pipeline_performance", "won_lost_by_period");
    const merged = new Map<string, Record<string, unknown>>();
    for (const row of created.rows) merged.set(String(row.label), { created: Number(row.value ?? 0), label: row.label });
    for (const row of wonLost.rows) {
      const entry = merged.get(String(row.label)) ?? { label: row.label };
      entry[String(row.status) === "won" ? "won" : "lost"] = Number(row.value ?? 0);
      merged.set(String(row.label), entry);
    }
    sections.push({
      columns: [
        { key: "label", label: text(locale, "Period", "Período") },
        { format: "number", key: "created", label: text(locale, "Created", "Criados") },
        { format: "number", key: "won", label: text(locale, "Won", "Ganhos") },
        { format: "number", key: "lost", label: text(locale, "Lost", "Perdidos") },
      ],
      id: "evolution",
      rows: Array.from(merged.values()).sort((a, b) => String(a.label).localeCompare(String(b.label))),
      title: text(locale, "Created, won and lost", "Criados, ganhos e perdidos"),
      type: "series",
    });
    usedMetrics.push({ dataset: "pipeline_performance", metricKey: "leads_created_over_time" }, { dataset: "pipeline_performance", metricKey: "won_lost_by_period" });
  }
  if (template === "executive" || template === "sales" || template === "origins") {
    const sourceRows = await queryMetric("lead_sources", "leads_by_source");
    const winRateRows = await queryMetric("pipeline_performance", "source_win_rates");
    const merged = new Map<string, Record<string, unknown>>();
    for (const row of sourceRows.rows) merged.set(String(row.label), { label: row.label, leads: Number(row.value ?? 0) });
    for (const row of winRateRows.rows) {
      const entry = merged.get(String(row.label)) ?? { label: row.label, leads: 0 };
      entry.closed = Number(row.closed ?? 0);
      entry.won = Number(row.won ?? 0);
      entry.winRate = Number(row.value ?? 0);
      merged.set(String(row.label), entry);
    }
    sections.push(table("sources", text(locale, "Acquisition by source", "Aquisição por origem"), [
      { key: "label", label: text(locale, "Source", "Origem") },
      { format: "number", key: "leads", label: text(locale, "New leads", "Novos leads") },
      { format: "number", key: "closed", label: text(locale, "Closed", "Encerrados") },
      { format: "number", key: "won", label: text(locale, "Won", "Ganhos") },
      { format: "percentage", key: "winRate", label: text(locale, "Win rate", "Taxa de ganho") },
    ], Array.from(merged.values()).sort((a, b) => Number(b.leads ?? 0) - Number(a.leads ?? 0))));
    usedMetrics.push({ dataset: "lead_sources", metricKey: "leads_by_source" }, { dataset: "pipeline_performance", metricKey: "source_win_rates" });
  }
  if (template === "executive" || template === "sales" || template === "team") {
    const leadsByOwner = await queryMetric("pipeline_performance", "leads_by_owner");
    const wonByOwner = await queryMetric("pipeline_performance", "won_leads_by_owner");
    const valueByOwner = await queryMetric("pipeline_performance", "won_value_by_owner");
    const merged = new Map<string, Record<string, unknown>>();
    const entryFor = (label: string) => { const entry = merged.get(label) ?? { label, leads: 0, won: 0, value: "", currency: "" }; merged.set(label, entry); return entry; };
    for (const row of leadsByOwner.rows) entryFor(String(row.label)).leads = Number(row.value ?? 0);
    for (const row of wonByOwner.rows) entryFor(String(row.label)).won = Number(row.value ?? 0);
    for (const row of valueByOwner.rows) {
      const entry = entryFor(String(row.label));
      const currency = String(row.currency ?? "");
      entry.value = entry.value ? `${entry.value} · ${formatNumber(Number(row.value ?? 0), locale)} ${currency}` : `${formatNumber(Number(row.value ?? 0), locale)} ${currency}`;
    }
    sections.push(table("owners", text(locale, "Performance by owner", "Desempenho por responsável"), [
      { key: "label", label: text(locale, "Owner", "Responsável") },
      { format: "number", key: "leads", label: text(locale, "New leads", "Novos leads") },
      { format: "number", key: "won", label: text(locale, "Won", "Ganhos") },
      { key: "value", label: text(locale, "Won value", "Valor ganho") },
    ], Array.from(merged.values()).sort((a, b) => Number(b.won ?? 0) - Number(a.won ?? 0))));
    usedMetrics.push({ dataset: "pipeline_performance", metricKey: "leads_by_owner" }, { dataset: "pipeline_performance", metricKey: "won_leads_by_owner" }, { dataset: "pipeline_performance", metricKey: "won_value_by_owner" });
  }
  if (template === "sales") {
    const stages = await queryMetric("pipeline_performance", "leads_by_stage");
    sections.push(table("stages", text(locale, "Current leads by stage", "Leads atuais por etapa"), [
      { key: "label", label: text(locale, "Stage", "Etapa") },
      { format: "number", key: "value", label: text(locale, "Leads", "Leads") },
    ], stages.rows));
    const lostReasons = await queryMetric("pipeline_performance", "lost_reasons");
    sections.push(table("lost-reasons", text(locale, "Lost reasons", "Motivos de perda"), [
      { key: "label", label: text(locale, "Reason", "Motivo") },
      { format: "number", key: "value", label: text(locale, "Lost deals", "Negócios perdidos") },
    ], lostReasons.rows));
    usedMetrics.push({ dataset: "pipeline_performance", metricKey: "leads_by_stage" }, { dataset: "pipeline_performance", metricKey: "lost_reasons" });
  }
  if (template === "origins") {
    await useKpis([{ dataset: "sales_overview", metricKey: "total_leads" }, { dataset: "sales_overview", metricKey: "win_rate" }]);
  }
  if (template === "team") {
    await useKpis([{ dataset: "sales_overview", metricKey: "won_leads" }, { dataset: "sales_overview", metricKey: "win_rate" }, { dataset: "sales_overview", metricKey: "won_revenue" }]);
  }
  if (template === "operations") {
    await useKpis(operationsKpis);
    sections.push(await series("completed", text(locale, "Completed activities", "Atividades concluídas"), [{ dataset: "activities_summary", key: "completed", metricKey: "activities_completed_over_time" }]));
    const byStatus = await queryMetric("activities_summary", "activities_by_status");
    sections.push(table("activities-status", text(locale, "Activities by status", "Atividades por status"), [{ key: "label", label: text(locale, "Status", "Status") }, { format: "number", key: "value", label: text(locale, "Activities", "Atividades") }], byStatus.rows));
    const byPriority = await queryMetric("activities_summary", "activities_by_priority");
    sections.push(table("activities-priority", text(locale, "Activities by priority", "Atividades por prioridade"), [{ key: "label", label: text(locale, "Priority", "Prioridade") }, { format: "number", key: "value", label: text(locale, "Activities", "Atividades") }], byPriority.rows));
    const byOwner = await queryMetric("activities_summary", "activities_by_owner");
    sections.push(table("activities-owner", text(locale, "Activities by owner", "Atividades por responsável"), [{ key: "label", label: text(locale, "Owner", "Responsável") }, { format: "number", key: "value", label: text(locale, "Activities", "Atividades") }], byOwner.rows));
    usedMetrics.push({ dataset: "activities_summary", metricKey: "activities_completed_over_time" }, { dataset: "activities_summary", metricKey: "activities_by_status" }, { dataset: "activities_summary", metricKey: "activities_by_priority" }, { dataset: "activities_summary", metricKey: "activities_by_owner" });
  }
  if (template === "marketing") {
    const canEmail = actor.permissions.includes("email.campaigns.read.workspace") || actor.permissions.includes("email.analytics.read.workspace");
    const canSms = actor.permissions.includes("sms.campaigns.read.workspace");
    const range = { from: new Date(filters.period!.from!), to: new Date(filters.period!.to!) };
    if (canEmail) {
      const email = await getMarketingOverview(database, actor.workspaceId, range);
      sections.push({ id: "email-kpis", kpis: [
        buildKpi("email_sent", text(locale, "Emails sent", "E-mails enviados"), email.kpis.sent, undefined, "number"),
        buildKpi("email_delivery", text(locale, "Email delivery rate", "Taxa de entrega de e-mail"), email.kpis.deliveredRate, undefined, "percentage"),
        buildKpi("email_open", text(locale, "Email open rate", "Taxa de abertura de e-mail"), email.kpis.openRate, undefined, "percentage"),
        buildKpi("email_click", text(locale, "Email click rate", "Taxa de cliques de e-mail"), email.kpis.clickRate, undefined, "percentage"),
      ], title: text(locale, "Email Marketing", "Email Marketing"), type: "kpis" });
      sections.push(table("email-campaigns", text(locale, "Email campaigns", "Campanhas de e-mail"), [
        { key: "name", label: text(locale, "Campaign", "Campanha") },
        { key: "status", label: text(locale, "Status", "Status") },
        { format: "number", key: "recipients", label: text(locale, "Recipients", "Destinatários") },
        { format: "number", key: "opened", label: text(locale, "Opened", "Aberturas") },
        { format: "number", key: "clicked", label: text(locale, "Clicked", "Cliques") },
      ], email.recentCampaigns.map((campaign) => ({ name: campaign.name, status: campaign.status, recipients: campaign.stats?.total ?? 0, opened: campaign.stats?.opened ?? 0, clicked: campaign.stats?.clicked ?? 0 }))));
    }
    if (canSms) {
      const sms = await getSmsMarketingOverview(database, actor.workspaceId, range);
      sections.push({ id: "sms-kpis", kpis: [
        buildKpi("sms_sent", text(locale, "SMS sent", "SMS enviados"), sms.kpis.sent, undefined, "number"),
        buildKpi("sms_delivery", text(locale, "SMS delivery rate", "Taxa de entrega de SMS"), sms.kpis.deliveryRate, undefined, "percentage"),
        buildKpi("sms_click", text(locale, "SMS click rate", "Taxa de cliques de SMS"), sms.kpis.clickRate, undefined, "percentage"),
        buildKpi("sms_reply", text(locale, "SMS reply rate", "Taxa de respostas de SMS"), sms.kpis.replyRate, undefined, "percentage"),
      ], title: text(locale, "SMS Marketing", "SMS Marketing"), type: "kpis" });
    }
    if (!canEmail && !canSms) sections.push({ columns: [{ key: "label", label: text(locale, "Note", "Aviso") }], id: "marketing-note", rows: [{ label: text(locale, "No marketing permission available for this user.", "Este usuário não possui permissão de marketing.") }], title: text(locale, "Marketing", "Marketing"), type: "table" });
  }

  const insights = template === "executive" || template === "sales" || template === "operations" ? await getDashboardInsights(database, actor, filters, cycleModel) : { items: [] };
  const attention = insights.items.map((item) => translateInsight(item, locale));
  if (attention.length) {
    sections.push(table("attention", text(locale, "Points of attention", "Pontos de atenção"), [
      { key: "label", label: text(locale, "Finding", "Observação") },
      { key: "value", label: text(locale, "Value", "Valor") },
    ], attention.map((item) => ({ label: item.label, value: item.value }))));
  }

  return {
    attention,
    definitions: Array.from(new Map(usedMetrics.map((metric) => {
      const definition = metricDefinitions[metric.metricKey];
      return [metric.metricKey, { label: localizedMetric(metric.dataset, metric.metricKey, locale), text: definition ? definition[locale] : "" }];
    })).values()).filter((definition) => definition.text),
    filters: buildFilterLabels(options, filters, locale),
    generatedAt,
    locale,
    periodLabel: `${formatDate(filters.period!.from!, locale, filters.timezone)} – ${formatDate(new Date(Date.parse(filters.period!.to!) - (filters.period!.endExclusive ? 1 : 0)).toISOString(), locale, filters.timezone)}`,
    sections,
    template,
    title: templateTitles[template][locale],
    workspaceName: workspaceRow?.name ?? "Workspace",
  };
}

export async function renderDashboardReportPdf(model: DashboardReportModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ bufferPages: true, margin: 40, size: "A4" });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      const width = doc.page.width - 80;
      doc.fillColor("#2563eb").font("Helvetica-Bold").fontSize(11).text("SCALYNS");
      doc.moveDown(0.4);
      doc.fillColor("#0f172a").fontSize(22).text(model.title);
      doc.fillColor("#475569").font("Helvetica").fontSize(11).text(model.workspaceName);
      doc.fontSize(9).fillColor("#64748b").text(`${model.periodLabel} · ${text(model.locale, "Generated", "Gerado")} ${formatDateTime(model.generatedAt, model.locale)}`);
      if (model.filters.length) doc.text(model.filters.map((filter) => `${filter.label}: ${filter.value}`).join("   ·   "), { width });
      doc.moveDown(0.8);
      drawRule(doc, width);
      for (const section of model.sections) {
        if (section.type === "kpis" && section.kpis) {
          ensureSpace(doc, 120);
          doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(13).text(section.title);
          doc.moveDown(0.4);
          const cardWidth = (width - 12) / 2;
          let y = doc.y;
          section.kpis.forEach((kpi, index) => {
            const x = 40 + (index % 2) * (cardWidth + 12);
            if (index % 2 === 0 && index > 0) y += 48;
            doc.roundedRect(x, y, cardWidth, 42, 6).fillAndStroke("#f8fafc", "#e2e8f0");
            doc.fillColor("#64748b").font("Helvetica").fontSize(8).text(kpi.label, x + 8, y + 7, { width: cardWidth - 16, lineBreak: false });
            doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(14).text(formatMetric(kpi.value, kpi.format), x + 8, y + 19, { width: cardWidth - 16, lineBreak: false });
            if (kpi.previous !== undefined && kpi.deltaPct !== undefined) doc.fillColor(kpi.deltaPct < 0 ? "#dc2626" : "#15803d").font("Helvetica").fontSize(7).text(`${kpi.deltaPct >= 0 ? "+" : ""}${kpi.deltaPct.toFixed(1)}% ${text(model.locale, "vs previous", "vs anterior")}`, x + 8, y + 31, { width: cardWidth - 16, lineBreak: false });
          });
          doc.y = y + 52;
        } else if (section.type === "series" && section.columns && section.rows) {
          ensureSpace(doc, 190);
          doc.moveDown(0.4);
          doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(13).text(section.title);
          doc.moveDown(0.3);
          drawSeriesChart(doc, width, section);
        } else if (section.columns && section.rows) {
          ensureSpace(doc, 60);
          doc.moveDown(0.4);
          doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(13).text(section.title);
          doc.moveDown(0.3);
          drawTable(doc, width, section, model.locale);
        }
      }
      if (model.definitions.length) {
        ensureSpace(doc, 80);
        doc.moveDown(0.6);
        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(13).text(text(model.locale, "Metric definitions", "Definições das métricas"));
        doc.moveDown(0.3);
        for (const definition of model.definitions) {
          doc.fillColor("#334155").font("Helvetica-Bold").fontSize(8).text(`${definition.label}: `, { continued: true });
          doc.font("Helvetica").fillColor("#64748b").text(definition.text);
          doc.moveDown(0.2);
        }
      }
      const range = doc.bufferedPageRange();
      for (let index = range.start; index < range.start + range.count; index += 1) {
        doc.switchToPage(index);
        doc.fillColor("#94a3b8").font("Helvetica").fontSize(7).text(`${text(model.locale, "Page", "Página")} ${index + 1} / ${range.count}`, 40, doc.page.height - 30, { align: "right", width });
      }
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

export async function renderDashboardReportXlsx(model: DashboardReportModel): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Scalyns";
  workbook.created = new Date(model.generatedAt);
  const summary = workbook.addWorksheet("Summary");
  summary.addRow(["Scalyns"]).font = { bold: true, size: 11, color: { argb: "FF2563EB" } };
  summary.addRow([model.title]).font = { bold: true, size: 18 };
  summary.addRow([model.workspaceName]);
  summary.addRow([model.periodLabel]);
  summary.addRow([`${text(model.locale, "Generated", "Gerado")}: ${formatDateTime(model.generatedAt, model.locale)}`]);
  summary.addRow([]);
  for (const filter of model.filters) summary.addRow([filter.label, filter.value]);
  summary.addRow([]);
  const kpiRows: Array<[string, number, number | undefined]> = [];
  for (const section of model.sections.filter((item) => item.type === "kpis")) {
    for (const kpi of section.kpis ?? []) kpiRows.push([kpi.label, kpi.value, kpi.previous]);
  }
  if (kpiRows.length) {
    const header = summary.addRow([text(model.locale, "Indicator", "Indicador"), text(model.locale, "Value", "Valor"), text(model.locale, "Previous", "Anterior")]);
    header.font = { bold: true };
    for (const row of kpiRows) summary.addRow(row);
  }
  summary.getColumn(1).width = 40;
  summary.getColumn(2).width = 20;
  summary.getColumn(3).width = 20;
  for (const section of model.sections) {
    const sheet = workbook.addWorksheet(safeSheet(section.title, workbook));
    sheet.addRow([section.title]).font = { bold: true, size: 14 };
    sheet.addRow([]);
    if (section.type === "kpis") {
      sheet.addRow([text(model.locale, "Indicator", "Indicador"), text(model.locale, "Value", "Valor"), text(model.locale, "Previous", "Anterior"), text(model.locale, "Change %", "Variação %")]).font = { bold: true };
      for (const kpi of section.kpis ?? []) sheet.addRow([kpi.label, kpi.value, kpi.previous ?? "", kpi.deltaPct ?? ""]);
    } else {
      const columns = section.columns ?? [];
      sheet.addRow(columns.map((column) => column.label)).font = { bold: true };
      for (const row of section.rows ?? []) sheet.addRow(columns.map((column) => row[column.key] ?? ""));
      columns.forEach((column, index) => {
        const excelColumn = sheet.getColumn(index + 1);
        excelColumn.width = Math.max(14, Math.min(42, String(column.label).length + 6));
        if (column.format === "percentage") excelColumn.numFmt = "0.0%";
        if (column.format === "currency" || column.format === "decimal") excelColumn.numFmt = "#,##0.00";
      });
    }
    sheet.getColumn(1).width ??= 36;
  }
  if (model.definitions.length) {
    const sheet = workbook.addWorksheet("Definitions");
    sheet.addRow([text(model.locale, "Metric", "Métrica"), text(model.locale, "Definition", "Definição")]).font = { bold: true };
    for (const definition of model.definitions) sheet.addRow([definition.label, definition.text]);
    sheet.getColumn(1).width = 38;
    sheet.getColumn(2).width = 90;
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function buildKpi(key: string, label: string, value: number, previous: number | undefined, format: MetricFormat): ReportKpi {
  return { deltaPct: previous && previous !== 0 ? ((value - previous) / previous) * 100 : undefined, format, key, label, previous, value };
}

function normalizeFilters(filters: ReportFilters): Required<Pick<ReportFilters, "period">> & ReportFilters {
  filters = normalizeAnalyticsFilters(filters) as ReportFilters;
  const to = filters.period?.to ? new Date(filters.period.to) : new Date();
  const from = filters.period?.from ? new Date(filters.period.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { ...filters, period: { ...filters.period, from: from.toISOString(), to: to.toISOString() } };
}

function buildFilterLabels(options: Awaited<ReturnType<typeof getDashboardFilterOptions>>, filters: ReportFilters, locale: ReportLocale) {
  const labels: Array<{ label: string; value: string }> = [];
  labels.push({ label: text(locale, "Timezone", "Fuso horário"), value: filters.timezone ?? "America/New_York" });
  if (filters.pipelineId) labels.push({ label: text(locale, "Pipeline", "Pipeline"), value: options.pipelines.find((pipeline) => pipeline.id === filters.pipelineId)?.name ?? filters.pipelineId });
  if (filters.ownerMembershipId) {
    const owner = options.owners.find((item) => item.id === filters.ownerMembershipId);
    labels.push({ label: text(locale, "Owner", "Responsável"), value: owner?.name || owner?.email || filters.ownerMembershipId });
  }
  if (filters.source) labels.push({ label: text(locale, "Source", "Origem"), value: filters.source });
  if (filters.tag) labels.push({ label: text(locale, "Tag", "Tag"), value: filters.tag });
  return labels;
}

function localizedMetric(dataset: string, metricKey: string, locale: ReportLocale) {
  const metric = findMetric(dataset, metricKey);
  const labels: Record<string, { en: string; pt: string }> = {
    total_leads: { en: "New leads", pt: "Novos leads" },
    open_leads: { en: "Open leads", pt: "Leads abertos" },
    won_leads: { en: "Won leads", pt: "Leads ganhos" },
    lost_leads: { en: "Lost leads", pt: "Leads perdidos" },
    win_rate: { en: "Win rate", pt: "Taxa de ganho" },
    won_revenue: { en: "Won revenue", pt: "Valor ganho" },
    open_pipeline_value: { en: "Open pipeline value", pt: "Valor em aberto" },
    average_ticket: { en: "Average ticket", pt: "Ticket médio" },
    average_sales_cycle_days: { en: "Average sales cycle (days)", pt: "Ciclo médio de vendas (dias)" },
    stale_open_leads: { en: "Open leads without updates (14 days)", pt: "Leads abertos sem atualização (14 dias)" },
    overdue_activities: { en: "Overdue activities", pt: "Atividades em atraso" },
    completed_activities: { en: "Completed activities", pt: "Atividades concluídas" },
    leads_by_source: { en: "New leads by source", pt: "Novos leads por origem" },
    source_win_rates: { en: "Win rate by source", pt: "Taxa de ganho por origem" },
    leads_by_stage: { en: "Leads by stage", pt: "Leads por etapa" },
    lost_reasons: { en: "Lost reasons", pt: "Motivos de perda" },
    leads_by_owner: { en: "New leads by owner", pt: "Novos leads por responsável" },
    won_leads_by_owner: { en: "Won leads by owner", pt: "Leads ganhos por responsável" },
    won_value_by_owner: { en: "Won value by owner", pt: "Valor ganho por responsável" },
    won_lost_by_period: { en: "Won and lost", pt: "Ganhos e perdidos" },
    leads_created_over_time: { en: "Created", pt: "Criados" },
    activities_completed_over_time: { en: "Completed activities", pt: "Atividades concluídas" },
    activities_by_status: { en: "Activities by status", pt: "Atividades por status" },
    activities_by_priority: { en: "Activities by priority", pt: "Atividades por prioridade" },
    activities_by_owner: { en: "Activities by owner", pt: "Atividades por responsável" },
  };
  return labels[metricKey]?.[locale] ?? metric?.label ?? metricKey;
}

function metricFormat(dataset: string, metricKey: string): MetricFormat {
  return (findMetric(dataset, metricKey)?.format ?? "number") as MetricFormat;
}

function translateInsight(item: Record<string, unknown>, locale: ReportLocale): ReportAttentionItem {
  const key = String(item.key);
  const value = Number(item.value ?? 0);
  const label = text(locale, "Attention", "Atenção");
  if (key === "stale_leads") return { key, label: text(locale, "Open leads without updates for 14+ days", "Leads abertos sem atualização há 14+ dias"), severity: "warning", value: formatNumber(value, locale) };
  if (key === "overdue_activities") return { key, label: text(locale, "Overdue activities", "Atividades em atraso"), severity: "warning", value: formatNumber(value, locale) };
  if (key === "win_rate_down") return { key, label: text(locale, "Win rate dropped vs previous period", "Taxa de ganho caiu vs período anterior"), severity: "danger", value: `${formatMetric(Number(item.value), "percentage")} (${String(item.deltaPct).slice(0, 5)}%)` };
  if (key === "win_rate_up") return { key, label: text(locale, "Win rate improved vs previous period", "Taxa de ganho melhorou vs período anterior"), severity: "success", value: `${formatMetric(Number(item.value), "percentage")} (+${String(item.deltaPct).slice(0, 5)}%)` };
  if (key === "top_lost_reason") return { key, label: text(locale, "Main lost reason", "Principal motivo de perda"), severity: "info", value: `${String(item.label ?? "")} (${formatNumber(value, locale)})` };
  if (key === "low_conversion_source") return { key, label: text(locale, "Source with lowest conversion", "Origem com menor conversão"), severity: "warning", value: `${String(item.label ?? "")} (${formatMetric(Number(item.value), "percentage")})` };
  return { key, label, severity: String(item.severity ?? "info"), value: String(item.value ?? "") };
}

function drawRule(doc: PDFKit.PDFDocument, width: number) {
  doc.strokeColor("#e2e8f0").lineWidth(1).moveTo(40, doc.y).lineTo(40 + width, doc.y).stroke();
  doc.moveDown(0.6);
}

function ensureSpace(doc: PDFKit.PDFDocument, minimum: number) {
  if (doc.y + minimum > doc.page.height - 50) doc.addPage();
}

function drawTable(doc: PDFKit.PDFDocument, width: number, section: ReportSection, locale: ReportLocale) {
  const columns = section.columns ?? [];
  const rows = (section.rows ?? []).slice(0, 40);
  const weights = columns.map((column) => column.key === "label" ? 2.2 : 1);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const widths = weights.map((weight) => (width / totalWeight) * weight);
  const fontSize = 8;
  doc.fontSize(fontSize);
  let y = doc.y;
  doc.font("Helvetica-Bold").fillColor("#475569");
  columns.forEach((column, index) => {
    doc.text(truncate(column.label, widths[index]!, doc, fontSize), 40 + widths.slice(0, index).reduce((sum, value) => sum + value, 0), y, { lineBreak: false, width: widths[index]! });
  });
  y += 14;
  doc.strokeColor("#e2e8f0").moveTo(40, y - 4).lineTo(40 + width, y - 4).stroke();
  doc.font("Helvetica").fillColor("#334155");
  for (const row of rows) {
    if (y > doc.page.height - 60) { doc.addPage(); y = 40; }
    columns.forEach((column, index) => {
      const value = column.format ? formatMetric(Number(row[column.key] ?? 0), column.format) : String(row[column.key] ?? "");
      doc.text(truncate(value, widths[index]!, doc, fontSize), 40 + widths.slice(0, index).reduce((sum, item) => sum + item, 0), y, { lineBreak: false, width: widths[index]! });
    });
    y += 12;
  }
  if ((section.rows?.length ?? 0) > rows.length) doc.fillColor("#94a3b8").text(`… ${(section.rows?.length ?? 0) - rows.length} ${text(locale, "more rows in the spreadsheet", "linhas adicionais na planilha")}`, 40, y + 4);
  doc.y = y + 14;
}

function drawSeriesChart(doc: PDFKit.PDFDocument, width: number, section: ReportSection) {
  const columns = (section.columns ?? []).filter((column) => column.key !== "label" && (column.format === "number" || column.format === "decimal"));
  const rows = (section.rows ?? []).slice(-12);
  if (!rows.length || !columns.length) return;
  const chartHeight = 90;
  const chartTop = doc.y + 6;
  const max = Math.max(1, ...rows.flatMap((row) => columns.map((column) => Number(row[column.key] ?? 0))));
  const groupWidth = width / rows.length;
  const barWidth = Math.min(10, (groupWidth - 4) / columns.length);
  const colors = ["#2563eb", "#16a34a", "#f59e0b"];
  rows.forEach((row, rowIndex) => {
    columns.forEach((column, columnIndex) => {
      const value = Number(row[column.key] ?? 0);
      const height = Math.max(1, (value / max) * chartHeight);
      const x = 40 + rowIndex * groupWidth + 2 + columnIndex * (barWidth + 2);
      doc.rect(x, chartTop + chartHeight - height, barWidth, height).fill(colors[columnIndex % colors.length]!);
    });
  });
  doc.fillColor("#94a3b8").font("Helvetica").fontSize(6);
  rows.forEach((row, index) => {
    if (rows.length > 8 && index % 2 === 1) return;
    doc.text(shortLabel(String(row.label ?? "")), 40 + index * groupWidth, chartTop + chartHeight + 3, { width: groupWidth, align: "center", lineBreak: false });
  });
  let legendX = 40;
  columns.forEach((column, index) => {
    doc.rect(legendX, chartTop + chartHeight + 18, 6, 6).fill(colors[index % colors.length]!);
    doc.fillColor("#475569").fontSize(7).text(column.label, legendX + 9, chartTop + chartHeight + 17, { lineBreak: false });
    legendX += doc.widthOfString(column.label) + 24;
  });
  doc.y = chartTop + chartHeight + 32;
}

function truncate(value: string, maxWidth: number, doc: PDFKit.PDFDocument, fontSize: number) {
  doc.fontSize(fontSize);
  if (doc.widthOfString(value) <= maxWidth) return value;
  let result = value;
  while (result.length > 1 && doc.widthOfString(`${result}…`) > maxWidth) result = result.slice(0, -1);
  return `${result}…`;
}

function formatMetric(value: number, format: MetricFormat) {
  if (format === "percentage") return `${(value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  if (format === "currency") return value.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatNumber(value: number, locale: ReportLocale) {
  return value.toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { maximumFractionDigits: 2 });
}

function formatDate(value: string, locale: ReportLocale, timezone = "America/New_York") {
  return new Date(value).toLocaleDateString(locale === "pt" ? "pt-BR" : "en-US", { day: "2-digit", month: "short", year: "numeric", timeZone: timezone });
}

function formatDateTime(value: string, locale: ReportLocale) {
  return new Date(value).toLocaleString(locale === "pt" ? "pt-BR" : "en-US", { dateStyle: "short", timeStyle: "short" });
}

function shortLabel(value: string) {
  return value.length > 10 ? value.slice(5) : value;
}

function safeSheet(value: string, workbook: ExcelJS.Workbook) {
  const base = value.replace(/[\\/*?:[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Report";
  let candidate = base;
  let suffix = 2;
  while (workbook.getWorksheet(candidate)) { candidate = `${base.slice(0, 26)} ${suffix}`; suffix += 1; }
  return candidate;
}

function text(locale: ReportLocale, en: string, pt: string) {
  return locale === "pt" ? pt : en;
}
