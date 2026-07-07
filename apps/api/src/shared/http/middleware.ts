import { and, eq, gt, isNull } from "drizzle-orm";
import { sessions, users, workspaceMemberships } from "@scalyns/db";

import { hashToken } from "../auth/tokens.js";
import { hasPermission, resolveMembershipPermissions } from "../rbac/permissions.js";
import { sessionCookieName, parseCookies } from "./cookies.js";
import { requireCsrf } from "./csrf.js";
import { forbidden, unauthorized } from "./errors.js";
import type { RequestContext } from "./context.js";

export async function requireAuth(context: RequestContext): Promise<void> {
  if (context.auth) {
    return;
  }

  const token = parseCookies(context.request.headers.cookie).get(sessionCookieName);

  if (!token) {
    throw unauthorized("missing_session");
  }

  const [row] = await context.db
    .select({
      currentWorkspaceId: sessions.currentWorkspaceId,
      sessionId: sessions.id,
      userEmail: users.email,
      userId: users.id,
      userName: users.name,
      userStatus: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || row.userStatus !== "active") {
    throw unauthorized("invalid_session");
  }

  await context.db.update(sessions).set({ lastUsedAt: new Date() }).where(eq(sessions.id, row.sessionId));

  context.auth = {
    currentWorkspaceId: row.currentWorkspaceId,
    permissions: [],
    sessionId: row.sessionId,
    user: { id: row.userId, email: row.userEmail, name: row.userName, status: row.userStatus },
  };

  requireCsrf(context);
}

export async function requireWorkspace(context: RequestContext): Promise<void> {
  await requireAuth(context);

  const workspaceId = context.request.headers["x-workspace-id"]?.toString() ?? context.auth?.currentWorkspaceId;

  if (!workspaceId || !context.auth) {
    throw forbidden("missing_workspace");
  }

  const [membership] = await context.db
    .select()
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspaceId),
        eq(workspaceMemberships.userId, context.auth.user.id),
        eq(workspaceMemberships.status, "active"),
      ),
    )
    .limit(1);

  if (!membership) {
    throw forbidden("workspace_access_denied");
  }

  const resolved = await resolveMembershipPermissions(context.db, membership.id);

  if (!resolved) {
    throw forbidden("workspace_access_denied");
  }

  context.workspace = {
    id: workspaceId,
    membership: {
      id: resolved.membership.id,
      roleId: resolved.membership.roleId,
      visibilityScope: resolved.membership.visibilityScope,
    },
    permissions: resolved.permissions,
  };
  context.auth.permissions = resolved.permissions;
}

export async function requirePermission(context: RequestContext, permission: string): Promise<void> {
  await requireWorkspace(context);

  if (!context.workspace || !hasPermission(context.workspace.permissions, permission)) {
    throw forbidden("permission_denied");
  }
}
