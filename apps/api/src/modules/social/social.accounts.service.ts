import { and, asc, desc, eq, isNull } from "drizzle-orm";
import {
  socialAccountDiscoveries,
  socialAccounts,
  socialClients,
  socialConnections,
  socialEngagementItems,
  socialSyncStates,
  type db,
} from "@scalyns/db";

import type { ApiEnv } from "../../shared/env.js";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import {
  createMetaProvider,
  debugMetaAccount,
  metaAuthorizationUrl,
  metaConfigured,
  metaCredentials,
} from "./providers/meta.provider.js";
import { requireSocialMeta } from "./social.credentials.js";
import { consumeSocialOAuthState, createSocialOAuthState } from "./social.oauth.js";
import type { DiscoveredSocialAccount, SocialActor } from "./social.types.js";

export interface SocialOAuthActor extends SocialActor {
  sessionId: string;
}

interface DiscoveryAccount extends DiscoveredSocialAccount {
  accessTokenEncrypted: string | null;
}

function requireEncryptionKey(env: ApiEnv): string {
  if (!env.secretsEncryptionKey) throw badRequest("secrets_encryption_key_required");
  return env.secretsEncryptionKey;
}

export async function startMetaSocialOAuth(
  database: typeof db,
  env: ApiEnv,
  actor: SocialOAuthActor,
) {
  requireSocialMeta(env);
  const state = await createSocialOAuthState(database, {
    membershipId: actor.membershipId,
    provider: "meta",
    sessionId: actor.sessionId,
    workspaceId: actor.workspaceId,
  });
  return { authorizationUrl: metaAuthorizationUrl(env, state) };
}

export async function handleMetaSocialCallback(
  database: typeof db,
  env: ApiEnv,
  actor: { sessionId: string; userId: string },
  code: string,
  state: string,
) {
  requireSocialMeta(env);
  const pending = await consumeSocialOAuthState(database, {
    provider: "meta",
    sessionId: actor.sessionId,
    state,
    userId: actor.userId,
  });
  const key = requireEncryptionKey(env);
  const provider = createMetaProvider(env);
  const exchanged = await provider.exchangeCode(code);
  const discovered = await provider.discoverAccounts(exchanged.accessToken);
  const accounts: DiscoveryAccount[] = discovered.map((account) => ({
    ...account,
    accessTokenEncrypted: account.accessToken
      ? (encryptSecret(account.accessToken, key) ?? null)
      : null,
    accessToken: null,
  }));
  const [discovery] = await database
    .insert(socialAccountDiscoveries)
    .values({
      accessTokenEncrypted: encryptSecret(exchanged.accessToken, key)!,
      accounts: accounts as unknown as Array<Record<string, unknown>>,
      createdByMembershipId: pending.membershipId,
      expiresAt: new Date(Date.now() + 30 * 60_000),
      externalUserId: exchanged.externalUserId,
      label: exchanged.label,
      provider: "meta",
      refreshTokenEncrypted: exchanged.refreshToken
        ? encryptSecret(exchanged.refreshToken, key)
        : null,
      scopes: exchanged.scopes,
      tokenExpiresAt: exchanged.expiresAt,
      workspaceId: pending.workspaceId,
    })
    .returning();
  await createAuditLog(database, {
    action: "social.oauth.discovered",
    actorMembershipId: pending.membershipId,
    actorUserId: actor.userId,
    metadata: { accountCount: accounts.length, provider: "meta" },
    resourceId: discovery!.id,
    resourceType: "social_discovery",
    workspaceId: pending.workspaceId,
  });
  return {
    discoveryId: discovery!.id,
    returnUrl: pending.returnUrl,
    workspaceId: pending.workspaceId,
  };
}

