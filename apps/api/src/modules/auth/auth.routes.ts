import { createSessionCookie, clearSessionCookie } from "../../shared/http/cookies.js";
import { getSessionCsrfToken } from "../../shared/http/csrf.js";
import { notFound } from "../../shared/http/errors.js";
import { requireAuth } from "../../shared/http/middleware.js";
import { requireRateLimit } from "../../shared/http/rate-limit.js";
import { readJson, sendJson, type Router } from "../../shared/http/router.js";
import { forgotPasswordSchema, loginSchema, registerOwnerSchema, resetPasswordSchema } from "./auth.validators.js";
import { acceptInvitation, forgotPassword, getMe, login, logout, registerOwner, resetPassword } from "./auth.service.js";
import { acceptInvitationSchema } from "./invitation.validators.js";

export function registerAuthRoutes(router: Router): void {
  router.add("POST", "/auth/register-owner", async (context) => {
    requireRateLimit(context.request, context.env, "auth.register-owner");
    const input = registerOwnerSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    const result = await registerOwner(context.db, input, context.env.sessionTtlDays);
    sendJson(context.response, 201, result.payload, { "set-cookie": createSessionCookie(result.cookie.token, result.cookie.expiresAt, context.env) });
  });

  router.add("POST", "/auth/login", async (context) => {
    requireRateLimit(context.request, context.env, "auth.login");
    const input = loginSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    const result = await login(context.db, input, context.env.sessionTtlDays);
    sendJson(context.response, 200, result.payload, { "set-cookie": createSessionCookie(result.cookie.token, result.cookie.expiresAt, context.env) });
  });

  router.add("POST", "/auth/logout", async (context) => {
    await requireAuth(context);
    await logout(context.db, context.auth!.sessionId);
    sendJson(context.response, 200, { ok: true }, { "set-cookie": clearSessionCookie(context.env) });
  });

  router.add("POST", "/auth/forgot-password", async (context) => {
    requireRateLimit(context.request, context.env, "auth.forgot-password");
    const input = forgotPasswordSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    await forgotPassword(context.db, input, context.env);
    return { ok: true };
  });

  router.add("POST", "/auth/reset-password", async (context) => {
    requireRateLimit(context.request, context.env, "auth.reset-password");
    const input = resetPasswordSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    await resetPassword(context.db, input);
    return { ok: true };
  });

  router.add("GET", "/auth/me", async (context) => {
    await requireAuth(context);
    return getMe(context.db, context.auth!.user.id, context.auth!.currentWorkspaceId);
  });

  router.add("GET", "/auth/csrf", async (context) => {
    await requireAuth(context);
    return { csrfToken: getSessionCsrfToken(context) };
  });

  router.add("POST", "/invitations/:token/accept", async (context) => {
    requireRateLimit(context.request, context.env, "auth.accept-invitation");
    const input = acceptInvitationSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    const result = await acceptInvitation(context.db, context.params.token!, input, context.env.sessionTtlDays);
    sendJson(context.response, 200, result.payload, { "set-cookie": createSessionCookie(result.cookie.token, result.cookie.expiresAt, context.env) });
  });

  router.add("GET", "/auth/debug", async (context) => {
    if (context.env.nodeEnv === "production") {
      throw notFound();
    }

    await requireAuth(context);

    return {
      sessionId: context.auth!.sessionId,
      user: context.auth!.user,
      currentWorkspaceId: context.auth!.currentWorkspaceId,
      workspace: context.workspace
        ? {
            id: context.workspace.id,
            membershipId: context.workspace.membership.id,
            roleId: context.workspace.membership.roleId,
            visibilityScope: context.workspace.membership.visibilityScope,
            permissionsCount: context.workspace.permissions.length,
          }
        : null,
      permissions: context.workspace?.permissions ?? [],
      csrfToken: getSessionCsrfToken(context),
    };
  });
}
