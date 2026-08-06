import { requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { canEditDashboard, requireAnalyticsView } from "../../shared/rbac/analytics-scope.js";
import { buildDashboardReportCsv, buildDashboardReportHtml, buildDashboardReportXlsx } from "./dashboard.report.js";
import { addDashboardWidget, editDashboardWidget, getDashboard, listDashboardWidgets, removeDashboardWidget, resetDashboard } from "./dashboard.service.js";
import { createDashboardWidgetSchema, updateDashboardWidgetSchema } from "./dashboard.validators.js";

export function registerDashboardRoutes(router: Router): void {
  router.add("GET", "/dashboard", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return getDashboard(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }, parseFilters(context.url.searchParams));
  });

  router.add("GET", "/dashboard/report.csv", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const filters = parseFilters(context.url.searchParams);
    const payload = await getDashboard(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }, filters);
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
    const payload = await getDashboard(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }, filters);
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
    const payload = await getDashboard(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }, filters);
    const xlsx = await buildDashboardReportXlsx(payload, filters);
    context.response.setHeader("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    context.response.setHeader("content-disposition", `attachment; filename="dashboard-report-${dateStamp()}.xlsx"`);
    context.response.writeHead(200);
    context.response.end(xlsx);
  });

  router.add("GET", "/dashboard/widgets", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return { widgets: await listDashboardWidgets(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/dashboard/widgets", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = createDashboardWidgetSchema.parse(await readJson(context.request));
    return { widget: await addDashboardWidget(context.db, input, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/dashboard/widgets/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = updateDashboardWidgetSchema.parse(await readJson(context.request));
    return { widget: await editDashboardWidget(context.db, context.params.id!, input, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/dashboard/widgets/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    await removeDashboardWidget(context.db, context.params.id!, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/dashboard/reset", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    return resetDashboard(context.db, { canEdit: canEditDashboard(context), membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
  });
}

function parseFilters(params: URLSearchParams): Record<string, unknown> {
  const filters: Record<string, unknown> = {};
  const from = params.get("from");
  const to = params.get("to");
  if (from || to) filters.period = { from: from ?? undefined, to: to ?? undefined };
  const comparePeriod = params.get("comparePeriod");
  if (comparePeriod === "true") filters.comparePeriod = true;
  for (const key of ["pipelineId", "stageId", "ownerMembershipId", "source", "tag", "teamId"] as const) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  return filters;
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}
