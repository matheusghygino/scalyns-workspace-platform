import type { db } from "@scalyns/db";

import { forbidden, notFound } from "../../shared/http/errors.js";
import type { AnalyticsScope } from "../../shared/rbac/analytics-scope.js";
import { invalidateAnalyticsCache, runAnalyticsQuery } from "../analytics/analytics.query-engine.js";
import { findMetric } from "../analytics/analytics.catalog.js";
import { archiveDashboardWidgets, archiveWidget, createDashboard, createWidget, findDashboardWidgets, findDefaultDashboard, getDashboardFilterOptions, updateWidget } from "./dashboard.repository.js";
import { defaultDashboardWidgets } from "./dashboard.defaults.js";
import type { CreateDashboardWidgetInput, UpdateDashboardWidgetInput } from "./dashboard.validators.js";

type Actor = { canEdit: boolean; membershipId: string; scope: AnalyticsScope; workspaceId: string };

export async function getDashboard(database: typeof db, actor: Actor, filters: Record<string, unknown>) {
  const dashboard = await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  const widgets = await hydrateWidgets(database, await findDashboardWidgets(database, actor.workspaceId, dashboard.id), actor, filters);
  return { dashboard, filters: await getDashboardFilterOptions(database, actor.workspaceId), lastRefreshedAt: new Date().toISOString(), widgets };
}

export async function listDashboardWidgets(database: typeof db, actor: Actor) {
  const dashboard = await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  return findDashboardWidgets(database, actor.workspaceId, dashboard.id);
}

export async function addDashboardWidget(database: typeof db, input: CreateDashboardWidgetInput, actor: Actor) {
  if (!actor.canEdit) throw forbidden("permission_denied");
  if (!findMetric(input.datasetKey, input.metricKey)) throw notFound("metric_not_found");
  const dashboard = await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  invalidateAnalyticsCache(actor.workspaceId);
  return createWidget(database, { ...input, createdByMembershipId: actor.membershipId, dashboardId: dashboard.id, updatedByMembershipId: actor.membershipId, workspaceId: actor.workspaceId });
}

export async function editDashboardWidget(database: typeof db, widgetId: string, input: UpdateDashboardWidgetInput, actor: Actor) {
  if (!actor.canEdit) throw forbidden("permission_denied");
  if (input.datasetKey && input.metricKey && !findMetric(input.datasetKey, input.metricKey)) throw notFound("metric_not_found");
  const widget = await updateWidget(database, actor.workspaceId, widgetId, { ...input, updatedByMembershipId: actor.membershipId });
  if (!widget) throw notFound("widget_not_found");
  invalidateAnalyticsCache(actor.workspaceId);
  return widget;
}

export async function removeDashboardWidget(database: typeof db, widgetId: string, actor: Actor) {
  if (!actor.canEdit) throw forbidden("permission_denied");
  const widget = await archiveWidget(database, actor.workspaceId, widgetId);
  if (!widget) throw notFound("widget_not_found");
  invalidateAnalyticsCache(actor.workspaceId);
}

export async function resetDashboard(database: typeof db, actor: Actor) {
  if (!actor.canEdit) throw forbidden("permission_denied");
  const dashboard = await ensureDefaultDashboard(database, actor.workspaceId, actor.membershipId);
  await archiveDashboardWidgets(database, actor.workspaceId, dashboard.id);
  invalidateAnalyticsCache(actor.workspaceId);
  await createDefaultWidgets(database, actor.workspaceId, dashboard.id, actor.membershipId);
  return getDashboard(database, actor, {});
}

async function ensureDefaultDashboard(database: typeof db, workspaceId: string, membershipId: string) {
  const existing = await findDefaultDashboard(database, workspaceId);
  if (existing) {
    const widgets = await findDashboardWidgets(database, workspaceId, existing.id);
    if (widgets.length === 0) await createDefaultWidgets(database, workspaceId, existing.id, membershipId);
    return existing;
  }
  const dashboard = await createDashboard(database, { createdByMembershipId: membershipId, isDefault: true, name: "Scalyns BI Hub", slug: "default", updatedByMembershipId: membershipId, workspaceId });
  await createDefaultWidgets(database, workspaceId, dashboard.id, membershipId);
  return dashboard;
}

async function createDefaultWidgets(database: typeof db, workspaceId: string, dashboardId: string, membershipId: string) {
  for (const [index, widget] of defaultDashboardWidgets.entries()) {
    await createWidget(database, { ...widget, createdByMembershipId: membershipId, dashboardId, position: { order: index }, updatedByMembershipId: membershipId, workspaceId });
  }
}

async function hydrateWidgets(database: typeof db, widgets: Awaited<ReturnType<typeof findDashboardWidgets>>, actor: Actor, globalFilters: Record<string, unknown>) {
  return Promise.all(widgets.map(async (widget) => {
    const config = widget.config as Record<string, unknown>;
    const dimensions = Array.isArray(config.dimensions) ? config.dimensions.map(String) : [];
    const { comparePeriod, ...filterRest } = globalFilters;
    const query = await runAnalyticsQuery(database, {
      comparePeriod: comparePeriod === true ? true : undefined,
      dataset: widget.datasetKey,
      dimensions,
      filters: { ...filterRest, ...(widget.filters as Record<string, unknown>) },
      limit: 100,
      metrics: [widget.metricKey],
      timeGrain: String(config.timeGrain ?? "day") as "day" | "week" | "month",
    }, actor);
    return { ...widget, data: query };
  }));
}
