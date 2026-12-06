import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { seedNativePipelines, invitations, membershipAppGrants, reconciliationConfigs, sessions, teams, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { copyDefaultRolesToWorkspace } from "./workspace.bootstrap.js";
import { createOpaqueToken, hashToken } from "../../shared/auth/tokens.js";
import type { ApiEnv } from "../../shared/env.js";
import { platformAppUrl, sendPlatformInvitationEmail } from "../../shared/email/platform.js";
import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { assertWorkspaceAdmin, requireTenantRole } from "../../shared/rbac/admin-access.js";
import { assertRoleAssignment } from "../../shared/rbac/admin-policy.js";
import { invitationAppsForSource, isProductAppKey, type InvitationSourceApp } from "../../shared/rbac/app-keys.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";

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
    .where(and(eq(workspaceMemberships.userId, userId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt), eq(workspaces.status, "active"), isNull(workspaces.archivedAt)));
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
    await d.insert(membershipAppGrants).values(["crm", "erp"].map((appKey) => ({ appKey, grantedByMembershipId: membership.id, membershipId: membership.id, source: "bootstrap", workspaceId: workspace.id }))).onConflictDoNothing();
    await seedNativePipelines(d, workspace.id, membership.id);
    await d.insert(reconciliationConfigs).values({ workspaceId: workspace.id, mode: "assisted", rules: {} }).onConflictDoNothing();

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
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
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
  const admin = await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  if (admin.roleKey !== "owner") throw forbidden("workspace_owner_required");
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
    .select({ id: workspaceMemberships.id })
    .from(workspaceMemberships)
    .innerJoin(workspaces, and(eq(workspaces.id, workspaceMemberships.workspaceId), eq(workspaces.status, "active"), isNull(workspaces.archivedAt)))
    .where(and(eq(workspaceMemberships.workspaceId, input.workspaceId), eq(workspaceMemberships.userId, input.userId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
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
  input: { appKeys: string[]; email: string; roleId: string; teamId?: string; visibilityScope: "self" | "team" | "workspace" },
  actor: { membershipId: string; userId: string },
  env: ApiEnv,
  sourceApp: InvitationSourceApp = "workspace",
) {
  const admin = await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const role = await requireTenantRole(database, workspaceId, input.roleId);
  assertRoleAssignment({ actorMembershipId: actor.membershipId, actorRoleKey: admin.roleKey, nextRoleKey: role.key, roleChanged: true });
  if (input.teamId) {
    const [team] = await database.select({ id: teams.id }).from(teams).where(and(eq(teams.id, input.teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt))).limit(1);
    if (!team) throw notFound("team_not_found");
  }
  const appKeys = invitationAppsForSource(sourceApp, input.appKeys);
  if (!appKeys.length) throw badRequest("invitation_app_required");
  const enabledApps = await database.select({ appKey: workspaceApps.appKey }).from(workspaceApps).where(and(eq(workspaceApps.workspaceId, workspaceId), eq(workspaceApps.status, "enabled"), inArray(workspaceApps.appKey, appKeys)));
  if (enabledApps.length !== appKeys.length) throw badRequest("invitation_app_unavailable");
  if (admin.roleKey !== "owner") {
    const actorAccess = await resolveMembershipPermissions(database, actor.membershipId);
    if (!actorAccess || appKeys.some((appKey) => !actorAccess.appKeys.includes(appKey))) throw forbidden("invitation_app_not_delegable");
  }
  const token = createOpaqueToken();
  const [invitation] = await database
    .insert(invitations)
    .values({
      appKeys,
      createdByMembershipId: actor.membershipId,
      email: input.email,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      roleId: input.roleId,
      sourceApp,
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
  const acceptUrl = invitationAcceptUrl(env, sourceApp, token);
  await sendPlatformInvitationEmail(env, { acceptUrl, appKeys, invitedByName: actorUser?.name, invitedEmail: input.email, sourceApp, workspaceName: workspace?.name ?? "your workspace" });
  await createAuditLog(database, {
    action: "invitation.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { appKeys, sourceApp },
    resourceId: invitation.id,
    resourceType: "invitation",
    workspaceId,
  });

  return { ...invitation, token: env.nodeEnv === "production" ? undefined : token };
}

export async function listPendingInvitations(database: typeof db, workspaceId: string) {
  return database
    .select({
      id: invitations.id,
      appKeys: invitations.appKeys,
      createdAt: invitations.createdAt,
      createdByMembershipId: invitations.createdByMembershipId,
      email: invitations.email,
      expiresAt: invitations.expiresAt,
      roleId: invitations.roleId,
      sourceApp: invitations.sourceApp,
      teamId: invitations.teamId,
      visibilityScope: invitations.visibilityScope,
    })
    .from(invitations)
    .where(and(eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date())))
    .orderBy(desc(invitations.createdAt));
}

export async function revokeInvitation(database: typeof db, workspaceId: string, invitationId: string, actor: { membershipId: string; userId: string }) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const [invitation] = await database
    .update(invitations)
    .set({ revokedAt: new Date(), status: "revoked" })
    .where(and(eq(invitations.id, invitationId), eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending")))
    .returning();
  if (!invitation) throw notFound("invitation_not_found");
  await createAuditLog(database, { action: "invitation.revoke", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: invitation.id, resourceType: "invitation", workspaceId });
}

export async function resendInvitation(database: typeof db, workspaceId: string, invitationId: string, actor: { membershipId: string; userId: string }, env: ApiEnv) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const [invitation] = await database.select().from(invitations).where(and(eq(invitations.id, invitationId), eq(invitations.workspaceId, workspaceId), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date()))).limit(1);
  if (!invitation) throw notFound("invitation_not_found");
  const appKeys = (invitation.appKeys ?? []).filter(isProductAppKey);
  if (!appKeys.length) throw badRequest("invitation_reissue_required");
  const enabledApps = await database.select({ appKey: workspaceApps.appKey }).from(workspaceApps).where(and(eq(workspaceApps.workspaceId, workspaceId), eq(workspaceApps.status, "enabled"), inArray(workspaceApps.appKey, appKeys)));
  if (enabledApps.length !== appKeys.length) throw badRequest("invitation_app_unavailable");
  const sourceApp: InvitationSourceApp = invitation.sourceApp === "crm" || invitation.sourceApp === "erp" ? invitation.sourceApp : "workspace";
  const token = createOpaqueToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await database.update(invitations).set({ expiresAt, tokenHash: hashToken(token) }).where(and(eq(invitations.id, invitation.id), eq(invitations.status, "pending")));
  const [[workspace], [actorUser]] = await Promise.all([
    database.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1),
    database.select({ name: users.name }).from(users).where(eq(users.id, actor.userId)).limit(1),
  ]);
  await sendPlatformInvitationEmail(env, { acceptUrl: invitationAcceptUrl(env, sourceApp, token), appKeys, invitedByName: actorUser?.name, invitedEmail: invitation.email, sourceApp, workspaceName: workspace?.name ?? "your workspace" });
  await createAuditLog(database, { action: "invitation.resend", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { appKeys, sourceApp }, resourceId: invitation.id, resourceType: "invitation", workspaceId });
  return { ...invitation, expiresAt, token: env.nodeEnv === "production" ? undefined : token };
}

function invitationAcceptUrl(env: ApiEnv, sourceApp: InvitationSourceApp, token: string) {
  const configured = sourceApp === "crm" ? env.crmPublicUrl : sourceApp === "erp" ? env.erpPublicUrl : undefined;
  const accept = new URL(configured?.trim() || platformAppUrl(env));
  accept.searchParams.set("invitation", token);
  return accept.href;
}
