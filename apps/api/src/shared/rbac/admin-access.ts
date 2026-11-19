import { and, eq } from "drizzle-orm";
import { roles, type db } from "@scalyns/db";

import { forbidden, notFound } from "../http/errors.js";
import { resolveMembershipPermissions } from "./permissions.js";

export async function assertWorkspaceAdmin(database: typeof db, workspaceId: string, membershipId: string) {
  const resolved = await resolveMembershipPermissions(database, membershipId);
  if (!resolved || resolved.membership.workspaceId !== workspaceId || !resolved.isAdmin) throw forbidden("workspace_admin_required");
  return resolved;
}

export async function requireTenantRole(database: typeof db, workspaceId: string, roleId: string) {
  const [role] = await database.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.workspaceId, workspaceId))).limit(1);
  if (!role) throw notFound("role_not_found");
  return role;
}
