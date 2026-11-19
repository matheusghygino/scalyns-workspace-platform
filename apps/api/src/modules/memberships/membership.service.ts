import { and, eq, inArray, isNull } from "drizzle-orm";
import { membershipAppGrants, roles, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { assertWorkspaceAdmin, requireTenantRole } from "../../shared/rbac/admin-access.js";
import { assertRoleAssignment } from "../../shared/rbac/admin-policy.js";
import type { ProductAppKey } from "../../shared/rbac/app-keys.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";

export async function listMemberships(database: typeof db, workspaceId: string) {
  const rows = await database.select({ membership: workspaceMemberships, role: roles, user: { email: users.email, id: users.id, name: users.name, status: users.status } })
    .from(workspaceMemberships).innerJoin(users, eq(workspaceMemberships.userId, users.id))
    .innerJoin(roles, and(eq(workspaceMemberships.roleId, roles.id), eq(roles.workspaceId, workspaceId)))
    .where(eq(workspaceMemberships.workspaceId, workspaceId));
  const grants = await database.select({ appKey: membershipAppGrants.appKey, membershipId: membershipAppGrants.membershipId })
    .from(membershipAppGrants)
    .where(and(eq(membershipAppGrants.workspaceId, workspaceId), isNull(membershipAppGrants.revokedAt)));
  return rows.map((row) => ({ ...row, appKeys: grants.filter((grant) => grant.membershipId === row.membership.id).map((grant) => grant.appKey).sort() }));
}

export async function updateMembership(database: typeof db, workspaceId: string, membershipId: string,
  input: { roleId?: string; status?: "active" | "invited" | "disabled" | "archived"; visibilityScope?: "self" | "team" | "workspace" },
  actor: { membershipId: string; userId: string }) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    // Serialize all owner mutations, including demotions, on one tenant row.
    await d.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    const admin = await assertWorkspaceAdmin(d, workspaceId, actor.membershipId);
    const [membership] = await d.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.workspaceId, workspaceId))).for("update");
    if (!membership) throw notFound("membership_not_found");
    const currentRole = await requireTenantRole(d, workspaceId, membership.roleId);
    const nextRole = input.roleId ? await requireTenantRole(d, workspaceId, input.roleId) : currentRole;
    assertRoleAssignment({ actorMembershipId: actor.membershipId, actorRoleKey: admin.roleKey, targetMembershipId: membershipId, currentRoleKey: currentRole.key, nextRoleKey: nextRole.key, roleChanged: nextRole.id !== membership.roleId });
    const removingOwner = currentRole.key === "owner" && membership.status === "active" && membership.archivedAt === null && (nextRole.key !== "owner" || (input.status !== undefined && input.status !== "active"));
    if (removingOwner) {
      const owners = await d.select({ id: workspaceMemberships.id }).from(workspaceMemberships)
        .innerJoin(roles, and(eq(workspaceMemberships.roleId, roles.id), eq(roles.workspaceId, workspaceId), eq(roles.key, "owner"), eq(roles.isSystem, true)))
        .where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)));
      if (owners.length <= 1) throw forbidden("cannot_remove_only_owner");
    }
    const [updated] = await d.update(workspaceMemberships).set({ ...input, archivedAt: input.status === "archived" ? new Date() : input.status === "active" ? null : undefined, updatedAt: new Date() })
      .where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.workspaceId, workspaceId))).returning();
    await createAuditLog(d, { action: input.roleId ? "membership.role_update" : "membership.update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...input, previousRoleId: membership.roleId, previousStatus: membership.status }, resourceId: membershipId, resourceType: "workspace_membership", workspaceId });
    return updated;
  });
}

export async function updateMembershipApps(
  database: typeof db,
  workspaceId: string,
  membershipId: string,
  input: { grants: Partial<Record<ProductAppKey, boolean>> },
  actor: { membershipId: string; userId: string },
) {
  const entries = Object.entries(input.grants).filter((entry): entry is [ProductAppKey, boolean] => (entry[0] === "crm" || entry[0] === "erp") && typeof entry[1] === "boolean");
  if (!entries.length) throw badRequest("app_grant_required");
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    await d.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    const admin = await assertWorkspaceAdmin(d, workspaceId, actor.membershipId);
    const [membership] = await d.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.workspaceId, workspaceId))).for("update");
    if (!membership) throw notFound("membership_not_found");
    const targetRole = await requireTenantRole(d, workspaceId, membership.roleId);
    if (admin.roleKey !== "owner" && ["owner", "admin"].includes(targetRole.key)) throw forbidden("privileged_membership_app_protection");
    if (admin.roleKey !== "owner") {
      const actorAccess = await resolveMembershipPermissions(d, actor.membershipId);
      if (!actorAccess || entries.some(([appKey]) => !actorAccess.appKeys.includes(appKey))) throw forbidden("app_grant_not_delegable");
    }
    const enabled = await d.select({ appKey: workspaceApps.appKey }).from(workspaceApps).where(and(eq(workspaceApps.workspaceId, workspaceId), eq(workspaceApps.status, "enabled"), inArray(workspaceApps.appKey, entries.map(([appKey]) => appKey))));
    if (enabled.length !== entries.length) throw badRequest("app_unavailable");
    const now = new Date();
    for (const [appKey, allowed] of entries) {
      if (allowed) {
        await d.insert(membershipAppGrants).values({ appKey, grantedByMembershipId: actor.membershipId, membershipId, source: "admin", workspaceId })
          .onConflictDoUpdate({ target: [membershipAppGrants.workspaceId, membershipAppGrants.membershipId, membershipAppGrants.appKey], set: { grantedAt: now, grantedByMembershipId: actor.membershipId, revokedAt: null, source: "admin" } });
      } else {
        await d.update(membershipAppGrants).set({ revokedAt: now }).where(and(eq(membershipAppGrants.workspaceId, workspaceId), eq(membershipAppGrants.membershipId, membershipId), eq(membershipAppGrants.appKey, appKey), isNull(membershipAppGrants.revokedAt)));
      }
    }
    await createAuditLog(d, { action: "membership.app_grants_update", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { grants: input.grants }, resourceId: membershipId, resourceType: "workspace_membership", workspaceId });
    const grants = await d.select({ appKey: membershipAppGrants.appKey }).from(membershipAppGrants).where(and(eq(membershipAppGrants.workspaceId, workspaceId), eq(membershipAppGrants.membershipId, membershipId), isNull(membershipAppGrants.revokedAt)));
    return { appKeys: grants.map((grant) => grant.appKey).sort(), membershipId };
  });
}
