import { and, eq, isNull } from "drizzle-orm";
import { corePermissions, coreRoles, permissions, rolePermissions, roles, type db } from "@scalyns/db";

import { getPermissionIds } from "../../shared/rbac/permissions.js";

const rolePermissionKeys: Record<string, readonly string[]> = {
  owner: corePermissions.map((permission) => permission.key),
  admin: corePermissions.map((permission) => permission.key).filter((key) => key !== "workspace.delete.workspace"),
  manager: [
    "workspace.read.workspace",
    "memberships.read.workspace",
    "teams.read.workspace",
    "teams.create.workspace",
    "teams.update.workspace",
    "teams.manage_members.workspace",
    "roles.read.workspace",
    "settings.read.workspace",
    "contacts.create.workspace",
    "contacts.read.team",
    "contacts.update.team",
    "contacts.archive.team",
    "app.access.crm.workspace",
    "app.access.erp.workspace",
    "erp.view.team",
    "erp.manage_customers",
    "erp.manage_vendors",
    "erp.manage_items",
    "erp.manage_inventory",
    "erp.create_quote",
    "erp.edit_quote",
    "erp.approve_quote",
    "erp.create_order",
    "erp.edit_order",
    "erp.create_invoice",
    "erp.issue_invoice",
    "erp.record_payment",
    "erp.manage_expenses",
    "erp.view_financial_reports",
  ],
  member: [
    "workspace.read.workspace",
    "teams.read.workspace",
    "settings.read.workspace",
    "contacts.create.workspace",
    "contacts.read.self",
    "contacts.update.self",
    "contacts.archive.self",
    "app.access.crm.workspace",
    "app.access.erp.workspace",
    "erp.view.self",
    "erp.manage_customers",
    "erp.create_quote",
    "erp.create_order",
    "erp.create_invoice",
    "erp.record_payment",
    "erp.manage_expenses",
  ],
  viewer: ["workspace.read.workspace", "teams.read.workspace", "settings.read.workspace", "contacts.read.workspace", "app.access.crm.workspace", "app.access.erp.workspace", "erp.view.workspace"],
};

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

  const [template] = await database.select().from(roles).where(and(isNull(roles.workspaceId), eq(roles.key, roleKey))).limit(1);

  return template?.id ?? null;
}
