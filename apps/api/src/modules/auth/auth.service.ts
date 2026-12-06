import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { seedNativePipelines, invitations, membershipAppGrants, passwordResetTokens, sessions, teamMembers, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { copyDefaultRolesToWorkspace } from "../workspaces/workspace.bootstrap.js";
import { hashPassword, verifyPassword } from "../../shared/auth/passwords.js";
import { createOpaqueToken, hashToken } from "../../shared/auth/tokens.js";
import { platformAppUrl, sendPlatformPasswordResetEmail } from "../../shared/email/platform.js";
import type { ApiEnv } from "../../shared/env.js";
import { conflict, forbidden, unauthorized } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { isProductAppKey } from "../../shared/rbac/app-keys.js";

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
    await d.insert(membershipAppGrants).values(["crm", "erp"].map((appKey) => ({ appKey, grantedByMembershipId: membership.id, membershipId: membership.id, source: "bootstrap", workspaceId: workspace.id }))).onConflictDoNothing();
    await seedNativePipelines(d, workspace.id, membership.id);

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

export type PasswordResetSourceApp = "crm" | "erp" | "workspace";

const passwordResetTtlMinutes = 60;

export async function forgotPassword(
  database: typeof db,
  input: { email: string; sourceApp?: PasswordResetSourceApp },
  env: ApiEnv,
): Promise<{ requested: true }> {
  const [user] = await database.select().from(users).where(eq(users.email, input.email)).limit(1);

  // Only active accounts can receive reset credentials. The response stays
  // identical for unknown, disabled or archived accounts to prevent enumeration.
  if (!user || user.status !== "active" || user.archivedAt) {
    return { requested: true };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + passwordResetTtlMinutes * 60 * 1000);
  const token = createOpaqueToken();

  await database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    // A new request invalidates any previous unused link.
    await d.update(passwordResetTokens).set({ usedAt: now }).where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await d.insert(passwordResetTokens).values({ expiresAt, tokenHash: hashToken(token), userId: user.id });
    await createAuditLog(d, {
      action: "auth.password_reset_requested",
      actorUserId: user.id,
      resourceId: user.id,
      resourceType: "user",
    });
  });

  // The reset credential must only be delivered by a configured private delivery channel.
  // In particular it must never be exposed through application/access logs.
  // Delivery is detached so response timing does not reveal whether the account exists.
  void sendPlatformPasswordResetEmail(env, {
    expiresInMinutes: passwordResetTtlMinutes,
    resetUrl: passwordResetUrl(env, input.sourceApp ?? "workspace", token),
    toEmail: user.email,
    userName: user.name,
  }).catch((error: unknown) => {
    console.error("[auth] password reset email delivery failed", { error: error instanceof Error ? error.message : String(error) });
  });

  return { requested: true };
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

  const [user] = await database.select().from(users).where(eq(users.id, resetToken.userId)).limit(1);
  if (!user || user.status !== "active" || user.archivedAt) {
    throw forbidden("invalid_reset_token");
  }

  const passwordHash = await hashPassword(input.password);

  await database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const now = new Date();
    const consumed = await d
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(and(eq(passwordResetTokens.id, resetToken.id), isNull(passwordResetTokens.usedAt)))
      .returning({ id: passwordResetTokens.id });
    if (!consumed.length) throw forbidden("invalid_reset_token");

    await d.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, user.id));
    await d.update(passwordResetTokens).set({ usedAt: now }).where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await d.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));
    await createAuditLog(d, {
      action: "auth.password_reset",
      actorUserId: user.id,
      resourceId: user.id,
      resourceType: "user",
    });
  });
}

function passwordResetUrl(env: ApiEnv, sourceApp: PasswordResetSourceApp, token: string): string {
  const configured = sourceApp === "crm" ? env.crmPublicUrl : sourceApp === "erp" ? env.erpPublicUrl : env.workspacePublicUrl;
  const url = new URL(configured?.trim() || platformAppUrl(env));
  url.searchParams.set("reset", token);
  return url.href;
}

