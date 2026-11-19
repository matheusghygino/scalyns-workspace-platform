import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { connectorConfigs, integrationOauthStates, workspaceMemberships, type db } from "@scalyns/db";
import { badRequest, forbidden } from "../../shared/http/errors.js";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";

const hashState = (state: string) => createHash("sha256").update(state).digest("hex");

export async function createIntegrationOAuthState(database: typeof db, input: { connectorConfigId: string; connectionVersion: number; workspaceId: string; membershipId: string; sessionId: string; provider: string; returnApp?: "crm" | "erp" | "workspace" }) {
  const state = randomBytes(32).toString("base64url");
  await database.insert(integrationOauthStates).values({ ...input, stateHash: hashState(state), expiresAt: new Date(Date.now() + 10 * 60_000) });
  return state;
}

export async function consumeIntegrationOAuthState(database: typeof db, state: string, provider: string, actor: { sessionId: string; userId: string }) {
  const now = new Date();
  const [pending] = await database.select().from(integrationOauthStates).where(and(eq(integrationOauthStates.stateHash, hashState(state)), eq(integrationOauthStates.provider, provider), eq(integrationOauthStates.sessionId, actor.sessionId), isNull(integrationOauthStates.consumedAt), gt(integrationOauthStates.expiresAt, now))).limit(1);
  if (!pending) throw badRequest("invalid_or_expired_state");
  const [membership] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(and(eq(workspaceMemberships.id, pending.membershipId), eq(workspaceMemberships.workspaceId, pending.workspaceId), eq(workspaceMemberships.userId, actor.userId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).limit(1);
  const access = membership ? await resolveMembershipPermissions(database, membership.id) : null;
  if (!access?.isAdmin || !access.permissions.includes("integrations.manage.workspace")) throw forbidden("integration_oauth_access_revoked");
  const [connection] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.id, pending.connectorConfigId), eq(connectorConfigs.workspaceId, pending.workspaceId), eq(connectorConfigs.version, pending.connectionVersion))).limit(1);
  if (!connection) throw badRequest("integration_oauth_connection_changed");
  const [consumed] = await database.update(integrationOauthStates).set({ consumedAt: now }).where(and(eq(integrationOauthStates.stateHash, pending.stateHash), eq(integrationOauthStates.sessionId, actor.sessionId), isNull(integrationOauthStates.consumedAt), gt(integrationOauthStates.expiresAt, now))).returning();
  if (!consumed) throw badRequest("invalid_or_expired_state");
  return { pending, connection };
}
