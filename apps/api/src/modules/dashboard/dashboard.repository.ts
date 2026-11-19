import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { activityTags, contactTags, dashboardWidgets, dashboards, leads, leadTags, pipelineStages, pipelines, users, workspaceMemberships, type db } from "@scalyns/db";
import { resourceVisibilityWhere, resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { leadAnalyticsVisibilityWhere } from "../pipelines/pipeline.repository.js";

export async function findDefaultDashboard(database: typeof db, workspaceId: string) {
  const [dashboard] = await database.select().from(dashboards).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.isDefault, true), isNull(dashboards.archivedAt))).limit(1);
  return dashboard ?? null;
}

export async function findVisibleDashboards(database: typeof db, workspaceId: string, membershipId: string) {
  return database.select().from(dashboards).where(and(
    eq(dashboards.workspaceId, workspaceId),
    isNull(dashboards.archivedAt),
    or(eq(dashboards.visibility, "workspace"), and(eq(dashboards.visibility, "personal"), eq(dashboards.ownerMembershipId, membershipId))),
  )).orderBy(desc(dashboards.isDefault), asc(dashboards.name));
}

export async function findDashboardById(database: typeof db, workspaceId: string, dashboardId: string) {
  const [dashboard] = await database.select().from(dashboards).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.id, dashboardId), isNull(dashboards.archivedAt))).limit(1);
  return dashboard ?? null;
}

export async function findDashboardSlugs(database: typeof db, workspaceId: string, slug: string) {
  return database.select({ slug: dashboards.slug }).from(dashboards).where(and(eq(dashboards.workspaceId, workspaceId), sql`${dashboards.slug} like ${`${slug}%`}`));
}

export async function createDashboard(database: typeof db, input: typeof dashboards.$inferInsert) {
  const [dashboard] = await database.insert(dashboards).values(input).returning();
  if (!dashboard) throw new Error("dashboard_create_failed");
  return dashboard;
}

export async function updateDashboard(database: typeof db, workspaceId: string, dashboardId: string, input: Partial<typeof dashboards.$inferInsert>) {
  const [dashboard] = await database.update(dashboards).set({ ...input, updatedAt: new Date() }).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.id, dashboardId), isNull(dashboards.archivedAt))).returning();
  return dashboard ?? null;
}

export async function archiveDashboard(database: typeof db, workspaceId: string, dashboardId: string) {
  const [dashboard] = await database.update(dashboards).set({ isDefault: false, archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.id, dashboardId), isNull(dashboards.archivedAt))).returning();
  return dashboard ?? null;
}

export async function clearDefaultDashboards(database: typeof db, workspaceId: string, exceptId?: string) {
  await database.update(dashboards).set({ isDefault: false, updatedAt: new Date() }).where(and(eq(dashboards.workspaceId, workspaceId), eq(dashboards.isDefault, true), isNull(dashboards.archivedAt), exceptId ? sql`${dashboards.id} <> ${exceptId}` : undefined));
}

export async function findDashboardWidgets(database: typeof db, workspaceId: string, dashboardId: string) {
  return database.select().from(dashboardWidgets).where(and(eq(dashboardWidgets.workspaceId, workspaceId), eq(dashboardWidgets.dashboardId, dashboardId), isNull(dashboardWidgets.archivedAt))).orderBy(asc(sql`(${dashboardWidgets.position}->>'order')::int`), asc(dashboardWidgets.createdAt));
}

export async function findWidgetById(database: typeof db, workspaceId: string, widgetId: string) {
  const [widget] = await database.select().from(dashboardWidgets).where(and(eq(dashboardWidgets.workspaceId, workspaceId), eq(dashboardWidgets.id, widgetId), isNull(dashboardWidgets.archivedAt))).limit(1);
  return widget ?? null;
}

export async function createWidget(database: typeof db, input: typeof dashboardWidgets.$inferInsert) {
  const [widget] = await database.insert(dashboardWidgets).values(input).returning();
  if (!widget) throw new Error("widget_create_failed");
  return widget;
}

export async function updateWidget(database: typeof db, workspaceId: string, widgetId: string, input: Partial<typeof dashboardWidgets.$inferInsert>) {
  const [widget] = await database.update(dashboardWidgets).set({ ...input, updatedAt: new Date() }).where(and(eq(dashboardWidgets.workspaceId, workspaceId), eq(dashboardWidgets.id, widgetId), isNull(dashboardWidgets.archivedAt))).returning();
  return widget ?? null;
}

export async function archiveWidget(database: typeof db, workspaceId: string, widgetId: string) {
  const [widget] = await database.update(dashboardWidgets).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(dashboardWidgets.workspaceId, workspaceId), eq(dashboardWidgets.id, widgetId), isNull(dashboardWidgets.archivedAt))).returning();
  return widget ?? null;
}

export async function archiveDashboardWidgets(database: typeof db, workspaceId: string, dashboardId: string) {
  await database.update(dashboardWidgets).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(dashboardWidgets.workspaceId, workspaceId), eq(dashboardWidgets.dashboardId, dashboardId), isNull(dashboardWidgets.archivedAt)));
}

export async function getDashboardFilterOptions(database: typeof db, workspaceId: string, membershipId: string) {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  const leadScope = await leadAnalyticsVisibilityWhere(database, workspaceId, membershipId);
  const pipelineScope = resourceVisibilityWhere(pipelines, access);
  const [pipelineRows, stageRows, ownerRows, sourceRows, leadTagRows, contactTagRows, activityTagRows] = await Promise.all([
    database.select({ id: pipelines.id, name: pipelines.name }).from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), pipelineScope, isNull(pipelines.archivedAt))).orderBy(pipelines.name),
    database.select({ id: pipelineStages.id, name: pipelineStages.name, pipelineId: pipelineStages.pipelineId }).from(pipelineStages).innerJoin(pipelines, and(eq(pipelines.id, pipelineStages.pipelineId), eq(pipelines.workspaceId, pipelineStages.workspaceId))).where(and(eq(pipelineStages.workspaceId, workspaceId), pipelineScope, isNull(pipelines.archivedAt), isNull(pipelineStages.archivedAt))).orderBy(pipelineStages.order),
    database.select({ id: workspaceMemberships.id, email: users.email, name: users.name }).from(workspaceMemberships).innerJoin(users, eq(workspaceMemberships.userId, users.id)).where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"))),
    database.select({ source: leads.source }).from(leads).where(and(eq(leads.workspaceId, workspaceId), leadScope, isNull(leads.archivedAt))).groupBy(leads.source),
    database.select({ tag: leadTags.tag }).from(leadTags).innerJoin(leads, eq(leads.id, leadTags.leadId)).where(and(eq(leadTags.workspaceId, workspaceId), leadScope)).groupBy(leadTags.tag),
    database.select({ tag: contactTags.tag }).from(contactTags).where(eq(contactTags.workspaceId, workspaceId)).groupBy(contactTags.tag),
    database.select({ color: activityTags.color, id: activityTags.id, tag: activityTags.name }).from(activityTags).where(and(eq(activityTags.workspaceId, workspaceId), isNull(activityTags.archivedAt))).groupBy(activityTags.id),
  ]);
  return { activityTags: activityTagRows, contactTags: contactTagRows, leadTags: leadTagRows, owners: ownerRows, pipelines: pipelineRows, sources: sourceRows.map((row) => row.source || "No source"), stages: stageRows, teams: [] };
}
