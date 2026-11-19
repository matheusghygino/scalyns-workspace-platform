import { requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { canEditDashboard, requireAnalyticsView } from "../../shared/rbac/analytics-scope.js";
import { buildDashboardReport, renderDashboardReportPdf, renderDashboardReportXlsx, type ReportLocale, type ReportTemplateKey } from "./dashboard.report-v2.js";
import { buildDashboardReportCsv, buildDashboardReportHtml, buildDashboardReportXlsx } from "./dashboard.report.js";
import { addDashboardWidget, createDashboardForActor, deleteDashboardForActor, editDashboardWidget, getDashboard, getDashboardInsights, listDashboardWidgets, listDashboards, removeDashboardWidget, resetDashboard, updateDashboardSettings } from "./dashboard.service.js";
import { createDashboardSchema, createDashboardWidgetSchema, updateDashboardSchema, updateDashboardWidgetSchema } from "./dashboard.validators.js";
import { normalizeAnalyticsFilters } from "../analytics/analytics.period.js";
import { acquisitionBusinessSummary, acquisitionDimensionsMatch, normalizeAcquisitionSource, visibleAcquisitionCycles } from "../acquisition/acquisition-cycle.service.js";
import { businessPeriodContains } from "../acquisition/acquisition-cycle.model.js";

const reportTemplates = new Set(["executive", "marketing", "operations", "origins", "sales", "team"]);

export function registerDashboardRoutes(router: Router): void {
  router.add("GET", "/dashboard/acquisition-audit", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const filters = parseFilters(context.url.searchParams);
    const { model, summary } = await acquisitionBusinessSummary(context.db, actor(context, scope), filters);
    const period = filters.period as { from?: string; to?: string; endExclusive?: boolean } | undefined;
    const selectedCycles = new Map(visibleAcquisitionCycles(model, filters).map((cycle) => [cycle.id, cycle]));
    const records = model.decisions.filter((decision) => decision.demand.visible && (selectedCycles.has(decision.cycleId ?? "") || acquisitionDimensionsMatch(model, decision.demand, filters)) && (businessPeriodContains(decision.demand.occurredAt, period) || decision.demand.leadId && businessPeriodContains(model.cardRows.find((row) => row.lead.id === decision.demand.leadId)?.lead.createdAt ?? null, period))).map((decision) => ({
      eventId: decision.demand.id, leadId: decision.demand.leadId && model.visibleIds.has(decision.demand.leadId) ? decision.demand.leadId : null,
      name: decision.demand.name, source: decision.demand.source, cycleId: decision.cycleId, reason: decision.reason,
      acquiredAt: decision.demand.occurredAt?.toISOString() ?? null, dateSource: decision.demand.dateSource,
      previousServiceAt: decision.previousServiceAt?.toISOString() ?? null,
      firstServiceAt: model.cycles.find((cycle) => cycle.id === decision.cycleId)?.firstServiceAt?.toISOString() ?? null,
      counted: selectedCycles.has(decision.cycleId ?? "") && ["initial", "reactivated"].includes(decision.reason) && businessPeriodContains(decision.demand.occurredAt, period),
    }));
    // A visible customer can inherit an older, restricted acquisition event. Reconcile its count
    // using the authorized cycle projection, without returning the private event/card details.
    const represented = new Set(records.filter((record) => record.counted).map((record) => record.cycleId));
    for (const cycle of selectedCycles.values()) if (businessPeriodContains(cycle.acquiredAt, period) && !represented.has(cycle.id)) records.unshift({
      eventId: `cycle:${cycle.id}`, leadId: cycle.leadIds.find((id) => model.visibleIds.has(id)) ?? null,
      name: cycle.name, source: cycle.source, cycleId: cycle.id, reason: cycle.kind === "reactivated" ? "reactivated" : "initial",
      acquiredAt: cycle.acquiredAt!.toISOString(), dateSource: cycle.dateSource, previousServiceAt: cycle.previousServiceAt?.toISOString() ?? null,
      firstServiceAt: cycle.firstServiceAt?.toISOString() ?? null, counted: true,
    });
    return { summary, period, legacyCardCount: model.cardRows.filter((row) => model.visibleIds.has(row.lead.id) && (row.lead.recordKind === "opportunity" || row.lead.commercialStatus) && acquisitionDimensionsMatch(model, { pipelineId: row.lead.commercialPipelineId ?? row.lead.pipelineId, stageId: row.lead.commercialStageId ?? row.lead.stageId, ownerMembershipId: row.lead.ownerMembershipId, source: normalizeAcquisitionSource(row.sourceName ?? row.lead.source), tags: model.demands.find((demand) => demand.id === `card:${row.lead.id}`)?.tags }, filters) && businessPeriodContains(row.lead.createdAt, period)).length, records };
  });
  router.add("GET", "/dashboards", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return { dashboards: await listDashboards(context.db, actor(context, scope)) };
  });

  router.add("POST", "/dashboards", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = createDashboardSchema.parse(await readJson(context.request));
    return { dashboard: await createDashboardForActor(context.db, actor(context, scope), input) };
  });

  router.add("PATCH", "/dashboards/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = updateDashboardSchema.parse(await readJson(context.request));
    return { dashboard: await updateDashboardSettings(context.db, actor(context, scope), context.params.id!, input) };
  });

  router.add("DELETE", "/dashboards/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    await deleteDashboardForActor(context.db, actor(context, scope), context.params.id!);
    return { ok: true };
  });

  router.add("GET", "/dashboard", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return getDashboard(context.db, actor(context, scope), parseFilters(context.url.searchParams), context.url.searchParams.get("dashboardId") ?? undefined);
  });

  router.add("GET", "/dashboard/insights", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return getDashboardInsights(context.db, actor(context, scope), parseFilters(context.url.searchParams));
  });

  for (const format of ["preview", "pdf", "xlsx"] as const) {
    router.add("GET", `/dashboard/reports/:template/${format}`, async (context) => {
      await requireWorkspace(context);
      const scope = await requireAnalyticsView(context);
      const template = context.params.template ?? "";
      if (!reportTemplates.has(template)) return { error: "unknown_report_template" };
      const locale: ReportLocale = context.url.searchParams.get("locale") === "pt" ? "pt" : "en";
      const report = await buildDashboardReport(context.db, {
        ...actor(context, scope),
        permissions: context.workspace!.permissions ?? [],
        userId: context.auth!.user.id,
      }, template as ReportTemplateKey, { ...parseFilters(context.url.searchParams), locale });
      if (format === "preview") return report;
      const buffer = format === "pdf" ? await renderDashboardReportPdf(report) : await renderDashboardReportXlsx(report);
      context.response.setHeader("content-type", format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      context.response.setHeader("content-disposition", `attachment; filename="scalyns-${template}-${dateStamp()}.${format}"`);
      context.response.writeHead(200);
      context.response.end(buffer);
      return null;
    });
  }

  router.add("GET", "/dashboard/report.csv", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const filters = parseFilters(context.url.searchParams);
    const payload = await getDashboard(context.db, actor(context, scope), filters);
    const csv = buildDashboardReportCsv(payload, filters);
    context.response.setHeader("content-type", "text/csv; charset=utf-8");
    context.response.setHeader("content-disposition", `attachment; filename="dashboard-report-${dateStamp()}.csv"`);
    context.response.writeHead(200);
    context.response.end(csv);
  });

  router.add("GET", "/dashboard/report.html", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const filters = parseFilters(context.url.searchParams);
    const payload = await getDashboard(context.db, actor(context, scope), filters);
    const html = buildDashboardReportHtml(payload, filters);
    context.response.setHeader("content-type", "text/html; charset=utf-8");
    context.response.setHeader("content-disposition", `attachment; filename="dashboard-report-${dateStamp()}.html"`);
    context.response.writeHead(200);
    context.response.end(html);
  });

  router.add("GET", "/dashboard/report.xlsx", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const filters = parseFilters(context.url.searchParams);
    const payload = await getDashboard(context.db, actor(context, scope), filters);
    const xlsx = await buildDashboardReportXlsx(payload, filters);
    context.response.setHeader("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    context.response.setHeader("content-disposition", `attachment; filename="dashboard-report-${dateStamp()}.xlsx"`);
    context.response.writeHead(200);
    context.response.end(xlsx);
  });

  router.add("GET", "/dashboard/widgets", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return { widgets: await listDashboardWidgets(context.db, actor(context, scope), context.url.searchParams.get("dashboardId") ?? undefined) };
  });

  router.add("POST", "/dashboard/widgets", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = createDashboardWidgetSchema.parse(await readJson(context.request));
    return { widget: await addDashboardWidget(context.db, input, actor(context, scope)) };
  });

  router.add("PATCH", "/dashboard/widgets/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = updateDashboardWidgetSchema.parse(await readJson(context.request));
    return { widget: await editDashboardWidget(context.db, context.params.id!, input, actor(context, scope)) };
  });

  router.add("DELETE", "/dashboard/widgets/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    await removeDashboardWidget(context.db, context.params.id!, actor(context, scope));
    return { ok: true };
  });

  router.add("POST", "/dashboard/reset", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const body = await readJson(context.request).catch(() => ({})) as { dashboardId?: string };
    return resetDashboard(context.db, actor(context, scope), body.dashboardId);
  });
}

function actor(context: Parameters<Parameters<Router["add"]>[2]>[0], scope: Awaited<ReturnType<typeof requireAnalyticsView>>) {
  return { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id };
}

function parseFilters(params: URLSearchParams): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  const from = params.get("from");
  const to = params.get("to");
  if (from || to) filters.period = { from: from ?? undefined, to: to ?? undefined };
  const comparePeriod = params.get("comparePeriod");
  if (comparePeriod === "true") filters.comparePeriod = true;
  for (const key of ["pipelineId", "stageId", "ownerMembershipId", "source", "tag", "teamId", "status"] as const) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  filters.timezone = params.get("timezone") ?? "America/New_York";
  return normalizeAnalyticsFilters(filters);
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}
