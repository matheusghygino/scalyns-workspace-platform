import { and, eq, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createDefaultPipeline, invitations, sessions, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { copyDefaultRolesToWorkspace } from "./workspace.bootstrap.js";
import { createOpaqueToken, hashToken } from "../../shared/auth/tokens.js";
import type { ApiEnv } from "../../shared/env.js";
import { platformAppUrl, sendPlatformInvitationEmail } from "../../shared/email/platform.js";
import { forbidden, notFound } from "../../shared/http/errors.js";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function listWorkspaces(database: typeof db, userId: string) {
  return database
    .select({ membership: workspaceMemberships, workspace: workspaces })
    .from(workspaceMemberships)
    .innerJoin(workspaces, eq(workspaceMemberships.workspaceId, workspaces.id))
    .where(and(eq(workspaceMemberships.userId, userId), eq(workspaceMemberships.status, "active"), isNull(workspaces.archivedAt)));
}

export async function createWorkspace(database: typeof db, input: { name: string }, actor: { userId: string; sessionId: string }) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const [workspace] = await d
      .insert(workspaces)
      .values({ name: input.name, slug: `${slugify(input.name)}-${randomUUID().slice(0, 8)}` })
      .returning();
    if (!workspace) {
      throw new Error("workspace_create_failed");
    }
    const roleIdsByKey = await copyDefaultRolesToWorkspace(d, workspace.id);
    const ownerRoleId = roleIdsByKey.get("owner");

    if (!ownerRoleId) {
      throw new Error("owner_role_missing");
    }

    const [membership] = await d
      .insert(workspaceMemberships)
      .values({ roleId: ownerRoleId, userId: actor.userId, visibilityScope: "workspace", workspaceId: workspace.id })
      .returning();
    if (!membership) {
      throw new Error("workspace_membership_create_failed");
    }

    await d.update(sessions).set({ currentWorkspaceId: workspace.id }).where(eq(sessions.id, actor.sessionId));

    await d.insert(workspaceApps).values([{ appKey: "crm", workspaceId: workspace.id }, { appKey: "erp", workspaceId: workspace.id }]).onConflictDoNothing();
    await createDefaultPipeline(d, { createdByMembershipId: membership.id, workspaceId: workspace.id });

    await createAuditLog(d, {
      action: "workspace.create",
      actorMembershipId: membership.id,
      actorUserId: actor.userId,
      resourceId: workspace.id,
      resourceType: "workspace",
      workspaceId: workspace.id,
    });

    return workspace;
  });
}

export async function listWorkspaceApps(database: typeof db, workspaceId: string) {
  return database.select().from(workspaceApps).where(and(eq(workspaceApps.workspaceId, workspaceId), eq(workspaceApps.status, "enabled")));
}

export async function updateWorkspace(database: typeof db, workspaceId: string, input: { name?: string; slug?: string }, actor: { membershipId: string; userId: string }) {
  const [workspace] = await database
    .update(workspaces)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!workspace) {
    throw notFound("workspace_not_found");
  }

  await createAuditLog(database, {
    action: "workspace.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: input,
    resourceId: workspace.id,
    resourceType: "workspace",
    workspaceId: workspace.id,
  });

  return workspace;
}

export async function archiveWorkspace(database: typeof db, workspaceId: string, actor: { membershipId: string; userId: string }) {
  const [workspace] = await database
    .update(workspaces)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!workspace) {
    throw notFound("workspace_not_found");
  }

  await database.update(sessions).set({ currentWorkspaceId: null }).where(eq(sessions.currentWorkspaceId, workspaceId));

  await createAuditLog(database, {
    action: "workspace.archive",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: workspace.id,
    resourceType: "workspace",
    workspaceId: workspace.id,
  });

  return { ok: true };
}

export async function switchWorkspace(database: typeof db, input: { sessionId: string; userId: string; workspaceId: string }) {
  const [membership] = await database
    .select()
    .from(workspaceMemberships)
    .where(and(eq(workspaceMemberships.workspaceId, input.workspaceId), eq(workspaceMemberships.userId, input.userId), eq(workspaceMemberships.status, "active")))
    .limit(1);

  if (!membership) {
    throw forbidden("workspace_access_denied");
  }

  await database.update(sessions).set({ currentWorkspaceId: input.workspaceId }).where(eq(sessions.id, input.sessionId));

  return { currentWorkspaceId: input.workspaceId };
}

export async function createInvitation(
  database: typeof db,
  workspaceId: string,
  input: { email: string; roleId: string; teamId?: string; visibilityScope: "self" | "team" | "workspace" },
  actor: { membershipId: string; userId: string },
  env: ApiEnv,
) {
  const token = createOpaqueToken();
  const [invitation] = await database
    .insert(invitations)
    .values({
      createdByMembershipId: actor.membershipId,
      email: input.email,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      roleId: input.roleId,
      teamId: input.teamId,
      tokenHash: hashToken(token),
      visibilityScope: input.visibilityScope,
      workspaceId,
    })
    .returning();

  if (!invitation) {
    throw new Error("invitation_create_failed");
  }

  const [[workspace], [actorUser]] = await Promise.all([
    database.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1),
    database.select({ name: users.name }).from(users).where(eq(users.id, actor.userId)).limit(1),
  ]);
  const acceptUrl = `${platformAppUrl(env).replace(/\/$/, "")}/?invitation=${encodeURIComponent(token)}`;
  console.info(`[auth] invitation link for ${input.email}: ${acceptUrl}`);
  await sendPlatformInvitationEmail(env, { acceptUrl, invitedByName: actorUser?.name, invitedEmail: input.email, workspaceName: workspace?.name ?? "your workspace" });
  await createAuditLog(database, {
    action: "invitation.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: invitation.id,
    resourceType: "invitation",
    workspaceId,
  });

  return { ...invitation, token: env.nodeEnv === "production" ? undefined : token };
}
