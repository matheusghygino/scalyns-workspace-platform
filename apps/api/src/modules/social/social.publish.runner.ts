import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  socialAccounts,
  socialJobs,
  socialMediaAssets,
  socialPostMedia,
  socialPosts,
  socialPostTargets,
  type db,
} from "@scalyns/db";

import type { ApiEnv } from "../../shared/env.js";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { createMetaProvider } from "./providers/meta.provider.js";
import { socialAssetPublicUrl } from "./social.media.service.js";
import { SocialProviderError, type PublishMedia } from "./social.types.js";
import type { Logger } from "../../shared/logger.js";

const leaseSeconds = 120;

export async function runSocialPublishQueue(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  limit = 20,
) {
  if (!env.socialEnabled) return { processed: 0 };
  const jobs = await claimJobs(database, limit);
  let processed = 0;
  let published = 0;
  let failed = 0;
  let retried = 0;
  for (const job of jobs) {
    processed += 1;
    const leaseToken = job.leaseToken!;
    try {
      const outcome = await processJob(database, env, job);
      if (outcome === "published") published += 1;
      else if (outcome === "retry") retried += 1;
      else if (outcome === "failed") failed += 1;
      await database
        .update(socialJobs)
        .set({
          ...(outcome === "retry" ? {} : { completedAt: new Date() }),
          leaseToken: null,
          leaseUntil: null,
          result: { outcome },
          state: outcome === "retry" ? "retry" : outcome === "skipped" ? "cancelled" : "completed",
          updatedAt: new Date(),
        })
        .where(and(eq(socialJobs.id, job.id), eq(socialJobs.leaseToken, leaseToken)));
    } catch (error) {
      const providerError = error instanceof SocialProviderError ? error : null;
      const attempts = job.attempts + 1;
      const retryable = providerError?.retryable ?? true;
      const state = retryable && attempts < job.maxAttempts ? "retry" : "failed";
      const delay = Math.min(30 * 60_000, Math.max(30_000, 2 ** attempts * 30_000));
      logger.error("Social publish job failed", error);
      await database
        .update(socialJobs)
        .set({
          lastErrorCode: providerError?.code ?? "social_publish_failed",
          runAfter: new Date(Date.now() + delay),
          state,
          updatedAt: new Date(),
        })
        .where(and(eq(socialJobs.id, job.id), eq(socialJobs.leaseToken, leaseToken)));
      if (state === "failed") failed += 1;
      else retried += 1;
    }
  }
  return { failed, processed, published, retried };
}

async function claimJobs(database: typeof db, limit: number) {
  const now = new Date();
  const candidates = await database
    .select({ id: socialJobs.id })
    .from(socialJobs)
    .where(
      and(
        eq(socialJobs.kind, "publish_post"),
        or(
          inArray(socialJobs.state, ["pending", "retry"]),
          and(
            eq(socialJobs.state, "running"),
            or(isNull(socialJobs.leaseUntil), lte(socialJobs.leaseUntil, now)),
          ),
        ),
        lte(socialJobs.runAfter, now),
        or(isNull(socialJobs.leaseUntil), lte(socialJobs.leaseUntil, now)),
      ),
    )
    .orderBy(asc(socialJobs.runAfter))
    .limit(limit);
  const claimed = [];
  for (const candidate of candidates) {
    const [job] = await database
      .update(socialJobs)
      .set({
        attempts: sql`${socialJobs.attempts} + 1`,
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() + leaseSeconds * 1000),
        startedAt: new Date(),
        state: "running",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(socialJobs.id, candidate.id),
          or(
            inArray(socialJobs.state, ["pending", "retry"]),
            and(
              eq(socialJobs.state, "running"),
              or(isNull(socialJobs.leaseUntil), lte(socialJobs.leaseUntil, now)),
            ),
          ),
        ),
      )
      .returning();
    if (job) claimed.push(job);
  }
  return claimed;
}

