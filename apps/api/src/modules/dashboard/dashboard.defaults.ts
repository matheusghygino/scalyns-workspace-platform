type TemplateWidget = {
  config: Record<string, unknown>;
  datasetKey: string;
  metricKey: string;
  size: { cols: number; rows: number };
  title: string;
  type: "kpi" | "line_chart" | "bar_chart" | "donut_chart" | "table";
};

const salesTemplateWidgets: TemplateWidget[] = [
  { title: "New leads", type: "kpi", datasetKey: "sales_overview", metricKey: "total_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Won leads", type: "kpi", datasetKey: "sales_overview", metricKey: "won_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Lost leads", type: "kpi", datasetKey: "sales_overview", metricKey: "lost_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Win rate", type: "kpi", datasetKey: "sales_overview", metricKey: "win_rate", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Won revenue", type: "kpi", datasetKey: "sales_overview", metricKey: "won_revenue", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Open pipeline value", type: "kpi", datasetKey: "sales_overview", metricKey: "open_pipeline_value", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Average ticket", type: "kpi", datasetKey: "sales_overview", metricKey: "average_ticket", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Average sales cycle (days)", type: "kpi", datasetKey: "sales_overview", metricKey: "average_sales_cycle_days", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Won and lost over time", type: "bar_chart", datasetKey: "pipeline_performance", metricKey: "won_lost_by_period", config: { dimensions: ["created_date"] }, size: { cols: 6, rows: 2 } },
  { title: "Leads created over time", type: "line_chart", datasetKey: "pipeline_performance", metricKey: "leads_created_over_time", config: { dimensions: ["created_date"] }, size: { cols: 6, rows: 2 } },
  { title: "Valor vendido por período", type: "line_chart", datasetKey: "pipeline_performance", metricKey: "won_revenue_by_period", config: { dimensions: ["created_date"] }, size: { cols: 6, rows: 2 } },
  { title: "Chegada → agendamento → primeiro serviço", type: "bar_chart", datasetKey: "service_operations", metricKey: "service_funnel", config: { section: "commercial" }, size: { cols: 6, rows: 2 } },
  { title: "Leads by source", type: "donut_chart", datasetKey: "lead_sources", metricKey: "leads_by_source", config: { dimensions: ["source"] }, size: { cols: 4, rows: 2 } },
  { title: "Acquisition leads arrived", type: "kpi", datasetKey: "acquisition_funnel", metricKey: "acquisition_leads_arrived", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Acquisition leads closed", type: "kpi", datasetKey: "acquisition_funnel", metricKey: "acquisition_leads_closed", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Acquisition match rate", type: "kpi", datasetKey: "acquisition_funnel", metricKey: "acquisition_match_rate", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Arrivals by acquisition source", type: "bar_chart", datasetKey: "acquisition_funnel", metricKey: "acquisition_by_source", config: { dimensions: ["source"] }, size: { cols: 6, rows: 2 } },
  { title: "Leads by stage", type: "bar_chart", datasetKey: "pipeline_performance", metricKey: "leads_by_stage", config: { dimensions: ["stage"], drilldown: { page: "pipeline" } }, size: { cols: 4, rows: 2 } },
  { title: "Lost reasons", type: "bar_chart", datasetKey: "pipeline_performance", metricKey: "lost_reasons", config: { dimensions: ["reason"] }, size: { cols: 4, rows: 2 } },
  { title: "Won leads by owner", type: "table", datasetKey: "pipeline_performance", metricKey: "won_leads_by_owner", config: { dimensions: ["owner"] }, size: { cols: 6, rows: 2 } },
  { title: "Open leads without updates (14 days)", type: "kpi", datasetKey: "sales_overview", metricKey: "stale_open_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Overdue activities", type: "kpi", datasetKey: "activities_summary", metricKey: "overdue_activities", config: { drilldown: { page: "activities", filters: { overdue: "true" } } }, size: { cols: 3, rows: 1 } },
  { title: "Clientes ativos", type: "kpi", datasetKey: "customer_portfolio", metricKey: "active_customers", config: { section: "customers" }, size: { cols: 3, rows: 1 } },
  { title: "Clientes recorrentes", type: "kpi", datasetKey: "customer_portfolio", metricKey: "recurring_customers", config: { section: "customers" }, size: { cols: 3, rows: 1 } },
  { title: "Serviços realizados", type: "kpi", datasetKey: "service_operations", metricKey: "completed_services", config: { section: "customers" }, size: { cols: 3, rows: 1 } },
  { title: "Retorno em 30 dias — coortes maduras", type: "kpi", datasetKey: "customer_portfolio", metricKey: "repeat_rate_30_days", config: { section: "customers" }, size: { cols: 3, rows: 1 } },
  { title: "Carteira de clientes por situação", type: "donut_chart", datasetKey: "customer_portfolio", metricKey: "portfolio_by_status", config: { section: "customers", dimensions: ["status"] }, size: { cols: 4, rows: 2 } },
  { title: "Serviços agendados × realizados", type: "bar_chart", datasetKey: "service_operations", metricKey: "services_over_time", config: { section: "customers", dimensions: ["date"] }, size: { cols: 8, rows: 2 } },
  { title: "Primeiro serviço por período", type: "line_chart", datasetKey: "customer_portfolio", metricKey: "new_customers_over_time", config: { section: "customers", dimensions: ["date"] }, size: { cols: 6, rows: 2 } },
  { title: "Repetição em 30 dias por coorte", type: "bar_chart", datasetKey: "customer_portfolio", metricKey: "repeat_cohorts", config: { section: "customers", dimensions: ["date"] }, size: { cols: 6, rows: 2 } },
  { title: "Intervalo médio entre serviços (dias)", type: "bar_chart", datasetKey: "service_operations", metricKey: "service_cadence", config: { section: "customers", dimensions: ["customer"] }, size: { cols: 6, rows: 2 } },
  { title: "Próximos serviços — 30 dias", type: "table", datasetKey: "service_operations", metricKey: "upcoming_services", config: { section: "customers", dimensions: ["date"] }, size: { cols: 6, rows: 2 } },
  { title: "Investimento em campanhas Google Ads", type: "line_chart", datasetKey: "google_ads", metricKey: "cost", config: { section: "marketing", dimensions: ["date"] }, size: { cols: 6, rows: 2 } },
  { title: "Custo por conversão Google por campanha", type: "bar_chart", datasetKey: "google_ads", metricKey: "costPerConversion", config: { section: "marketing", dimensions: ["campaign"] }, size: { cols: 6, rows: 2 } },
  { title: "CTR por campanha Google Ads", type: "bar_chart", datasetKey: "google_ads", metricKey: "ctr", config: { section: "marketing", dimensions: ["campaign"] }, size: { cols: 6, rows: 2 } },
  { title: "Conversões Google por campanha", type: "bar_chart", datasetKey: "google_ads", metricKey: "conversions", config: { section: "marketing", dimensions: ["campaign"] }, size: { cols: 6, rows: 2 } },
];

const operationsTemplateWidgets: TemplateWidget[] = [
  { title: "Overdue activities", type: "kpi", datasetKey: "activities_summary", metricKey: "overdue_activities", config: { drilldown: { page: "activities", filters: { overdue: "true" } } }, size: { cols: 3, rows: 1 } },
  { title: "Completed activities", type: "kpi", datasetKey: "activities_summary", metricKey: "completed_activities", config: { drilldown: { page: "activities" } }, size: { cols: 3, rows: 1 } },
  { title: "Open leads", type: "kpi", datasetKey: "sales_overview", metricKey: "open_leads", config: { drilldown: { page: "pipeline" } }, size: { cols: 3, rows: 1 } },
  { title: "Open leads without updates (14 days)", type: "kpi", datasetKey: "sales_overview", metricKey: "stale_open_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Activities completed over time", type: "line_chart", datasetKey: "activities_summary", metricKey: "activities_completed_over_time", config: { dimensions: ["completed_date"] }, size: { cols: 6, rows: 2 } },
  { title: "Activities by status", type: "donut_chart", datasetKey: "activities_summary", metricKey: "activities_by_status", config: { dimensions: ["status"] }, size: { cols: 6, rows: 2 } },
  { title: "Activities by priority", type: "bar_chart", datasetKey: "activities_summary", metricKey: "activities_by_priority", config: { dimensions: ["priority"] }, size: { cols: 6, rows: 2 } },
  { title: "Activities by owner", type: "table", datasetKey: "activities_summary", metricKey: "activities_by_owner", config: { dimensions: ["owner"] }, size: { cols: 6, rows: 2 } },
];

const minimalTemplateWidgets: TemplateWidget[] = [
  { title: "New leads", type: "kpi", datasetKey: "sales_overview", metricKey: "total_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Won leads", type: "kpi", datasetKey: "sales_overview", metricKey: "won_leads", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Win rate", type: "kpi", datasetKey: "sales_overview", metricKey: "win_rate", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Won revenue", type: "kpi", datasetKey: "sales_overview", metricKey: "won_revenue", config: {}, size: { cols: 3, rows: 1 } },
  { title: "Leads created over time", type: "line_chart", datasetKey: "pipeline_performance", metricKey: "leads_created_over_time", config: { dimensions: ["created_date"] }, size: { cols: 6, rows: 2 } },
];

export const dashboardTemplates = {
  minimal: { label: "Minimal", widgets: minimalTemplateWidgets },
  operations: { label: "Operations", widgets: operationsTemplateWidgets },
  sales: { label: "Sales and conversion", widgets: salesTemplateWidgets },
} as const;

export type DashboardTemplateKey = keyof typeof dashboardTemplates;

export const defaultDashboardWidgets = salesTemplateWidgets;
