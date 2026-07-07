import { and, eq, inArray, isNull } from "drizzle-orm";
import { permissions, rolePermissions, roles, workspaceMemberships, type db } from "@scalyns/db";

export { hasPermission } from "./permission-checks.js";

export type VisibilityScope = "self" | "team" | "workspace";

export async function resolveMembershipPermissions(
  database: typeof db,
  membershipId: string,
): Promise<{ membership: { id: string; roleId: string; visibilityScope: VisibilityScope; workspaceId: string; userId: string }; permissions: string[] } | null> {
  const [membership] = await database
    .select()
    .from(workspaceMemberships)
    .where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.status, "active")))
    .limit(1);

  if (!membership) {
    return null;
  }

  const rows = await database
    .select({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, membership.roleId));

  return {
    membership: {
      id: membership.id,
      roleId: membership.roleId,
      visibilityScope: membership.visibilityScope,
      workspaceId: membership.workspaceId,
      userId: membership.userId,
    },
    permissions: rows.map((row) => row.key),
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