export async function getSocialDiscovery(database: typeof db, workspaceId: string, id: string) {
  const [discovery] = await database
    .select()
    .from(socialAccountDiscoveries)
    .where(
      and(
        eq(socialAccountDiscoveries.id, id),
        eq(socialAccountDiscoveries.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!discovery) throw notFound("social_discovery_not_found");
  if (discovery.consumedAt) throw conflict("social_discovery_consumed");
  if (discovery.expiresAt.getTime() <= Date.now()) throw badRequest("social_discovery_expired");
  const accounts = (discovery.accounts as unknown as DiscoveryAccount[]).map((account) => ({
    accountType: account.accountType,
    avatarUrl: account.avatarUrl,
    capabilities: account.capabilities,
    displayName: account.displayName,
    externalAccountId: account.externalAccountId,
    key: `${account.platform}:${account.externalAccountId}`,
    platform: account.platform,
    username: account.username,
  }));
  const existing = await listSocialAccounts(database, workspaceId);
  return {
    accounts,
    expiresAt: discovery.expiresAt,
    externalUserId: discovery.externalUserId,
    id: discovery.id,
    label: discovery.label,
    provider: discovery.provider,
    existingAccounts: existing.filter(
      (account) =>
        account.platform === "instagram_business" || account.platform === "facebook_page",
    ),
  };
}

export async function finalizeSocialDiscovery(
  database: typeof db,
  actor: SocialOAuthActor,
  input: {
    discoveryId: string;
    accounts: Array<{ platform: string; externalAccountId: string; socialClientId: string }>;
  },
) {
  const [discovery] = await database
    .select()
    .from(socialAccountDiscoveries)
    .where(
      and(
        eq(socialAccountDiscoveries.id, input.discoveryId),
        eq(socialAccountDiscoveries.workspaceId, actor.workspaceId),
      ),
    )
    .limit(1);
  if (!discovery) throw notFound("social_discovery_not_found");
  if (discovery.consumedAt) throw conflict("social_discovery_consumed");
  if (discovery.expiresAt.getTime() <= Date.now()) throw badRequest("social_discovery_expired");
  const available = discovery.accounts as unknown as DiscoveryAccount[];
  if (!input.accounts.length) throw badRequest("social_accounts_required");
  const selected = input.accounts.map((inputAccount) => {
    const account = available.find(
      (candidate) =>
        candidate.platform === inputAccount.platform &&
        candidate.externalAccountId === inputAccount.externalAccountId,
    );
    if (!account) throw badRequest("social_discovery_account_invalid");
    return { account, socialClientId: inputAccount.socialClientId };
  });
  const clientIds = [...new Set(selected.map((item) => item.socialClientId))];
  const clients = await database
    .select({ id: socialClients.id })
    .from(socialClients)
    .where(and(eq(socialClients.workspaceId, actor.workspaceId), isNull(socialClients.archivedAt)));
  const clientSet = new Set(clients.map((client) => client.id));
  if (clientIds.some((id) => !clientSet.has(id))) throw badRequest("social_client_not_found");

  const result = await database.transaction(async (tx) => {
    const [connection] = await tx
      .insert(socialConnections)
      .values({
        accessTokenEncrypted: discovery.accessTokenEncrypted,
        archivedAt: null,
        connectedByMembershipId: actor.membershipId,
        externalUserId: discovery.externalUserId,
        label: discovery.label,
        lastError: null,
        metadata: {},
        provider: discovery.provider,
        refreshTokenEncrypted: discovery.refreshTokenEncrypted,
        scopes: discovery.scopes,
        status: "connected",
        tokenExpiresAt: discovery.tokenExpiresAt,
        workspaceId: actor.workspaceId,
      })
      .onConflictDoUpdate({
        target: [
          socialConnections.workspaceId,
          socialConnections.provider,
          socialConnections.externalUserId,
        ],
        set: {
          accessTokenEncrypted: discovery.accessTokenEncrypted,
          archivedAt: null,
          connectedByMembershipId: actor.membershipId,
          label: discovery.label,
          lastError: null,
          refreshTokenEncrypted: discovery.refreshTokenEncrypted,
          scopes: discovery.scopes,
          status: "connected",
          tokenExpiresAt: discovery.tokenExpiresAt,
          updatedAt: new Date(),
        },
      })
      .returning();
    for (const { account, socialClientId } of selected) {
      await tx
        .insert(socialAccounts)
        .values({
          accessTokenEncrypted: account.accessTokenEncrypted,
          accountType: account.accountType,
          archivedAt: null,
          avatarUrl: account.avatarUrl,
          capabilities: account.capabilities,
          connectedByMembershipId: actor.membershipId,
          connectionId: connection!.id,
          displayName: account.displayName,
          externalAccountId: account.externalAccountId,
          lastError: null,
          metadata: account.metadata,
          platform: account.platform,
          socialClientId,
          status: "connected",
          username: account.username,
          workspaceId: actor.workspaceId,
        })
        .onConflictDoUpdate({
          target: [
            socialAccounts.workspaceId,
            socialAccounts.platform,
            socialAccounts.externalAccountId,
          ],
          set: {
            accessTokenEncrypted: account.accessTokenEncrypted,
            archivedAt: null,
            avatarUrl: account.avatarUrl,
            capabilities: account.capabilities,
            connectionId: connection!.id,
            displayName: account.displayName,
            lastError: null,
            metadata: account.metadata,
            socialClientId,
            status: "connected",
            username: account.username,
            updatedAt: new Date(),
          },
        });
    }
    const [consumed] = await tx
      .update(socialAccountDiscoveries)
      .set({ consumedAt: new Date() })
      .where(
        and(
          eq(socialAccountDiscoveries.id, discovery.id),
          isNull(socialAccountDiscoveries.consumedAt),
        ),
      )
      .returning({ id: socialAccountDiscoveries.id });
    if (!consumed) throw conflict("social_discovery_consumed");
    return connection!;
  });
  await createAuditLog(database, {
    action: "social.accounts.connected",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: {
      accountCount: selected.length,
      connectionId: result.id,
      provider: discovery.provider,
    },
    resourceId: result.id,
    resourceType: "social_connection",
    workspaceId: actor.workspaceId,
  });
  return {
    accounts: await listSocialAccounts(database, actor.workspaceId),
    connectionId: result.id,
  };
}

export async function listSocialAccounts(database: typeof db, workspaceId: string) {
  const rows = await database
    .select({
      account: socialAccounts,
      clientName: socialClients.name,
      organizationId: socialClients.organizationId,
    })
    .from(socialAccounts)
    .innerJoin(socialClients, eq(socialClients.id, socialAccounts.socialClientId))
    .where(and(eq(socialAccounts.workspaceId, workspaceId), isNull(socialAccounts.archivedAt)))
    .orderBy(
      asc(socialClients.name),
      asc(socialAccounts.platform),
      asc(socialAccounts.displayName),
    );
  return rows.map(({ account, clientName, organizationId }) => ({
    accountType: account.accountType,
    avatarUrl: account.avatarUrl,
    capabilities: account.capabilities,
    clientName,
    connectedAt: account.createdAt,
    displayName: account.displayName ?? account.username ?? account.externalAccountId,
    externalAccountId: account.externalAccountId,
    id: account.id,
    lastEngagementAt: account.lastEngagementAt,
    lastError: account.lastError,
    lastSyncedAt: account.lastSyncedAt,
    organizationId,
    platform: account.platform,
    socialClientId: account.socialClientId,
    status: account.status,
    tokenExpiresAt: account.tokenExpiresAt,
    username: account.username,
  }));
}

export async function updateSocialAccount(
  database: typeof db,
  workspaceId: string,
  id: string,
  input: { socialClientId?: string; status?: "connected" | "paused"; displayName?: string },
  actor: SocialActor,
) {
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, id),
        eq(socialAccounts.workspaceId, workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account) throw notFound("social_account_not_found");
  if (input.socialClientId) {
    const [client] = await database
      .select({ id: socialClients.id })
      .from(socialClients)
      .where(
        and(
          eq(socialClients.id, input.socialClientId),
          eq(socialClients.workspaceId, workspaceId),
          isNull(socialClients.archivedAt),
        ),
      )
      .limit(1);
    if (!client) throw badRequest("social_client_not_found");
  }
  const [updated] = await database
    .update(socialAccounts)
    .set({
      displayName: input.displayName?.trim() || account.displayName,
      socialClientId: input.socialClientId ?? account.socialClientId,
      status: input.status ?? account.status,
      updatedAt: new Date(),
    })
    .where(and(eq(socialAccounts.id, id), eq(socialAccounts.workspaceId, workspaceId)))
    .returning();
  await createAuditLog(database, {
    action: "social.account.updated",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: {
      socialClientId: input.socialClientId ?? account.socialClientId,
      status: input.status ?? account.status,
    },
    resourceId: id,
    resourceType: "social_account",
    workspaceId,
  });
  return updated!;
}

export async function disconnectSocialAccount(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, id),
        eq(socialAccounts.workspaceId, workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account) throw notFound("social_account_not_found");
  await database.transaction(async (tx) => {
    await tx
      .update(socialAccounts)
      .set({
        accessTokenEncrypted: null,
        archivedAt: new Date(),
        status: "disconnected",
        updatedAt: new Date(),
      })
      .where(eq(socialAccounts.id, id));
    const [remaining] = await tx
      .select({ id: socialAccounts.id })
      .from(socialAccounts)
      .where(
        and(
          eq(socialAccounts.connectionId, account.connectionId),
          isNull(socialAccounts.archivedAt),
        ),
      )
      .limit(1);
    if (!remaining) {
      await tx
        .update(socialConnections)
        .set({
          accessTokenEncrypted: "",
          archivedAt: new Date(),
          refreshTokenEncrypted: null,
          status: "disconnected",
          updatedAt: new Date(),
        })
        .where(eq(socialConnections.id, account.connectionId));
    }
    await tx
      .delete(socialSyncStates)
      .where(eq(socialSyncStates.accountId, id))
      .catch(() => undefined);
  });
  await createAuditLog(database, {
    action: "social.account.disconnected",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { platform: account.platform },
    resourceId: id,
    resourceType: "social_account",
    workspaceId,
  });
  return { ok: true };
}

