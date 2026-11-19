import { dashboards, type db } from "@scalyns/db";
import { and, eq } from "drizzle-orm";

import { forbidden, notFound, badRequest } from "../../shared/http/errors.js";
import type { AnalyticsScope } from "../../shared/rbac/analytics-scope.js";
import { invalidateAnalyticsCache, runAnalyticsQuery } from "../analytics/analytics.query-engine.js";
import { findMetric } from "../analytics/analytics.catalog.js";
import { archiveDashboard, archiveDashboardWidgets, archiveWidget, clearDefaultDashboards, createDashboard, createWidget, findDashboardById, findDashboardSlugs, findDashboardWidgets, findDefaultDashboard, findVisibleDashboards, findWidgetById, getDashboardFilterOptions, updateDashboard, updateWidget } from "./dashboard.repository.js";
import { dashboardTemplates, defaultDashboardWidgets, type DashboardTemplateKey } from "./dashboard.defaults.js";
import type { CreateDashboardWidgetInput, UpdateDashboardWidgetInput } from "./dashboard.validators.js";
import { loadAcquisitionModel, type AcquisitionModel } from "../acquisition/acquisition-cycle.service.js";
import { leadAnalyticsVisibilityWhere } from "../pipelines/pipeline.repository.js";

type Actor = { canEdit: boolean; membershipId: string; scope: AnalyticsScope; workspaceId: string };
type DashboardRow = Awaited<ReturnType<typeof findDashboardById>>;

export async function listDashboards(database: typeof db, actor: Actor) {
  const rows = await findVisibleDashboards(database, actor.workspaceId, actor.membershipId);
  return rows.map((dashboard) => ({ ...dashboard, canEdit: canEditDashboardFor(dashboard!, actor) }));
}

export async function getDashboard(database: typeof db, actor: Actor, filters: Record<string, unknown>, dashboardId?: string) {
  const dashboard = dashboardId ? await requireDashboard(database, actor, dashboardId) : await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  if (dashboard.isDefault) await upgradeDefaultDashboard(database, actor.workspaceId, dashboard.id, actor.membershipId);
  const cycleModel = await loadAcquisitionModel(database, actor.workspaceId, await leadAnalyticsVisibilityWhere(database, actor.workspaceId, actor.membershipId), { timezone: typeof filters.timezone === "string" ? filters.timezone : undefined, includeUnmatched: actor.scope === "workspace" });
  const widgets = await hydrateWidgets(database, await findDashboardWidgets(database, actor.workspaceId, dashboard.id), actor, filters, cycleModel);
  return {
    dashboard: { ...dashboard, canEdit: canEditDashboardFor(dashboard, actor) },
    dashboards: await listDashboards(database, actor),
    filters: await getDashboardFilterOptions(database, actor.workspaceId, actor.membershipId),
    insights: await getDashboardInsights(database, actor, filters, cycleModel),
    lastRefreshedAt: new Date().toISOString(),
    widgets,
  };
}

export async function listDashboardWidgets(database: typeof db, actor: Actor, dashboardId?: string) {
  const dashboard = dashboardId ? await requireDashboard(database, actor, dashboardId) : await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  return findDashboardWidgets(database, actor.workspaceId, dashboard.id);
}

export async function createDashboardForActor(database: typeof db, actor: Actor, input: { name: string; template?: DashboardTemplateKey; visibility?: "personal" | "workspace" }) {
  const visibility = input.visibility ?? "personal";
  if (visibility === "workspace" && !actor.canEdit) throw forbidden("permission_denied");
  const template = dashboardTemplates[input.template ?? "sales"] ?? dashboardTemplates.sales;
  const baseSlug = slugify(input.name) || "dashboard";
  const existing = await findDashboardSlugs(database, actor.workspaceId, baseSlug);
  let slug = baseSlug;
  let suffix = 2;
  while (existing.some((row) => row.slug === slug)) { slug = `${baseSlug}-${suffix}`; suffix += 1; }
  const dashboard = await createDashboard(database, {
    createdByMembershipId: actor.membershipId,
    isDefault: false,
    name: input.name.trim(),
    ownerMembershipId: visibility === "personal" ? actor.membershipId : null,
    slug,
    updatedByMembershipId: actor.membershipId,
    visibility,
    workspaceId: actor.workspaceId,
  });
  await createTemplateWidgets(database, actor.workspaceId, dashboard.id, actor.membershipId, template.widgets);
  invalidateAnalyticsCache(actor.workspaceId);
  return { ...dashboard, canEdit: true };
}

