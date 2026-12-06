import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { socialOauthStates, workspaceMemberships, type db } from "@scalyns/db";

import { badRequest, forbidden } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";

const hashState = (state: string) => createHash("sha256").update(state).digest("hex");

export async function createSocialOAuthState(
  database: typeof db,
  input: {
    workspaceId: string;
    membershipId: string;
    sessionId: string;
    provider: string;
    returnUrl?: string;
    codeVerifier?: string;
    encrypt?: (value: string) => string;
  },
) {
  const state = randomBytes(32).toString("base64url");
  await database.insert(socialOauthStates).values({
    codeVerifierEncrypted:
      input.codeVerifier && input.encrypt ? input.encrypt(input.codeVerifier) : null,
    expiresAt: new Date(Date.now() + 10 * 60_000),
    membershipId: input.membershipId,
    provider: input.provider,
    returnUrl: input.returnUrl,
    sessionId: input.sessionId,
    stateHash: hashState(state),
    workspaceId: input.workspaceId,
  });
  return state;
}

export async function consumeSocialOAuthState(
  database: typeof db,
  input: { state: string; provider: string; sessionId: string; userId: string },
) {
  const now = new Date();
  const [pending] = await database
    .select()
    .from(socialOauthStates)
    .where(
      and(
        eq(socialOauthStates.stateHash, hashState(input.state)),
        eq(socialOauthStates.provider, input.provider),
        eq(socialOauthStates.sessionId, input.sessionId),
        isNull(socialOauthStates.consumedAt),
        gt(socialOauthStates.expiresAt, now),
      ),
    )
    .limit(1);
  if (!pending) throw badRequest("invalid_or_expired_state");
  const [membership] = await database
    .select({ id: workspaceMemberships.id })
    .from(workspaceMemberships)
    .where(
      and(
        eq(workspaceMemberships.id, pending.membershipId),
        eq(workspaceMemberships.workspaceId, pending.workspaceId),
        eq(workspaceMemberships.userId, input.userId),
        eq(workspaceMemberships.status, "active"),
        isNull(workspaceMemberships.archivedAt),
      ),
    )
    .limit(1);
  const access = membership ? await resolveMembershipPermissions(database, membership.id) : null;
  if (!access?.isAdmin || !access.permissions.includes("social.accounts.manage.workspace"))
    throw forbidden("social_oauth_access_revoked");
  const [consumed] = await database
    .update(socialOauthStates)
    .set({ consumedAt: now })
    .where(
      and(
        eq(socialOauthStates.stateHash, pending.stateHash),
        eq(socialOauthStates.sessionId, input.sessionId),
        isNull(socialOauthStates.consumedAt),
        gt(socialOauthStates.expiresAt, now),
      ),
    )
    .returning();
  if (!consumed) throw badRequest("invalid_or_expired_state");
  return pending;
}