export async function testSocialAccount(
  database: typeof db,
  env: ApiEnv,
  workspaceId: string,
  id: string,
) {
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, id),
        eq(socialAccounts.workspaceId, workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account) throw notFound("social_account_not_found");
  if (!account.accessTokenEncrypted) throw badRequest("social_account_needs_reauth");
  if (!metaConfigured(env)) throw badRequest("social_meta_not_configured");
  const token = decryptSecret(account.accessTokenEncrypted, env.secretsEncryptionKey);
  if (!token) throw badRequest("social_account_needs_reauth");
  const identity = await debugMetaAccount(account as never, token, env);
  const [updated] = await database
    .update(socialAccounts)
    .set({ lastError: null, lastSyncedAt: new Date(), updatedAt: new Date() })
    .where(eq(socialAccounts.id, id))
    .returning();
  return {
    account: {
      id: updated!.id,
      name: identity.name ?? updated!.displayName,
      status: updated!.status,
    },
  };
}

export async function socialAccountToken(
  database: typeof db,
  env: ApiEnv,
  workspaceId: string,
  id: string,
) {
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, id),
        eq(socialAccounts.workspaceId, workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account) throw notFound("social_account_not_found");
  if (account.status !== "connected") throw badRequest("social_account_paused");
  if (!account.accessTokenEncrypted) throw badRequest("social_account_needs_reauth");
  const token = decryptSecret(account.accessTokenEncrypted, env.secretsEncryptionKey);
  if (!token) throw badRequest("social_account_needs_reauth");
  return { account: account as never, token };
}

