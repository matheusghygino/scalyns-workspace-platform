import { and, eq, inArray } from "drizzle-orm";
import { permissions, rolePermissions, roles, workspaceMemberships, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { forbidden, notFound } from "../../shared/http/errors.js";
import { assertWorkspaceAdmin } from "../../shared/rbac/admin-access.js";
import { assertDelegablePermissions, assertRoleKeyAllowed } from "../../shared/rbac/admin-policy.js";

async function validateGrants(database: typeof db, actorPermissions: string[], ids: string[]) {
  const uniqueIds = [...new Set(ids)];
  const rows = uniqueIds.length ? await database.select({ key: permissions.key }).from(permissions).where(inArray(permissions.id, uniqueIds)) : [];
  if (rows.length !== uniqueIds.length) throw forbidden("invalid_permission_ids");
  assertDelegablePermissions(actorPermissions, rows.map((row) => row.key));
}

export async function listRoles(database: typeof db, workspaceId: string) {
  const rows = await database.select().from(roles).where(eq(roles.workspaceId, workspaceId));
  const links = await database
    .select({ permissionId: rolePermissions.permissionId, roleId: rolePermissions.roleId })
    .from(rolePermissions)
    .innerJoin(roles, eq(rolePermissions.roleId, roles.id))
    .where(eq(roles.workspaceId, workspaceId));

  return rows.map((role) => ({
    ...role,
    permissionIds: links.filter((link) => link.roleId === role.id).map((link) => link.permissionId),
  }));
}

export async function listPermissions(database: typeof db) {
  return database.select().from(permissions);
}

export async function createRole(
  database: typeof db,
  workspaceId: string,
  input: { description?: string; key: string; name: string; permissionIds: string[] },
  actor: { membershipId: string; userId: string },
) {
  const admin = await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  assertRoleKeyAllowed(input.key);
  await validateGrants(database, admin.permissions, input.permissionIds);
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof db;
  const [role] = await database.insert(roles).values({ description: input.description, key: input.key, name: input.name, workspaceId }).returning();

  if (!role) {
    throw new Error("role_create_failed");
  }

  if (input.permissionIds.length > 0) {
    await database.insert(rolePermissions).values(input.permissionIds.map((permissionId) => ({ permissionId, roleId: role.id }))).onConflictDoNothing();
  }

  await createAuditLog(database, {
    action: "role.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: role.id,
    resourceType: "role",
    workspaceId,
  });

  return role;
  });
}

export async function updateRole(
  database: typeof db,
  workspaceId: string,
  roleId: string,
  input: { description?: string; name?: string; permissionIds?: string[] },
  actor: { membershipId: string; userId: string },
) {
  const admin = await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  if (input.permissionIds) await validateGrants(database, admin.permissions, input.permissionIds);
  return database.transaction(async (tx) => {
  const database = tx as unknown as typeof db;
  const [existing] = await database.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.workspaceId, workspaceId))).limit(1);

  if (!existing) {
    throw notFound("role_not_found");
  }

  if (["owner", "admin"].includes(existing.key) || (input.permissionIds !== undefined && roleId === admin.membership.roleId)) {
    throw forbidden("privileged_or_own_role_is_protected");
  }

  const [role] = await database
    .update(roles)
    .set({ description: input.description, name: input.name, updatedAt: new Date() })
    .where(eq(roles.id, roleId))
    .returning();

  if (!role) {
    throw new Error("role_update_failed");
  }

  if (input.permissionIds) {
    await database.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    if (input.permissionIds.length > 0) {
      await database.insert(rolePermissions).values(input.permissionIds.map((permissionId) => ({ permissionId, roleId }))).onConflictDoNothing();
    }
  }

  await createAuditLog(database, {
    action: "role.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: input,
    resourceId: roleId,
    resourceType: "role",
    workspaceId,
  });

  return role;
  });
}

export async function deleteRole(database: typeof db, workspaceId: string, roleId: string, actor: { membershipId: string; userId: string }) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const [existing] = await database.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.workspaceId, workspaceId))).limit(1);

  if (!existing) {
    throw notFound("role_not_found");
  }

  if (existing.isSystem) {
    throw forbidden("system_role_is_protected");
  }

  const [assigned] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(eq(workspaceMemberships.roleId, roleId)).limit(1);
  if (assigned) throw forbidden("role_is_in_use");

  await database.delete(roles).where(eq(roles.id, roleId));
  await createAuditLog(database, {
    action: "role.delete",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: roleId,
    resourceType: "role",
    workspaceId,
  });
}
