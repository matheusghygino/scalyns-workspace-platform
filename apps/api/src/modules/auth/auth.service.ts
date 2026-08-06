import { and, eq, gt, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { createDefaultPipeline, invitations, passwordResetTokens, sessions, teamMembers, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { copyDefaultRolesToWorkspace } from "../workspaces/workspace.bootstrap.js";
import { hashPassword, verifyPassword } from "../../shared/auth/passwords.js";
import { createOpaqueToken, hashToken } from "../../shared/auth/tokens.js";
import { conflict, forbidden, unauthorized } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function sessionExpiry(ttlDays: number): Date {
  return new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
}

export async function registerOwner(
  database: typeof db,
  input: { email: string; name: string; password: string; workspaceName: string },
  sessionTtlDays: number,
) {
  const [existingWorkspace] = await database.select({ id: workspaces.id }).from(workspaces).limit(1);
  if (existingWorkspace) {
    throw conflict("owner_registration_disabled");
  }

  const [existingUser] = await database.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);

  if (existingUser) {
    throw conflict("email_already_registered");
  }

  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const [user] = await d
      .insert(users)
      .values({ email: input.email, name: input.name, passwordHash: await hashPassword(input.password) })
      .returning();
    const [workspace] = await d
      .insert(workspaces)
      .values({ name: input.workspaceName, slug: `${slugify(input.workspaceName)}-${randomUUID().slice(0, 8)}` })
      .returning();
    if (!user || !workspace) {
      throw new Error("register_owner_failed");
    }
    const roleIdsByKey = await copyDefaultRolesToWorkspace(d, workspace.id);
    const ownerRoleId = roleIdsByKey.get("owner");

    if (!ownerRoleId) {
      throw new Error("owner_role_missing");
    }

    const [membership] = await d
      .insert(workspaceMemberships)
      .values({ roleId: ownerRoleId, userId: user.id, visibilityScope: "workspace", workspaceId: workspace.id })
      .returning();
    if (!membership) {
      throw new Error("owner_membership_failed");
    }

    await d.insert(workspaceApps).values([{ appKey: "crm", workspaceId: workspace.id }, { appKey: "erp", workspaceId: workspace.id }]).onConflictDoNothing();
    await createDefaultPipeline(d, { createdByMembershipId: membership.id, workspaceId: workspace.id });

    const session = await createSession(d, user.id, workspace.id, sessionTtlDays);
    const resolved = await resolveMembershipPermissions(d, membership.id);

    await createAuditLog(d, {
      action: "auth.register_owner",
      actorMembershipId: membership.id,
      actorUserId: user.id,
      resourceId: workspace.id,
      resourceType: "workspace",
      workspaceId: workspace.id,
    });

    return {
      cookie: session,
      payload: {
        currentWorkspace: workspace,
        permissions: resolved?.permissions ?? [],
        user: sanitizeUser(user),
        workspaces: [workspace],
      },
    };
  });
}

export async function login(database: typeof db, input: { email: string; password: string }, sessionTtlDays: number) {
  const [user] = await database.select().from(users).where(eq(users.email, input.email)).limit(1);

  if (!user || user.status !== "active" || !(await verifyPassword(user.passwordHash, input.password))) {
    throw unauthorized("invalid_credentials");
  }

  const userWorkspaces = await listUserWorkspaces(database, user.id);
  const currentWorkspace = userWorkspaces[0]?.workspace ?? null;
  const session = await createSession(database, user.id, currentWorkspace?.id ?? null, sessionTtlDays);
  const currentMembership = userWorkspaces[0]?.membershipId ? await resolveMembershipPermissions(database, userWorkspaces[0].membershipId) : null;

  await createAuditLog(database, {
    action: "auth.login",
    actorUserId: user.id,
    resourceId: user.id,
    resourceType: "user",
    workspaceId: currentWorkspace?.id ?? null,
  });

  return {
    cookie: session,
    payload: {
      currentWorkspace,
      permissions: currentMembership?.permissions ?? [],
      user: sanitizeUser(user),
      workspaces: userWorkspaces.map((row) => row.workspace),
    },
  };
}

export async function logout(database: typeof db, sessionId: string): Promise<void> {
  await database.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId));
}

export async function forgotPassword(database: typeof db, email: string): Promise<{ resetTokenLogged: boolean }> {
  const [user] = await database.select().from(users).where(eq(users.email, email)).limit(1);

  if (!user) {
    return { resetTokenLogged: false };
  }

  const token = createOpaqueToken();
  await database.insert(passwordResetTokens).values({
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    tokenHash: hashToken(token),
    userId: user.id,
  });
  console.info(`[auth] password reset token for ${email}: ${token}`);

  return { resetTokenLogged: true };
}