async function processJob(
  database: typeof db,
  env: ApiEnv,
  job: typeof socialJobs.$inferSelect,
): Promise<"published" | "failed" | "retry" | "skipped"> {
  const targetId = typeof job.payload.targetId === "string" ? job.payload.targetId : job.targetId;
  const postId = typeof job.payload.postId === "string" ? job.payload.postId : job.postId;
  if (!targetId || !postId) return "failed";
  const [target] = await database
    .select()
    .from(socialPostTargets)
    .where(
      and(eq(socialPostTargets.id, targetId), eq(socialPostTargets.workspaceId, job.workspaceId)),
    )
    .limit(1);
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(and(eq(socialPosts.id, postId), eq(socialPosts.workspaceId, job.workspaceId)))
    .limit(1);
  if (!target || !post || post.archivedAt || ["cancelled", "archived"].includes(post.status)) {
    await database
      .update(socialJobs)
      .set({ state: "cancelled", updatedAt: new Date() })
      .where(eq(socialJobs.id, job.id));
    return "skipped";
  }
  if (target.status === "published") return "published";
  if (target.status === "cancelled") return "skipped";
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, target.accountId),
        eq(socialAccounts.workspaceId, job.workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account || account.status !== "connected") {
    await failTarget(
      database,
      target.id,
      "social_account_unavailable",
      "The social account is disconnected or paused.",
    );
    await derivePostStatus(database, job.workspaceId, post.id);
    return "failed";
  }
  const token = decryptSecret(account.accessTokenEncrypted, env.secretsEncryptionKey);
  if (!token || (account.tokenExpiresAt && account.tokenExpiresAt.getTime() <= Date.now())) {
    await failTarget(
      database,
      target.id,
      "social_account_needs_reauth",
      "Reconnect this social account to continue publishing.",
    );
    await database
      .update(socialAccounts)
      .set({
        lastError: "social_account_needs_reauth",
        status: "needs_reauth",
        updatedAt: new Date(),
      })
      .where(eq(socialAccounts.id, account.id));
    await derivePostStatus(database, job.workspaceId, post.id);
    return "failed";
  }
  const media = await publishMedia(database, job.workspaceId, post.id, env);
  await database
    .update(socialPostTargets)
    .set({ lastAttemptAt: new Date(), status: "publishing", updatedAt: new Date() })
    .where(eq(socialPostTargets.id, target.id));
  await database
    .update(socialPosts)
    .set({ status: "publishing", updatedAt: new Date() })
    .where(eq(socialPosts.id, post.id));
  try {
    const provider = createMetaProvider(env);
    const result = await provider.publish({
      accessToken: token,
      account: account as never,
      media,
      post: post as never,
      target: target as never,
    });
    await database
      .update(socialPostTargets)
      .set({
        errorCode: null,
        errorMessage: null,
        externalPostId: result.externalPostId,
        permalink: result.permalink,
        providerMetadata: { ...(target.providerMetadata ?? {}), ...(result.metadata ?? {}) },
        publishedAt: new Date(),
        status: "published",
        updatedAt: new Date(),
      })
      .where(eq(socialPostTargets.id, target.id));
    await derivePostStatus(database, job.workspaceId, post.id);
    return "published";
  } catch (error) {
    const providerError =
      error instanceof SocialProviderError
        ? error
        : new SocialProviderError(
            "social_publish_failed",
            error instanceof Error ? error.message : "Publish failed.",
            true,
          );
    const retryable = providerError.retryable && job.attempts < job.maxAttempts;
    if (retryable) {
      const delay = Math.min(30 * 60_000, Math.max(30_000, 2 ** job.attempts * 30_000));
      await database
        .update(socialPostTargets)
        .set({
          errorCode: providerError.code,
          errorMessage: providerError.message,
          status: "scheduled",
          updatedAt: new Date(),
        })
        .where(eq(socialPostTargets.id, target.id));
      await database
        .update(socialJobs)
        .set({
          lastErrorCode: providerError.code,
          runAfter: new Date(Date.now() + delay),
          state: "retry",
          updatedAt: new Date(),
        })
        .where(eq(socialJobs.id, job.id));
      await derivePostStatus(database, job.workspaceId, post.id);
      return "retry";
    }
    await failTarget(database, target.id, providerError.code, providerError.message);
    await derivePostStatus(database, job.workspaceId, post.id);
    return "failed";
  }
}

async function failTarget(database: typeof db, targetId: string, code: string, message: string) {
  await database
    .update(socialPostTargets)
    .set({
      errorCode: code,
      errorMessage: message.slice(0, 2_000),
      status: "failed",
      updatedAt: new Date(),
    })
    .where(eq(socialPostTargets.id, targetId));
}

async function publishMedia(
  database: typeof db,
  workspaceId: string,
  postId: string,
  env: ApiEnv,
): Promise<PublishMedia[]> {
  const rows = await database
    .select({ asset: socialMediaAssets, media: socialPostMedia })
    .from(socialPostMedia)
    .innerJoin(socialMediaAssets, eq(socialMediaAssets.id, socialPostMedia.assetId))
    .where(and(eq(socialPostMedia.workspaceId, workspaceId), eq(socialPostMedia.postId, postId)))
    .orderBy(asc(socialPostMedia.position));
  return rows.map(({ asset, media }) => ({
    altText: media.altText,
    asset: asset as never,
    publicUrl: socialAssetPublicUrl(asset as never, env),
    role: media.role,
  }));
}

export async function derivePostStatus(database: typeof db, workspaceId: string, postId: string) {
  const targets = await database
    .select()
    .from(socialPostTargets)
    .where(
      and(eq(socialPostTargets.postId, postId), eq(socialPostTargets.workspaceId, workspaceId)),
    );
  if (!targets.length) return;
  if (targets.some((target) => target.status === "publishing")) {
    await database
      .update(socialPosts)
      .set({ status: "publishing", updatedAt: new Date() })
      .where(and(eq(socialPosts.id, postId), eq(socialPosts.workspaceId, workspaceId)));
    return;
  }
  const published = targets.filter((target) => target.status === "published").length;
  const failed = targets.filter((target) => target.status === "failed").length;
  const scheduled = targets.filter(
    (target) => target.status === "scheduled" || target.status === "pending",
  ).length;
  let status: string;
  if (published === targets.length) status = "published";
  else if (published > 0 && failed + published === targets.length) status = "partially_published";
  else if (failed === targets.length) status = "failed";
  else if (scheduled > 0) status = "scheduled";
  else status = "failed";
  await database
    .update(socialPosts)
    .set({
      publishedAt:
        status === "published" || status === "partially_published" ? new Date() : undefined,
      status,
      updatedAt: new Date(),
    })
    .where(and(eq(socialPosts.id, postId), eq(socialPosts.workspaceId, workspaceId)));
}