export async function updateDashboardSettings(database: typeof db, actor: Actor, dashboardId: string, input: { isDefault?: boolean; name?: string }) {
  const dashboard = await requireDashboard(database, actor, dashboardId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  if (input.isDefault === true) {
    if (dashboard.visibility !== "workspace") throw badRequest("personal_dashboard_cannot_be_default");
    await clearDefaultDashboards(database, actor.workspaceId, dashboard.id);
  }
  const updated = await updateDashboard(database, actor.workspaceId, dashboard.id, {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
    updatedByMembershipId: actor.membershipId,
  });
  if (!updated) throw notFound("dashboard_not_found");
  invalidateAnalyticsCache(actor.workspaceId);
  return updated;
}

export async function deleteDashboardForActor(database: typeof db, actor: Actor, dashboardId: string) {
  const dashboard = await requireDashboard(database, actor, dashboardId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  if (dashboard.isDefault) throw badRequest("default_dashboard_locked");
  await archiveDashboardWidgets(database, actor.workspaceId, dashboard.id);
  await archiveDashboard(database, actor.workspaceId, dashboard.id);
  invalidateAnalyticsCache(actor.workspaceId);
}

export async function addDashboardWidget(database: typeof db, input: CreateDashboardWidgetInput & { dashboardId?: string }, actor: Actor) {
  if (!findMetric(input.datasetKey, input.metricKey)) throw notFound("metric_not_found");
  const { dashboardId, ...widgetInput } = input;
  const dashboard = dashboardId ? await requireDashboard(database, actor, dashboardId) : await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  const existing = await findDashboardWidgets(database, actor.workspaceId, dashboard.id);
  invalidateAnalyticsCache(actor.workspaceId);
  return createWidget(database, {
    ...widgetInput,
    createdByMembershipId: actor.membershipId,
    dashboardId: dashboard.id,
    position: { order: existing.length },
    updatedByMembershipId: actor.membershipId,
    workspaceId: actor.workspaceId,
  });
}

export async function editDashboardWidget(database: typeof db, widgetId: string, input: UpdateDashboardWidgetInput, actor: Actor) {
  const widget = await findWidgetById(database, actor.workspaceId, widgetId);
  if (!widget) throw notFound("widget_not_found");
  const dashboard = await requireDashboard(database, actor, widget.dashboardId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  if (input.datasetKey && input.metricKey && !findMetric(input.datasetKey, input.metricKey)) throw notFound("metric_not_found");
  const updated = await updateWidget(database, actor.workspaceId, widgetId, { ...input, updatedByMembershipId: actor.membershipId });
  if (!updated) throw notFound("widget_not_found");
  invalidateAnalyticsCache(actor.workspaceId);
  return updated;
}

export async function removeDashboardWidget(database: typeof db, widgetId: string, actor: Actor) {
  const widget = await findWidgetById(database, actor.workspaceId, widgetId);
  if (!widget) throw notFound("widget_not_found");
  const dashboard = await requireDashboard(database, actor, widget.dashboardId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  await archiveWidget(database, actor.workspaceId, widgetId);
  invalidateAnalyticsCache(actor.workspaceId);
}

export async function resetDashboard(database: typeof db, actor: Actor, dashboardId?: string) {
  const dashboard = dashboardId ? await requireDashboard(database, actor, dashboardId) : await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  if (!canEditDashboardFor(dashboard, actor)) throw forbidden("permission_denied");
  await archiveDashboardWidgets(database, actor.workspaceId, dashboard.id);
  invalidateAnalyticsCache(actor.workspaceId);
  await createTemplateWidgets(database, actor.workspaceId, dashboard.id, actor.membershipId, defaultDashboardWidgets);
  return getDashboard(database, actor, {}, dashboard.id);
}

async function ensureDefaultDashboard(database: typeof db, workspaceId: string, membershipId: string) {
  const existing = await findDefaultDashboard(database, workspaceId);
  if (existing) {
    const widgets = await findDashboardWidgets(database, workspaceId, existing.id);
    if (widgets.length === 0) await createTemplateWidgets(database, workspaceId, existing.id, membershipId, defaultDashboardWidgets);
    else await upgradeDefaultDashboard(database, workspaceId, existing.id, membershipId);
    return existing;
  }
  const dashboard = await createDashboard(database, { createdByMembershipId: membershipId, isDefault: true, name: "Scalyns BI Hub", slug: "default", updatedByMembershipId: membershipId, visibility: "workspace", workspaceId });
  await createTemplateWidgets(database, workspaceId, dashboard.id, membershipId, defaultDashboardWidgets);
  return dashboard;
}

/** Add newly introduced acquisition widgets to an existing default dashboard without touching user edits. */
async function upgradeDefaultDashboard(database: typeof db, workspaceId: string, dashboardId: string, membershipId: string) {
  await database.transaction(async (tx) => {
    const database = tx as unknown as typeof import("@scalyns/db").db;
    const [dashboard] = await tx.select().from(dashboards).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.id, dashboardId))).for("update");
    if (!dashboard || dashboard.templateVersion >= 2) return;
    const existingWidgets = await findDashboardWidgets(database, workspaceId, dashboardId);
    const present = new Set(existingWidgets.map((widget) => `${widget.datasetKey}:${widget.metricKey}`));
    const missing = defaultDashboardWidgets.filter((widget) => !present.has(`${widget.datasetKey}:${widget.metricKey}`));
    for (const [index, widget] of missing.entries()) await createWidget(database, { ...widget, config: { ...widget.config, templateVersion: 2 }, createdByMembershipId: membershipId, dashboardId, position: { order: existingWidgets.length + index }, updatedByMembershipId: membershipId, workspaceId });
    await tx.update(dashboards).set({ templateVersion: 2 }).where(eq(dashboards.id, dashboardId));
  });
}

async function createTemplateWidgets(database: typeof db, workspaceId: string, dashboardId: string, membershipId: string, widgets: ReadonlyArray<typeof defaultDashboardWidgets[number]>) {
  for (const [index, widget] of widgets.entries()) {
    await createWidget(database, { ...widget, createdByMembershipId: membershipId, dashboardId, position: { order: index }, updatedByMembershipId: membershipId, workspaceId });
  }
}

async function requireDashboard(database: typeof db, actor: Actor, dashboardId: string) {
  const dashboard = await findDashboardById(database, actor.workspaceId, dashboardId);
  if (!dashboard) throw notFound("dashboard_not_found");
  if (dashboard.visibility === "personal" && dashboard.ownerMembershipId !== actor.membershipId) throw notFound("dashboard_not_found");
  return dashboard;
}

function canEditDashboardFor(dashboard: NonNullable<DashboardRow>, actor: Actor) {
  if (dashboard.visibility === "personal") return dashboard.ownerMembershipId === actor.membershipId;
  return actor.canEdit;
}

async function hydrateWidgets(database: typeof db, widgets: Awaited<ReturnType<typeof findDashboardWidgets>>, actor: Actor, globalFilters: Record<string, unknown>, cycleModel: AcquisitionModel) {
  return Promise.all(widgets.map(async (widget) => {
    const config = widget.config as Record<string, unknown>;
    const dimensions = Array.isArray(config.dimensions) ? config.dimensions.map(String) : [];
    const { comparePeriod, ...filterRest } = globalFilters;
    const query = await runAnalyticsQuery(database, {
      comparePeriod: comparePeriod === true ? true : undefined,
      dataset: widget.datasetKey,
      dimensions,
      filters: { ...(widget.filters as Record<string, unknown>), ...filterRest },
      limit: 100,
      metrics: [widget.metricKey],
      timeGrain: String(config.timeGrain ?? "day") as "day" | "week" | "month",
    }, actor, { cycleModel }).catch(() => ({ columns: [], dataset: widget.datasetKey, rows: [], meta: { status: "unavailable", message: "Confira conexão, permissões e disponibilidade da fonte deste gráfico." } }));
    return { ...widget, data: query };
  }));
}

export async function getDashboardInsights(database: typeof db, actor: Actor, filters: Record<string, unknown>, cycleModel?: AcquisitionModel) {
  const run = async (dataset: string, metric: string) => runAnalyticsQuery(database, {
    comparePeriod: true,
    dataset,
    dimensions: [],
    filters,
    limit: 10,
    metrics: [metric],
    timeGrain: "month",
  }, actor, { cycleModel });
  const [stale, overdue, win, lostReasons, sources] = await Promise.all([
    run("sales_overview", "stale_open_leads"),
    run("activities_summary", "overdue_activities"),
    run("sales_overview", "win_rate"),
    run("pipeline_performance", "lost_reasons"),
    run("pipeline_performance", "source_win_rates"),
  ]);
  const items: Array<Record<string, unknown>> = [];
  const staleCount = Number(stale.rows[0]?.value ?? 0);
  if (staleCount > 0) items.push({ key: "stale_leads", severity: "warning", value: staleCount });
  const overdueCount = Number(overdue.rows[0]?.value ?? 0);
  if (overdueCount > 0) items.push({ key: "overdue_activities", severity: "warning", value: overdueCount });
  const currentRate = Number(win.rows[0]?.value ?? 0);
  const previousRate = Number((win.meta.comparison as { rows?: Array<Record<string, unknown>> } | undefined)?.rows?.[0]?.value ?? 0);
  if (previousRate > 0 && currentRate !== previousRate) {
    const deltaPct = ((currentRate - previousRate) / previousRate) * 100;
    if (Math.abs(deltaPct) >= 10) items.push({ key: deltaPct < 0 ? "win_rate_down" : "win_rate_up", severity: deltaPct < 0 ? "danger" : "success", value: currentRate, previous: previousRate, deltaPct });
  }
  const topLostReason = lostReasons.rows[0];
  if (topLostReason) items.push({ key: "top_lost_reason", severity: "info", label: String(topLostReason.label), value: Number(topLostReason.value) });
  const lowSource = sources.rows.filter((row) => Number(row.closed ?? 0) >= 5).sort((a, b) => Number(a.value) - Number(b.value))[0];
  if (lowSource && Number(lowSource.value) < 0.2) items.push({ key: "low_conversion_source", severity: "warning", label: String(lowSource.label), value: Number(lowSource.value), closed: Number(lowSource.closed) });
  return { generatedAt: new Date().toISOString(), items };
}

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