export async function acceptInvitation(database: typeof db, token: string, input: { name?: string; password?: string }, sessionTtlDays: number) {
  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    const [invitation] = await d
      .select()
      .from(invitations)
      .where(and(eq(invitations.tokenHash, hashToken(token)), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date())))
      .for("update");

    if (!invitation) {
      throw forbidden("invalid_invitation");
    }

    const appKeys = [...new Set((invitation.appKeys ?? []).filter(isProductAppKey))];
    if (!appKeys.length) throw forbidden("invitation_reissue_required");
    const enabledApps = await d.select({ appKey: workspaceApps.appKey }).from(workspaceApps)
      .where(and(eq(workspaceApps.workspaceId, invitation.workspaceId), eq(workspaceApps.status, "enabled"), inArray(workspaceApps.appKey, appKeys)));
    if (enabledApps.length !== appKeys.length) throw forbidden("invitation_app_unavailable");

    let [user] = await d.select().from(users).where(eq(users.email, invitation.email)).limit(1);

    if (!user) {
      if (!input.name || !input.password) {
        throw forbidden("new_invited_user_requires_name_and_password");
      }

      [user] = await d
        .insert(users)
        .values({ email: invitation.email, emailVerifiedAt: new Date(), name: input.name, passwordHash: await hashPassword(input.password) })
        .returning();
    } else {
      if (user.status !== "active" || user.archivedAt) throw forbidden("user_disabled");
      if (!input.password || !(await verifyPassword(user.passwordHash, input.password))) throw forbidden("invalid_credentials");
    }

    if (!user) {
      throw new Error("invited_user_failed");
    }

    let [membership] = await d
      .select()
      .from(workspaceMemberships)
      .where(and(eq(workspaceMemberships.workspaceId, invitation.workspaceId), eq(workspaceMemberships.userId, user.id)))
      .for("update");

    if (membership) {
      // Acceptance only adds product access. Role, visibility, teams and owner status stay untouched.
      if (membership.status !== "active" || membership.archivedAt) throw forbidden("membership_reactivation_required");
    } else {
      [membership] = await d
        .insert(workspaceMemberships)
        .values({ roleId: invitation.roleId, userId: user.id, visibilityScope: invitation.visibilityScope, workspaceId: invitation.workspaceId })
        .returning();

      if (membership && invitation.teamId) {
        await d
          .insert(teamMembers)
          .values({ membershipId: membership.id, teamId: invitation.teamId, workspaceId: invitation.workspaceId })
          .onConflictDoNothing();
      }
    }

    if (!membership) {
      throw new Error("invitation_membership_failed");
    }

    const now = new Date();
    for (const appKey of appKeys) {
      await d
        .insert(membershipAppGrants)
        .values({
          appKey,
          grantedByMembershipId: invitation.createdByMembershipId,
          invitationId: invitation.id,
          membershipId: membership.id,
          source: "invitation",
          workspaceId: invitation.workspaceId,
        })
        .onConflictDoUpdate({
          target: [membershipAppGrants.workspaceId, membershipAppGrants.membershipId, membershipAppGrants.appKey],
          set: { grantedAt: now, grantedByMembershipId: invitation.createdByMembershipId, invitationId: invitation.id, revokedAt: null, source: "invitation" },
        });
    }

    const accepted = await d
      .update(invitations)
      .set({ acceptedAt: now, status: "accepted" })
      .where(and(eq(invitations.id, invitation.id), eq(invitations.status, "pending")))
      .returning({ id: invitations.id });
    if (!accepted.length) throw conflict("invitation_already_used");

    const session = await createSession(d, user.id, invitation.workspaceId, sessionTtlDays);
    const resolved = await resolveMembershipPermissions(d, membership.id);

    await createAuditLog(d, {
      action: "invitation.accept",
      actorMembershipId: membership.id,
      actorUserId: user.id,
      metadata: { appKeys },
      resourceId: invitation.id,
      resourceType: "invitation",
      workspaceId: invitation.workspaceId,
    });

    return {
      cookie: session,
      payload: {
        currentWorkspaceId: invitation.workspaceId,
        appKeys: resolved?.appKeys ?? [],
        permissions: resolved?.permissions ?? [],
        user: sanitizeUser(user),
      },
    };
  });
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
    appKeys: resolvedPermissions?.appKeys ?? [],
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
    .innerJoin(workspaces, and(eq(workspaceMemberships.workspaceId, workspaces.id), eq(workspaces.status, "active"), isNull(workspaces.archivedAt)))
    .where(and(eq(workspaceMemberships.userId, userId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)));
}

function sanitizeUser(user: typeof users.$inferSelect) {
  return { email: user.email, id: user.id, name: user.name, status: user.status };
}
