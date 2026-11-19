import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { activities, leads, pipelines, teamMembers, teams, users, workspaceMemberships, type db } from "@scalyns/db";

import type { RequestContext } from "../http/context.js";
import { forbidden } from "../http/errors.js";
import { hasPermission } from "./permission-checks.js";
import { resolveResourceAccess, resourceVisibilityWhere, type ResourceAccess } from "./resource-access.js";

export type ActivityAction = "read" | "update" | "complete" | "delete" | "assign";
export type ActivityScope = "self" | "team" | "workspace";
export type ActivityAccess = ResourceAccess & { legacyLeadOwnerIds: string[] | null; activityTeamOwnerIds: string[] };

export function activityPermissionScope(access: Pick<ResourceAccess, "isAdmin" | "permissions">, action: ActivityAction): ActivityScope | null {
  if (access.isAdmin || hasPermission(access.permissions, `activities.${action}.workspace`)) return "workspace";
  if (hasPermission(access.permissions, `activities.${action}.team`)) return "team";
  if (hasPermission(access.permissions, `activities.${action}.self`)) return "self";
  return null;
}

export async function requireActivityPermission(context: RequestContext, action: ActivityAction): Promise<ActivityScope> {
  const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
  if (!access) throw forbidden("workspace_access_denied");
  const scope = activityPermissionScope(access, action);
  if (!scope) throw forbidden("permission_denied");
  return scope;
}

export async function resolveActivityAccess(database: typeof db, workspaceId: string, membershipId: string): Promise<ActivityAccess> {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  if (!access) throw forbidden("workspace_access_denied");
  const members = access.teamIds.length ? await database.select({ id: teamMembers.membershipId }).from(teamMembers)
    .innerJoin(teams, and(eq(teams.id, teamMembers.teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt)))
    .innerJoin(workspaceMemberships, and(eq(workspaceMemberships.id, teamMembers.membershipId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .innerJoin(users, and(eq(users.id, workspaceMemberships.userId), eq(users.status, "active"), isNull(users.archivedAt)))
    .where(and(eq(teamMembers.workspaceId, workspaceId), inArray(teamMembers.teamId, access.teamIds), isNull(teamMembers.archivedAt))) : [];
  const activityTeamOwnerIds = [...new Set([membershipId, ...members.map((row) => row.id)])];
  const legacyLeadOwnerIds = access.isAdmin || hasPermission(access.permissions, "leads.read.workspace") ? null
    : hasPermission(access.permissions, "leads.read.team") ? activityTeamOwnerIds
    : hasPermission(access.permissions, "leads.read.self") ? [membershipId] : [];
  return { ...access, legacyLeadOwnerIds, activityTeamOwnerIds };
}

// Correlated EXISTS enforces access before enrichment. A CRM activity cannot expose a lead
// by joining only on id, or by giving a personal activity to an otherwise unauthorized user.
export function visibleActivityLeadWhere(access: ActivityAccess): SQL {
  const permitted = access.isAdmin || ["self", "team", "workspace"].some((scope) => hasPermission(access.permissions, `leads.read.${scope}`));
  if (!permitted) return sql`false`;
  const legacy = access.legacyLeadOwnerIds === null ? sql`true` : access.legacyLeadOwnerIds.length
    ? inArray(leads.ownerMembershipId, access.legacyLeadOwnerIds) : sql`false`;
  return and(eq(leads.workspaceId, access.workspaceId), isNull(leads.archivedAt), eq(pipelines.workspaceId, access.workspaceId), isNull(pipelines.archivedAt),
    resourceVisibilityWhere(pipelines, access), or(eq(pipelines.legacyAccess, false), legacy))!;
}

export function activityVisibilityWhere(access: ActivityAccess): SQL {
  return and(eq(activities.workspaceId, access.workspaceId), or(
    and(isNull(activities.leadId), resourceVisibilityWhere(activities, access)),
    sql`exists (select 1 from ${leads} inner join ${pipelines} on ${pipelines.id} = ${leads.pipelineId} and ${pipelines.workspaceId} = ${leads.workspaceId} where ${leads.id} = ${activities.leadId} and ${visibleActivityLeadWhere(access)})`,
  ))!;
}

export function assertActivityAction(access: ActivityAccess, activity: { ownerMembershipId: string }, action: ActivityAction): void {
  const scope = activityPermissionScope(access, action);
  if (!scope || (scope === "self" && activity.ownerMembershipId !== access.membershipId) || (scope === "team" && !access.activityTeamOwnerIds.includes(activity.ownerMembershipId))) throw forbidden("permission_denied");
}

// Compatibility for callers still requesting the old owner scope. Archived team members are excluded.
export async function getVisibleActivityOwnerIds(database: typeof db, workspaceId: string, membershipId: string, scope: ActivityScope) {
  if (scope === "workspace") return null;
  if (scope === "self") return [membershipId];
  return (await resolveActivityAccess(database, workspaceId, membershipId)).activityTeamOwnerIds;
}
