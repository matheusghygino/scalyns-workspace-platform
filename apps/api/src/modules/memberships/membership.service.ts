import { and, eq } from "drizzle-orm";
import { roles, users, workspaceMemberships, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { forbidden, notFound } from "../../shared/http/errors.js";

export async function listMemberships(database: typeof db, workspaceId: string) {
  return database
    .select({ membership: workspaceMemberships, role: roles, user: { email: users.email, id: users.id, name: users.name, status: users.status } })
    .from(workspaceMemberships)
    .innerJoin(users, eq(workspaceMemberships.userId, users.id))
    .innerJoin(roles, eq(workspaceMemberships.roleId, roles.id))
    .where(eq(workspaceMemberships.workspaceId, workspaceId));
}

export async function updateMembership(
  database: typeof db,
  workspaceId: string,
  membershipId: string,
  input: { roleId?: string; status?: "active" | "invited" | "disabled" | "archived"; visibilityScope?: "self" | "team" | "workspace" },
  actor: { membershipId: string; userId: string },
) {
  const [membership] = await database.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.id, membershipId), eq(workspaceMemberships.workspaceId, workspaceId))).limit(1);

  if (!membership) {
    throw notFound("membership_not_found");
  }

  if (input.status && input.status !== "active") {
    await assertNotOnlyActiveOwner(database, workspaceId, membership.roleId);
  }

  const [updated] = await database
    .update(workspaceMemberships)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(workspaceMemberships.id, membershipId))
    .returning();

  await createAuditLog(database, {
    action: input.roleId ? "membership.role_update" : "membership.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: input,
    resourceId: membershipId,
    resourceType: "workspace_membership",
    workspaceId,
  });

  return updated;
}

async function assertNotOnlyActiveOwner(database: typeof db, workspaceId: string, roleId: string): Promise<void> {
  const [role] = await database.select().from(roles).where(eq(roles.id, roleId)).limit(1);

  if (role?.key !== "owner") {
    return;
  }

  const owners = await database
    .select({ id: workspaceMemberships.id })
    .from(workspaceMemberships)
    .innerJoin(roles, eq(workspaceMemberships.roleId, roles.id))
    .where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), eq(roles.key, "owner")));

  if (owners.length <= 1) {
    throw forbidden("cannot_remove_only_owner");
  }
}
