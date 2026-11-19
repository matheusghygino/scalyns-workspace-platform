import { and, eq } from "drizzle-orm";
import { corePermissions, coreRoles, permissions, rolePermissionKeys, rolePermissions, roles, type db } from "@scalyns/db";

import { getPermissionIds } from "../../shared/rbac/permissions.js";

export async function ensureCoreTemplates(database: typeof db): Promise<void> {
  await database.insert(permissions).values([...corePermissions]).onConflictDoNothing();
  await database.insert(roles).values([...coreRoles]).onConflictDoNothing();
}

export async function copyDefaultRolesToWorkspace(database: typeof db, workspaceId: string): Promise<Map<string, string>> {
  await ensureCoreTemplates(database);

  for (const role of coreRoles) {
    await database
      .insert(roles)
      .values({
        description: role.description,
        isSystem: true,
        key: role.key,
        name: role.name,
        workspaceId,
      })
      .onConflictDoNothing();
  }

  const workspaceRoles = await database.select().from(roles).where(eq(roles.workspaceId, workspaceId));
  const roleIdsByKey = new Map(workspaceRoles.map((role) => [role.key, role.id]));

  for (const [roleKey, permissionKeys] of Object.entries(rolePermissionKeys)) {
    const roleId = roleIdsByKey.get(roleKey);
    const permissionIds = await getPermissionIds(database, permissionKeys);

    if (!roleId || permissionIds.length === 0) {
      continue;
    }

    await database
      .insert(rolePermissions)
      .values(permissionIds.map((permissionId) => ({ permissionId, roleId })))
      .onConflictDoNothing();
  }

  return roleIdsByKey;
}

export async function getWorkspaceRoleId(database: typeof db, workspaceId: string, roleKey: string): Promise<string | null> {
  const [role] = await database.select().from(roles).where(and(eq(roles.workspaceId, workspaceId), eq(roles.key, roleKey))).limit(1);

  if (role) {
    return role.id;
  }

  return null;
}