export async function socialAccountOverview(database: typeof db, workspaceId: string) {
  const accounts = await listSocialAccounts(database, workspaceId);
  const items = await database
    .select({ status: socialEngagementItems.status })
    .from(socialEngagementItems)
    .where(eq(socialEngagementItems.workspaceId, workspaceId));
  return {
    accounts,
    engagement: {
      open: items.filter((item) => item.status === "unread" || item.status === "read").length,
      replied: items.filter((item) => item.status === "replied").length,
      unresolved: items.filter((item) => item.status === "unread").length,
    },
  };
}

export function metaSocialConfigured(env: ApiEnv): boolean {
  try {
    requireSocialMeta(env);
    metaCredentials(env);
    return true;
  } catch {
    return false;
  }
}

export async function latestSocialConnections(database: typeof db, workspaceId: string) {
  return database
    .select({
      id: socialConnections.id,
      label: socialConnections.label,
      lastError: socialConnections.lastError,
      provider: socialConnections.provider,
      status: socialConnections.status,
      tokenExpiresAt: socialConnections.tokenExpiresAt,
    })
    .from(socialConnections)
    .where(
      and(eq(socialConnections.workspaceId, workspaceId), isNull(socialConnections.archivedAt)),
    )
    .orderBy(desc(socialConnections.createdAt));
}
