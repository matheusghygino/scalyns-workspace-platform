import { and, eq, inArray, isNull } from "drizzle-orm";
import { demoSessions, membershipAppGrants, permissions, rolePermissions, roles, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";
import { demoPermissions } from "../../modules/demo/demo.policy.js";

export { hasPermission } from "./permission-checks.js";

export type VisibilityScope = "self" | "team" | "workspace";

export async function resolveMembershipPermissions(
  database: typeof db,
  membershipId: string,
): Promise<{ appKeys: string[]; membership: { id: string; roleId: string; visibilityScope: VisibilityScope; workspaceId: string; userId: string }; permissions: string[]; roleKey: string; isAdmin: boolean } | null> {
  const [membership] = await database
    .select({ membership: workspaceMemberships, roleKey: roles.key, isSystem: roles.isSystem, demoApp: demoSessions.appKey })
    .from(workspaceMemberships)
    .innerJoin(roles, and(eq(roles.id, workspaceMemberships.roleId), eq(roles.workspaceId, workspaceMemberships.workspaceId)))
    .innerJoin(workspaces, and(eq(workspaces.id, workspaceMemberships.workspaceId), eq(workspaces.status, "active"), isNull(workspaces.archivedAt)))
    .innerJoin(users, and(eq(users.id, workspaceMemberships.userId), eq(users.status, "active"), isNull(users.archivedAt)))
    .leftJoin(demoSessions, eq(demoSessions.workspaceId, workspaceMemberships.workspaceId))
    .where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .limit(1);

  if (!membership) {
    return null;
  }

  const rows = await database
    .select({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, membership.membership.roleId));

  const grants = await database
    .select({ appKey: membershipAppGrants.appKey })
    .from(membershipAppGrants)
    .innerJoin(workspaceApps, and(eq(workspaceApps.workspaceId, membershipAppGrants.workspaceId), eq(workspaceApps.appKey, membershipAppGrants.appKey), eq(workspaceApps.status, "enabled")))
    .where(and(eq(membershipAppGrants.workspaceId, membership.membership.workspaceId), eq(membershipAppGrants.membershipId, membership.membership.id), isNull(membershipAppGrants.revokedAt)));
  const appKeys = [...new Set(grants.map((grant) => grant.appKey))].sort();
  const permissionKeys = rows.map((row) => row.key);
  const effective = membership.demoApp
    ? demoPermissions(permissionKeys, membership.demoApp === "erp" ? "erp" : "crm")
    : [...permissionKeys.filter((key) => !key.startsWith("app.access.")), ...appKeys.flatMap((appKey) => [`app.access.${appKey}.workspace`])];

  return {
    appKeys,
    membership: {
      id: membership.membership.id,
      roleId: membership.membership.roleId,
      visibilityScope: membership.membership.visibilityScope,
      workspaceId: membership.membership.workspaceId,
      userId: membership.membership.userId,
    },
    permissions: effective,
    roleKey: membership.roleKey,
    isAdmin: !membership.demoApp && membership.isSystem && ["owner", "admin"].includes(membership.roleKey),
  };
}

export async function getRoleByKey(database: typeof db, workspaceId: string | null, key: string) {
  const conditions = workspaceId
    ? and(eq(roles.workspaceId, workspaceId), eq(roles.key, key))
    : and(isNull(roles.workspaceId), eq(roles.key, key));

  const [role] = await database.select().from(roles).where(conditions).limit(1);

  return role ?? null;
}

export async function getPermissionIds(database: typeof db, keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) {
    return [];
  }

  const rows = await database.select({ id: permissions.id }).from(permissions).where(inArray(permissions.key, [...keys]));

  return rows.map((row) => row.id);
}
