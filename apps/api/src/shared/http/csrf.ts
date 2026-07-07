import { createCsrfToken, isMutableMethod, verifyCsrfToken } from "../auth/csrf.js";
import { forbidden } from "./errors.js";
import type { RequestContext } from "./context.js";

export function getSessionCsrfToken(context: RequestContext): string {
  if (!context.auth) {
    throw forbidden("missing_authenticated_session");
  }

  return createCsrfToken({ csrfSecret: context.env.csrfSecret, sessionId: context.auth.sessionId, userId: context.auth.user.id });
}

export function requireCsrf(context: RequestContext): void {
  if (!isMutableMethod(context.request.method)) {
    return;
  }

  if (!context.auth) {
    throw forbidden("missing_authenticated_session");
  }

  const csrfToken = context.request.headers["x-csrf-token"]?.toString();
  const valid = verifyCsrfToken({
    actualToken: csrfToken,
    csrfSecret: context.env.csrfSecret,
    expectedSessionId: context.auth.sessionId,
    expectedUserId: context.auth.user.id,
  });

  if (!valid) {
    throw forbidden("csrf_token_invalid");
  }
}
