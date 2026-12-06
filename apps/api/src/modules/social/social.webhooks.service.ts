import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  socialAccounts,
  socialConnections,
  socialEngagementItems,
  socialJobs,
  socialWebhookEvents,
  type db,
} from "@scalyns/db";

import type { ApiEnv } from "../../shared/env.js";
import { badRequest } from "../../shared/http/errors.js";
import { verifyMetaSignature } from "./providers/meta.provider.js";

export function verifyMetaWebhookChallenge(env: ApiEnv, query: URLSearchParams): string {
  if (!env.metaWebhookVerifyToken) throw badRequest("social_meta_webhook_not_configured");
  if (query.get("hub.mode") !== "subscribe") throw badRequest("social_webhook_mode_invalid");
  if (query.get("hub.verify_token") !== env.metaWebhookVerifyToken)
    throw badRequest("social_webhook_verify_token_invalid");
  const challenge = query.get("hub.challenge");
  if (!challenge) throw badRequest("social_webhook_challenge_missing");
  return challenge;
}

export async function processMetaWebhook(
  database: typeof db,
  env: ApiEnv,
  rawBody: string,
  signature: string | undefined,
) {
  if (!env.metaSocialAppSecret) throw badRequest("social_meta_not_configured");
  if (!verifyMetaSignature(rawBody, signature, env.metaSocialAppSecret))
    throw badRequest("social_webhook_signature_invalid");
  const payload = JSON.parse(rawBody) as {
    object?: string;
    entry?: Array<{
      id?: string;
      time?: number;
      changes?: Array<{ field?: string; value?: Record<string, unknown> }>;
    }>;
  };
  let accepted = 0;
  let duplicates = 0;
  let queued = 0;
  let ignored = 0;
  const objectType = payload.object ?? "unknown";
  for (const [entryIndex, entry] of (payload.entry ?? []).entries()) {
    for (const [changeIndex, change] of (entry.changes ?? []).entries()) {
      const dedupeKey = createHmac("sha256", env.metaSocialAppSecret)
        .update(
          `${objectType}:${entry.id ?? ""}:${change.field ?? ""}:${entryIndex}:${changeIndex}:${rawBody}`,
        )
        .digest("hex");
      const account = await resolveWebhookAccount(database, String(entry.id ?? ""), objectType);
      const [event] = await database
        .insert(socialWebhookEvents)
        .values({
          dedupeKey,
          objectType,
          payload: {
            entryId: entry.id ?? null,
            field: change.field ?? null,
            time: entry.time ?? null,
            value: change.value ?? {},
          },
          provider: "meta",
          signatureVerified: true,
          status: account ? "pending" : "ignored",
          workspaceId: account?.workspaceId ?? null,
        })
        .onConflictDoNothing()
        .returning();
      if (!event) {
        duplicates += 1;
        continue;
      }
      accepted += 1;
      if (!account) {
        ignored += 1;
        continue;
      }
      await database
        .insert(socialJobs)
        .values({
          accountId: account.id,
          kind: "sync_engagement",
          payload: { accountId: account.id, trigger: "webhook", webhookEventId: event.id },
          requestKey: `webhook:${event.id}`,
          runAfter: new Date(),
          workspaceId: account.workspaceId,
        })
        .onConflictDoNothing();
      await database
        .update(socialWebhookEvents)
        .set({ processedAt: new Date(), status: "queued" })
        .where(eq(socialWebhookEvents.id, event.id));
      queued += 1;
    }
  }
  return { accepted, duplicates, ignored, queued };
}

async function resolveWebhookAccount(
  database: typeof db,
  externalAccountId: string,
  objectType: string,
) {
  if (!externalAccountId) return undefined;
  const platform = objectType === "instagram" ? "instagram_business" : "facebook_page";
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.externalAccountId, externalAccountId),
        eq(socialAccounts.platform, platform),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  return account;
}

