import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { teamMembers, teams, users, workspaceMemberships, type db } from "@scalyns/db";

import { badRequest, forbidden } from "../http/errors.js";
import { resolveMembershipPermissions } from "./permissions.js";
import { hasPermission } from "./permission-checks.js";
import { canManageResource, canReadResource, type ResourceAccess, type ResourceAudience, type ResourceVisibility } from "./resource-policy.js";

export { canManageResource, canReadResource };
export type { ResourceAccess, ResourceAudience, ResourceVisibility };

export async function resolveResourceAccess(database: typeof db, workspaceId: string, membershipId: string): Promise<ResourceAccess> {
  const resolved = await resolveMembershipPermissions(database, membershipId);
  if (!resolved || resolved.membership.workspaceId !== workspaceId) throw forbidden("workspace_access_denied");
  const links = await database.select({ id: teams.id, isManager: teamMembers.isManager }).from(teamMembers)
    .innerJoin(teams, and(eq(teams.id, teamMembers.teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt)))
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.membershipId, membershipId), isNull(teamMembers.archivedAt)));
  return {
    workspaceId, membershipId, isAdmin: resolved.isAdmin, permissions: resolved.permissions,
    teamIds: links.map((link) => link.id), managedTeamIds: links.filter((link) => link.isManager).map((link) => link.id),
  };
}

export function resourceVisibilityWhere(columns: { workspaceId: AnyPgColumn; visibility: AnyPgColumn; ownerMembershipId: AnyPgColumn; teamId: AnyPgColumn }, access: ResourceAccess): SQL {
  const workspace = eq(columns.workspaceId, access.workspaceId);
  if (access.isAdmin) return workspace;
  return and(workspace, or(
    eq(columns.visibility, "workspace"),
    and(eq(columns.visibility, "personal"), eq(columns.ownerMembershipId, access.membershipId)),
    access.teamIds.length ? and(eq(columns.visibility, "team"), inArray(columns.teamId, access.teamIds)) : sql`false`,
  ))!;
}

export async function activeColleagueIds(database: typeof db, access: ResourceAccess): Promise<string[]> {
  if (!access.teamIds.length) return [access.membershipId];
  const rows = await database.select({ id: workspaceMemberships.id }).from(teamMembers)
    .innerJoin(workspaceMemberships, and(eq(workspaceMemberships.id, teamMembers.membershipId), eq(workspaceMemberships.workspaceId, access.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .innerJoin(users, and(eq(users.id, workspaceMemberships.userId), eq(users.status, "active"), isNull(users.archivedAt)))
    .where(and(eq(teamMembers.workspaceId, access.workspaceId), inArray(teamMembers.teamId, access.teamIds), isNull(teamMembers.archivedAt)));
  return [...new Set([access.membershipId, ...rows.map((row) => row.id)])];
}

/** Only legacy children use an owner ACL. Caller-provided scope is never trusted. */
export async function legacyVisibleOwnerIds(database: typeof db, access: ResourceAccess, namespace: string, action = "read"): Promise<string[] | null> {
  if (access.isAdmin || hasPermission(access.permissions, `${namespace}.${action}.workspace`)) return null;
  if (hasPermission(access.permissions, `${namespace}.${action}.team`)) return activeColleagueIds(database, access);
  if (hasPermission(access.permissions, `${namespace}.${action}.self`)) return [access.membershipId];
  return [];
}

export async function assertResourceAssignee(database: typeof db, access: ResourceAccess, resource: ResourceAudience, membershipId: string): Promise<void> {
  // A directory entry alone is not sufficient: the assignee must participate in the destination.
  if (!access.isAdmin && !(await activeColleagueIds(database, access)).includes(membershipId)) throw badRequest("invalid_assignee");
  const assignee = await resolveResourceAccess(database, access.workspaceId, membershipId).catch(() => null);
  if (!assignee || !canReadResource(assignee, resource)) throw badRequest("assignee_has_no_resource_access");
}

export async function validateResourceAudience(database: typeof db, resource: ResourceAudience): Promise<void> {
  if (!["workspace", "team", "personal"].includes(resource.visibility)) throw badRequest("invalid_resource_visibility");
  if (!resource.ownerMembershipId) throw badRequest("resource_owner_required");
  const owner = await resolveMembershipPermissions(database, resource.ownerMembershipId);
  if (!owner || owner.membership.workspaceId !== resource.workspaceId) throw badRequest("invalid_resource_owner");
  if (resource.visibility !== "team") {
    if (resource.teamId !== null) throw badRequest("resource_team_not_allowed");
    return;
  }
  if (!resource.teamId) throw badRequest("resource_team_required");
  const [team] = await database.select({ id: teams.id }).from(teams).where(and(eq(teams.workspaceId, resource.workspaceId), eq(teams.id, resource.teamId), isNull(teams.archivedAt))).limit(1);
  if (!team) throw badRequest("invalid_resource_team");
  const ownerAccess = await resolveResourceAccess(database, resource.workspaceId, resource.ownerMembershipId);
  if (!ownerAccess.isAdmin && !ownerAccess.teamIds.includes(resource.teamId)) throw badRequest("resource_owner_not_in_team");
}