export async function resetPassword(database: typeof db, input: { token: string; password: string }): Promise<void> {
  const [resetToken] = await database
    .select()
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.tokenHash, hashToken(input.token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
    .limit(1);

  if (!resetToken) {
    throw forbidden("invalid_reset_token");
  }

  await database.update(users).set({ passwordHash: await hashPassword(input.password), updatedAt: new Date() }).where(eq(users.id, resetToken.userId));
  await database.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, resetToken.id));
  await database.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, resetToken.userId));
}

export async function acceptInvitation(database: typeof db, token: string, input: { name?: string; password?: string }, sessionTtlDays: number) {
  const [invitation] = await database
    .select()
    .from(invitations)
    .where(and(eq(invitations.tokenHash, hashToken(token)), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date())))
    .limit(1);

  if (!invitation) {
    throw forbidden("invalid_invitation");
  }

  let [user] = await database.select().from(users).where(eq(users.email, invitation.email)).limit(1);

  if (!user) {
    if (!input.name || !input.password) {
      throw forbidden("new_invited_user_requires_name_and_password");
    }

    [user] = await database
      .insert(users)
      .values({ email: invitation.email, name: input.name, passwordHash: await hashPassword(input.password) })
      .returning();
  }

  if (!user) {
    throw new Error("invited_user_failed");
  }

  const [membership] = await database
    .insert(workspaceMemberships)
    .values({ roleId: invitation.roleId, userId: user.id, visibilityScope: invitation.visibilityScope, workspaceId: invitation.workspaceId })
    .onConflictDoUpdate({
      target: [workspaceMemberships.workspaceId, workspaceMemberships.userId],
      set: { roleId: invitation.roleId, status: "active", updatedAt: new Date(), visibilityScope: invitation.visibilityScope },
    })
    .returning();

  if (!membership) {
    throw new Error("invitation_membership_failed");
  }

  if (invitation.teamId) {
    await database
      .insert(teamMembers)
      .values({ membershipId: membership.id, teamId: invitation.teamId, workspaceId: invitation.workspaceId })
      .onConflictDoNothing();
  }

  await database.update(invitations).set({ acceptedAt: new Date(), status: "accepted" }).where(eq(invitations.id, invitation.id));
  const session = await createSession(database, user.id, invitation.workspaceId, sessionTtlDays);
  const resolved = await resolveMembershipPermissions(database, membership.id);

  await createAuditLog(database, {
    action: "invitation.accept",
    actorMembershipId: membership.id,
    actorUserId: user.id,
    resourceId: invitation.id,
    resourceType: "invitation",
    workspaceId: invitation.workspaceId,
  });

  return {
    cookie: session,
    payload: {
      currentWorkspaceId: invitation.workspaceId,
      permissions: resolved?.permissions ?? [],
      user: sanitizeUser(user),
    },
  };
}

export async function getMe(database: typeof db, userId: string, currentWorkspaceId: string | null) {
  const [user] = await database.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!user) {
    throw unauthorized("invalid_session");
  }

  const currentMembership = currentWorkspaceId ? (await database.select().from(workspaceMemberships).where(and(eq(workspaceMemberships.userId, user.id), eq(workspaceMemberships.workspaceId, currentWorkspaceId), eq(workspaceMemberships.status, "active"))).limit(1))[0] : null;
  const resolvedPermissions = currentMembership ? await resolveMembershipPermissions(database, currentMembership.id) : null;

  return {
    currentWorkspaceId,
    membership: resolvedPermissions?.membership ?? null,
    permissions: resolvedPermissions?.permissions ?? [],
    user: sanitizeUser(user),
    workspaces: (await listUserWorkspaces(database, user.id)).map((row) => row.workspace),
  };
}

async function createSession(database: typeof db, userId: string, currentWorkspaceId: string | null, ttlDays: number) {
  const token = createOpaqueToken();
  const expiresAt = sessionExpiry(ttlDays);
  const [session] = await database
    .insert(sessions)
    .values({ currentWorkspaceId, expiresAt, tokenHash: hashToken(token), userId })
    .returning();

  if (!session) {
    throw new Error("session_create_failed");
  }

  return { expiresAt, id: session.id, token };
}

async function listUserWorkspaces(database: typeof db, userId: string) {
  return database
    .select({ membershipId: workspaceMemberships.id, workspace: workspaces })
    .from(workspaceMemberships)
    .innerJoin(workspaces, eq(workspaceMemberships.workspaceId, workspaces.id))
    .where(and(eq(workspaceMemberships.userId, userId), eq(workspaceMemberships.status, "active")));
}

function sanitizeUser(user: typeof users.$inferSelect) {
  return { email: user.email, id: user.id, name: user.name, status: user.status };
}