export function parseMetaSignedRequest(
  signedRequest: string,
  appSecret: string,
): Record<string, unknown> | null {
  const [encodedSignature, encodedPayload] = signedRequest.split(".");
  if (!encodedSignature || !encodedPayload) return null;
  const supplied = Buffer.from(encodedSignature, "base64url");
  const expectedRaw = createHmac("sha256", appSecret).update(encodedPayload).digest();
  if (expectedRaw.length !== supplied.length || !timingSafeEqual(expectedRaw, supplied))
    return null;
  try {
    return JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}

export async function processMetaDataDeletion(
  database: typeof db,
  env: ApiEnv,
  signedRequest: string | undefined,
) {
  if (!signedRequest || !env.metaSocialAppSecret)
    throw badRequest("social_meta_data_deletion_invalid");
  const payload = parseMetaSignedRequest(signedRequest, env.metaSocialAppSecret);
  const userId = typeof payload?.user_id === "string" ? payload.user_id : null;
  if (!userId) throw badRequest("social_meta_data_deletion_invalid");
  const connections = await database
    .select({ id: socialConnections.id, workspaceId: socialConnections.workspaceId })
    .from(socialConnections)
    .where(
      and(eq(socialConnections.provider, "meta"), eq(socialConnections.externalUserId, userId)),
    );
  for (const connection of connections) {
    const accounts = await database
      .select({ id: socialAccounts.id })
      .from(socialAccounts)
      .where(
        and(
          eq(socialAccounts.connectionId, connection.id),
          eq(socialAccounts.workspaceId, connection.workspaceId),
        ),
      );
    const accountIds = accounts.map((account) => account.id);
    await database
      .update(socialConnections)
      .set({
        accessTokenEncrypted: "",
        archivedAt: new Date(),
        refreshTokenEncrypted: null,
        status: "disconnected",
        updatedAt: new Date(),
      })
      .where(eq(socialConnections.id, connection.id));
    await database
      .update(socialAccounts)
      .set({
        accessTokenEncrypted: null,
        archivedAt: new Date(),
        status: "disconnected",
        updatedAt: new Date(),
      })
      .where(eq(socialAccounts.connectionId, connection.id));
    if (accountIds.length) {
      await database
        .delete(socialEngagementItems)
        .where(
          and(
            eq(socialEngagementItems.workspaceId, connection.workspaceId),
            inArray(socialEngagementItems.accountId, accountIds),
            eq(socialEngagementItems.authorExternalId, userId),
          ),
        );
      await database
        .update(socialEngagementItems)
        .set({ rawPayload: {}, updatedAt: new Date() })
        .where(
          and(
            eq(socialEngagementItems.workspaceId, connection.workspaceId),
            inArray(socialEngagementItems.accountId, accountIds),
          ),
        );
    }
  }
  return {
    confirmationCode: createHmac("sha256", env.metaSocialAppSecret)
      .update(`deletion:${userId}`)
      .digest("hex")
      .slice(0, 16),
    connections: connections.length,
  };
}

export async function processMetaDeauthorize(
  database: typeof db,
  env: ApiEnv,
  signedRequest: string | undefined,
) {
  if (!signedRequest || !env.metaSocialAppSecret)
    throw badRequest("social_meta_deauthorize_invalid");
  const payload = parseMetaSignedRequest(signedRequest, env.metaSocialAppSecret);
  const userId = typeof payload?.user_id === "string" ? payload.user_id : null;
  if (!userId) throw badRequest("social_meta_deauthorize_invalid");
  const connections = await database
    .select({ id: socialConnections.id, workspaceId: socialConnections.workspaceId })
    .from(socialConnections)
    .where(
      and(eq(socialConnections.provider, "meta"), eq(socialConnections.externalUserId, userId)),
    );
  for (const connection of connections) {
    await database
      .update(socialConnections)
      .set({
        accessTokenEncrypted: "",
        archivedAt: new Date(),
        refreshTokenEncrypted: null,
        status: "disconnected",
        updatedAt: new Date(),
      })
      .where(eq(socialConnections.id, connection.id));
    await database
      .update(socialAccounts)
      .set({
        accessTokenEncrypted: null,
        archivedAt: new Date(),
        status: "disconnected",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(socialAccounts.connectionId, connection.id),
          eq(socialAccounts.workspaceId, connection.workspaceId),
        ),
      );
  }
  return { ok: true, connections: connections.length };
}
