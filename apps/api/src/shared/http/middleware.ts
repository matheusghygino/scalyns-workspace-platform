import { and, eq, gt, isNull } from "drizzle-orm";
import { demoSessions, sessions, users, workspaceMemberships } from "@scalyns/db";
import { assertDemoRoute } from "../../modules/demo/demo.policy.js";

import { hashToken } from "../auth/tokens.js";
import { requiredProductApp } from "../rbac/app-routes.js";
import { hasPermission, resolveMembershipPermissions } from "../rbac/permissions.js";
import { getSessionCookieName, parseCookies } from "./cookies.js";
import { requireCsrf } from "./csrf.js";
import { forbidden, unauthorized } from "./errors.js";
import type { RequestContext } from "./context.js";

export async function requireAuth(context: RequestContext): Promise<void> {
  if (context.auth) {
    return;
  }

  const token = parseCookies(context.request.headers.cookie).get(getSessionCookieName(context.env));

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
      demoWorkspaceId: demoSessions.workspaceId,
      demoApp: demoSessions.appKey,
      demoExpiresAt: demoSessions.sessionExpiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .leftJoin(demoSessions, eq(demoSessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()), isNull(users.archivedAt)))
    .limit(1);

  if (!row || row.userStatus !== "active") {
    throw unauthorized("invalid_session");
  }

  if (row.demoWorkspaceId) {
    if (!row.demoExpiresAt || row.demoExpiresAt.getTime() <= Date.now()) throw unauthorized("demo_expired");
    assertDemoRoute(context.request.method ?? "GET", context.url.pathname, row.demoApp === "erp" ? "erp" : "crm");
  }

  await context.db.update(sessions).set({ lastUsedAt: new Date() }).where(eq(sessions.id, row.sessionId));

  context.auth = {
    currentWorkspaceId: row.currentWorkspaceId,
    permissions: [],
    sessionId: row.sessionId,
    demo: row.demoWorkspaceId && row.demoExpiresAt ? { workspaceId: row.demoWorkspaceId, appKey: row.demoApp === "erp" ? "erp" : "crm", expiresAt: row.demoExpiresAt } : undefined,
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
  if (context.auth.demo && context.auth.demo.workspaceId !== workspaceId) throw forbidden("demo_restricted");

  const [membership] = await context.db
    .select()
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.workspaceId, workspaceId),
        eq(workspaceMemberships.userId, context.auth.user.id),
        eq(workspaceMemberships.status, "active"),
        isNull(workspaceMemberships.archivedAt),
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

  const productApp = requiredProductApp(context.url.pathname);
  if (productApp && !resolved.appKeys.includes(productApp)) {
    throw forbidden("app_access_denied");
  }

  context.workspace = {
    appKeys: resolved.appKeys,
    id: workspaceId,
    membership: {
      id: resolved.membership.id,
      roleId: resolved.membership.roleId,
      roleKey: resolved.roleKey,
      visibilityScope: resolved.membership.visibilityScope,
    },
    permissions: resolved.permissions,
    isAdmin: resolved.isAdmin,
  };
  context.auth.permissions = resolved.permissions;
}

export async function requirePermission(context: RequestContext, permission: string): Promise<void> {
  await requireWorkspace(context);

  if (!context.workspace || !hasPermission(context.workspace.permissions, permission)) {
    throw forbidden("permission_denied");
  }

  // Grants cannot turn a custom role into a workspace administrator.
  if (/^(roles\.|memberships\.|teams\.|users\.invite\.|workspace\.(update|delete)\.|settings\.|integrations\.|social\.accounts\.manage\.)/.test(permission) && !context.workspace.isAdmin) {
    throw forbidden("workspace_admin_required");
  }
}

export async function requireWorkspaceAdmin(context: RequestContext): Promise<void> {
  await requireWorkspace(context);
  if (!context.workspace?.isAdmin) throw forbidden("workspace_admin_required");
}
