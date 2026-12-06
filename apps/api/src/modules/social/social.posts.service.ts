import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import {
  socialAccounts,
  socialClients,
  socialJobs,
  socialMediaAssets,
  socialPostMedia,
  socialPosts,
  socialPostTargets,
  type db,
} from "@scalyns/db";

import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import type { SocialActor, SocialPostFormat } from "./social.types.js";

export interface SocialPostTargetInput {
  accountId: string;
  format: SocialPostFormat;
  scheduledAt?: string | null;
}

export interface SocialPostInput {
  socialClientId: string;
  title?: string | null;
  body?: string | null;
  firstComment?: string | null;
  linkUrl?: string | null;
  timezone?: string;
  scheduledAt?: string | null;
  targets: SocialPostTargetInput[];
  media: Array<{ assetId: string; role?: string; altText?: string | null }>;
}

const editableStatuses = new Set(["draft", "rejected"]);
const cancellableStatuses = new Set(["pending_approval", "approved", "scheduled"]);

function assertTimezone(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    throw badRequest("social_timezone_invalid");
  }
}

function normalizeDate(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`social_${field}_invalid`);
  return date;
}

function validateFormat(
  platform: string,
  format: SocialPostFormat,
  mediaTypes: string[],
  body: string | null,
  linkUrl: string | null,
) {
  const mediaCount = mediaTypes.length;
  if (platform === "facebook_page") {
    if (format !== "facebook_post") throw badRequest("social_facebook_format_invalid");
    if (mediaCount > 1) throw badRequest("social_facebook_media_count_invalid");
    if (!body && !linkUrl && mediaCount === 0) throw badRequest("social_facebook_content_required");
    return;
  }
  if (platform !== "instagram_business") throw badRequest("social_platform_unsupported");
  if (!["feed_image", "feed_video", "carousel", "reel", "story"].includes(format))
    throw badRequest("social_instagram_format_invalid");
  if (format === "carousel" && (mediaCount < 2 || mediaCount > 10))
    throw badRequest("social_carousel_media_count_invalid");
  if (format !== "carousel" && mediaCount !== 1) throw badRequest("social_media_count_invalid");
  if (format === "feed_image" && !mediaTypes[0]?.startsWith("image/"))
    throw badRequest("social_media_type_invalid");
  if ((format === "feed_video" || format === "reel") && !mediaTypes[0]?.startsWith("video/"))
    throw badRequest("social_media_type_invalid");
  if ((body?.length ?? 0) > 2_200) throw badRequest("social_caption_too_long");
  if (linkUrl) throw badRequest("social_instagram_link_not_supported");
}

export async function listSocialPosts(
  database: typeof db,
  workspaceId: string,
  filters: {
    status?: string;
    clientId?: string;
    accountId?: string;
    from?: string;
    to?: string;
    search?: string;
    limit?: number;
  } = {},
) {
  const from = normalizeDate(filters.from, "from");
  const to = normalizeDate(filters.to, "to");
  const rows = await database
    .select({
      client: socialClients,
      post: socialPosts,
    })
    .from(socialPosts)
    .innerJoin(socialClients, eq(socialClients.id, socialPosts.socialClientId))
    .where(
      and(
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
        filters.status && filters.status !== "all"
          ? eq(socialPosts.status, filters.status)
          : undefined,
        filters.clientId ? eq(socialPosts.socialClientId, filters.clientId) : undefined,
        from ? gte(socialPosts.createdAt, from) : undefined,
        to ? lte(socialPosts.createdAt, to) : undefined,
        filters.search
          ? sql`(${socialPosts.title} ilike ${`%${filters.search}%`} or ${socialPosts.body} ilike ${`%${filters.search}%`})`
          : undefined,
      ),
    )
    .orderBy(desc(socialPosts.createdAt))
    .limit(Math.min(Math.max(filters.limit ?? 100, 1), 200));
  const posts = await hydratePosts(
    database,
    workspaceId,
    rows.map((row) => ({ client: row.client, post: row.post })),
  );
  return filters.accountId
    ? posts.filter((post) => post.targets.some((target) => target.accountId === filters.accountId))
    : posts;
}

export async function getSocialPost(database: typeof db, workspaceId: string, id: string) {
  const [row] = await database
    .select({ client: socialClients, post: socialPosts })
    .from(socialPosts)
    .innerJoin(socialClients, eq(socialClients.id, socialPosts.socialClientId))
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!row) throw notFound("social_post_not_found");
  const [post] = await hydratePosts(database, workspaceId, [row]);
  return { client: publicClient(row.client), post: post! };
}

export function publicClient(client: typeof socialClients.$inferSelect) {
  return {
    color: client.color,
    id: client.id,
    name: client.name,
    organizationId: client.organizationId,
    timezone: client.timezone,
  };
}

async function hydratePosts(
  database: typeof db,
  workspaceId: string,
  rows: Array<{ client: typeof socialClients.$inferSelect; post: typeof socialPosts.$inferSelect }>,
) {
  if (!rows.length) return [];
  const postIds = rows.map((row) => row.post.id);
  const targets = await database
    .select({ account: socialAccounts, target: socialPostTargets })
    .from(socialPostTargets)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialPostTargets.accountId))
    .where(
      and(
        eq(socialPostTargets.workspaceId, workspaceId),
        inArray(socialPostTargets.postId, postIds),
      ),
    )
    .orderBy(asc(socialPostTargets.createdAt));
  const mediaRows = await database
    .select({ asset: socialMediaAssets, media: socialPostMedia })
    .from(socialPostMedia)
    .innerJoin(socialMediaAssets, eq(socialMediaAssets.id, socialPostMedia.assetId))
    .where(
      and(eq(socialPostMedia.workspaceId, workspaceId), inArray(socialPostMedia.postId, postIds)),
    )
    .orderBy(asc(socialPostMedia.position));
  return rows.map(({ client, post }) => ({
    approvedAt: post.approvedAt,
    body: post.body,
    client: publicClient(client),
    createdAt: post.createdAt,
    firstComment: post.firstComment,
    id: post.id,
    linkUrl: post.linkUrl,
    media: mediaRows
      .filter((row) => row.media.postId === post.id)
      .map(({ asset, media }) => ({
        altText: media.altText,
        contentType: asset.contentType,
        fileName: asset.fileName,
        id: asset.id,
        position: media.position,
        previewUrl: `/social/media/${asset.id}/content`,
        role: media.role,
        sizeBytes: asset.sizeBytes,
      })),
    publishedAt: post.publishedAt,
    rejectionReason: post.rejectionReason,
    scheduledAt: post.scheduledAt,
    status: post.status,
    targets: targets
      .filter((row) => row.target.postId === post.id)
      .map(({ account, target }) => ({
        account: {
          avatarUrl: account.avatarUrl,
          displayName: account.displayName ?? account.username ?? account.externalAccountId,
          id: account.id,
          platform: account.platform,
          username: account.username,
        },
        accountId: target.accountId,
        errorCode: target.errorCode,
        errorMessage: target.errorMessage,
        externalPostId: target.externalPostId,
        format: target.format,
        id: target.id,
        permalink: target.permalink,
        platform: target.platform,
        publishedAt: target.publishedAt,
        scheduledAt: target.scheduledAt,
        status: target.status,
      })),
    timezone: post.timezone,
    title: post.title,
    updatedAt: post.updatedAt,
    version: post.version,
  }));
}

async function resolveTargets(
  database: typeof db,
  workspaceId: string,
  socialClientId: string,
  targets: SocialPostTargetInput[],
  mediaTypes: string[],
  body: string | null,
  linkUrl: string | null,
) {
  if (!targets.length) throw badRequest("social_targets_required");
  const accountIds = [...new Set(targets.map((target) => target.accountId))];
  if (accountIds.length !== targets.length) throw badRequest("social_target_duplicate");
  const accounts = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.workspaceId, workspaceId),
        inArray(socialAccounts.id, accountIds),
        isNull(socialAccounts.archivedAt),
      ),
    );
  const byId = new Map(accounts.map((account) => [account.id, account]));
  for (const target of targets) {
    const account = byId.get(target.accountId);
    if (!account) throw badRequest("social_account_not_found");
    if (account.socialClientId !== socialClientId)
      throw badRequest("social_account_client_mismatch");
    if (account.status !== "connected") throw badRequest("social_account_paused");
    validateFormat(account.platform, target.format, mediaTypes, body, linkUrl);
    if (
      !account.capabilities.includes(
        target.format === "carousel"
          ? "publish_carousel"
          : target.format === "reel"
            ? "publish_reel"
            : target.format === "story"
              ? "publish_story"
              : target.format === "feed_video"
                ? "publish_video"
                : target.format === "feed_image"
                  ? "publish_image"
                  : "publish_text",
      )
    ) {
      throw badRequest("social_account_capability_missing");
    }
  }
  return byId;
}

async function resolveMedia(
  database: typeof db,
  workspaceId: string,
  media: Array<{ assetId: string; role?: string; altText?: string | null }>,
) {
  if (!media.length) return [];
  const ids = [...new Set(media.map((item) => item.assetId))];
  if (ids.length !== media.length) throw badRequest("social_media_duplicate");
  const assets = await database
    .select()
    .from(socialMediaAssets)
    .where(
      and(
        eq(socialMediaAssets.workspaceId, workspaceId),
        inArray(socialMediaAssets.id, ids),
        isNull(socialMediaAssets.archivedAt),
      ),
    );
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return media.map((item) => {
    const asset = byId.get(item.assetId);
    if (!asset || asset.status !== "ready") throw badRequest("social_media_not_found");
    return {
      asset,
      altText: item.altText ?? null,
      role: item.role ?? (asset.contentType.startsWith("video/") ? "video" : "image"),
    };
  });
}

export async function createSocialPost(
  database: typeof db,
  workspaceId: string,
  input: SocialPostInput,
  actor: SocialActor,
) {
  const [client] = await database
    .select()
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
  const media = await resolveMedia(database, workspaceId, input.media);
  const body = input.body?.trim() || null;
  const linkUrl = input.linkUrl?.trim() || null;
  const accounts = await resolveTargets(
    database,
    workspaceId,
    input.socialClientId,
    input.targets,
    media.map((item) => item.asset.contentType),
    body,
    linkUrl,
  );
  const scheduledAt = normalizeDate(input.scheduledAt, "scheduled_at");
  const post = await database.transaction(async (tx) => {
    const [created] = await tx
      .insert(socialPosts)
      .values({
        body,
        createdByMembershipId: actor.membershipId,
        firstComment: input.firstComment?.trim() || null,
        linkUrl,
        scheduledAt,
        socialClientId: input.socialClientId,
        status: "draft",
        timezone: assertTimezone(input.timezone) ?? client.timezone,
        title: input.title?.trim() || null,
        workspaceId,
      })
      .returning();
    await tx.insert(socialPostTargets).values(
      input.targets.map((target) => ({
        accountId: target.accountId,
        format: target.format,
        platform: accounts.get(target.accountId)!.platform,
        postId: created!.id,
        scheduledAt: normalizeDate(target.scheduledAt, "target_scheduled_at"),
        status: "pending",
        workspaceId,
      })),
    );
    if (media.length) {
      await tx.insert(socialPostMedia).values(
        media.map((item, index) => ({
          altText: item.altText,
          assetId: item.asset.id,
          position: index,
          postId: created!.id,
          role: item.role,
          workspaceId,
        })),
      );
    }
    return created!;
  });
  await createAuditLog(database, {
    action: "social.post.created",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: {
      accountCount: input.targets.length,
      mediaCount: media.length,
      socialClientId: input.socialClientId,
    },
    resourceId: post.id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, post.id)).post;
}

export async function updateSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  input: SocialPostInput,
  expectedVersion: number | undefined,
  actor: SocialActor,
) {
  const [current] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!current) throw notFound("social_post_not_found");
  if (!editableStatuses.has(current.status) && current.status !== "pending_approval")
    throw conflict("social_post_not_editable");
  if (expectedVersion !== undefined && current.version !== expectedVersion)
    throw conflict("social_post_changed");
  const [client] = await database
    .select()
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
  const media = await resolveMedia(database, workspaceId, input.media);
  const body = input.body?.trim() || null;
  const linkUrl = input.linkUrl?.trim() || null;
  const accounts = await resolveTargets(
    database,
    workspaceId,
    input.socialClientId,
    input.targets,
    media.map((item) => item.asset.contentType),
    body,
    linkUrl,
  );
  const scheduledAt = normalizeDate(input.scheduledAt, "scheduled_at");
  await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(socialPosts)
      .set({
        approvedAt: null,
        approvedByMembershipId: null,
        body,
        firstComment: input.firstComment?.trim() || null,
        linkUrl,
        rejectedAt: null,
        rejectedByMembershipId: null,
        rejectionReason: null,
        scheduledAt,
        socialClientId: input.socialClientId,
        status: "draft",
        timezone: assertTimezone(input.timezone) ?? current.timezone,
        title: input.title?.trim() || null,
        updatedAt: new Date(),
        version: current.version + 1,
      })
      .where(
        and(
          eq(socialPosts.id, id),
          eq(socialPosts.workspaceId, workspaceId),
          eq(socialPosts.version, current.version),
        ),
      )
      .returning({ id: socialPosts.id });
    if (!updated) throw conflict("social_post_changed");
    await tx
      .delete(socialPostTargets)
      .where(and(eq(socialPostTargets.postId, id), eq(socialPostTargets.workspaceId, workspaceId)));
    await tx.insert(socialPostTargets).values(
      input.targets.map((target) => ({
        accountId: target.accountId,
        format: target.format,
        platform: accounts.get(target.accountId)!.platform,
        postId: id,
        scheduledAt: normalizeDate(target.scheduledAt, "target_scheduled_at"),
        status: "pending",
        workspaceId,
      })),
    );
    await tx
      .delete(socialPostMedia)
      .where(and(eq(socialPostMedia.postId, id), eq(socialPostMedia.workspaceId, workspaceId)));
    if (media.length) {
      await tx.insert(socialPostMedia).values(
        media.map((item, index) => ({
          altText: item.altText,
          assetId: item.asset.id,
          position: index,
          postId: id,
          role: item.role,
          workspaceId,
        })),
      );
    }
  });
  await createAuditLog(database, {
    action: "social.post.updated",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { accountCount: input.targets.length, mediaCount: media.length },
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function submitSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status !== "draft" && post.status !== "rejected")
    throw conflict("social_post_not_submittable");
  const [updated] = await database
    .update(socialPosts)
    .set({
      rejectedAt: null,
      rejectedByMembershipId: null,
      rejectionReason: null,
      status: "pending_approval",
      updatedAt: new Date(),
      version: post.version + 1,
    })
    .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
    .returning();
  if (!updated) throw conflict("social_post_changed");
  await createAuditLog(database, {
    action: "social.post.submitted",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function approveSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status !== "pending_approval") throw conflict("social_post_not_pending_approval");
  if (post.createdByMembershipId === actor.membershipId)
    throw conflict("social_approval_separation_required");
  const [updated] = await database
    .update(socialPosts)
    .set({
      approvedAt: new Date(),
      approvedByMembershipId: actor.membershipId,
      status: "approved",
      updatedAt: new Date(),
      version: post.version + 1,
    })
    .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
    .returning();
  if (!updated) throw conflict("social_post_changed");
  await createAuditLog(database, {
    action: "social.post.approved",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function rejectSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  reason: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status !== "pending_approval") throw conflict("social_post_not_pending_approval");
  const [updated] = await database
    .update(socialPosts)
    .set({
      rejectedAt: new Date(),
      rejectedByMembershipId: actor.membershipId,
      rejectionReason: reason,
      status: "rejected",
      updatedAt: new Date(),
      version: post.version + 1,
    })
    .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
    .returning();
  if (!updated) throw conflict("social_post_changed");
  await createAuditLog(database, {
    action: "social.post.rejected",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { reason },
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function scheduleSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  input: { scheduledAt: string; timezone?: string },
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status !== "approved" && post.status !== "scheduled")
    throw conflict("social_post_not_approved");
  const scheduledAt = normalizeDate(input.scheduledAt, "scheduled_at");
  if (!scheduledAt || scheduledAt.getTime() <= Date.now() + 30_000)
    throw badRequest("social_schedule_in_future_required");
  const targets = await database
    .select()
    .from(socialPostTargets)
    .where(and(eq(socialPostTargets.postId, id), eq(socialPostTargets.workspaceId, workspaceId)));
  if (!targets.length) throw badRequest("social_targets_required");
  const version = post.version + 1;
  await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(socialPosts)
      .set({
        scheduledAt,
        status: "scheduled",
        timezone: assertTimezone(input.timezone) ?? post.timezone,
        updatedAt: new Date(),
        version,
      })
      .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
      .returning({ id: socialPosts.id });
    if (!updated) throw conflict("social_post_changed");
    await tx
      .update(socialJobs)
      .set({ state: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(socialJobs.postId, id),
          eq(socialJobs.kind, "publish_post"),
          inArray(socialJobs.state, ["pending", "retry"]),
        ),
      );
    for (const target of targets) {
      const targetAt = target.scheduledAt ?? scheduledAt;
      await tx
        .update(socialPostTargets)
        .set({
          errorCode: null,
          errorMessage: null,
          scheduledAt: targetAt,
          status: "scheduled",
          updatedAt: new Date(),
        })
        .where(eq(socialPostTargets.id, target.id));
      await tx
        .insert(socialJobs)
        .values({
          kind: "publish_post",
          maxAttempts: 5,
          payload: { postId: id, targetId: target.id },
          postId: id,
          requestKey: `publish:${target.id}:${version}`,
          runAfter: targetAt,
          targetId: target.id,
          workspaceId,
        })
        .onConflictDoNothing();
    }
  });
  await createAuditLog(database, {
    action: "social.post.scheduled",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { scheduledAt: scheduledAt.toISOString(), targetCount: targets.length },
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function publishSocialPostNow(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status !== "approved" && post.status !== "scheduled")
    throw conflict("social_post_not_approved");
  const targets = await database
    .select()
    .from(socialPostTargets)
    .where(and(eq(socialPostTargets.postId, id), eq(socialPostTargets.workspaceId, workspaceId)));
  if (!targets.length) throw badRequest("social_targets_required");
  const now = new Date();
  const version = post.version + 1;
  await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(socialPosts)
      .set({ scheduledAt: now, status: "scheduled", updatedAt: now, version })
      .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
      .returning({ id: socialPosts.id });
    if (!updated) throw conflict("social_post_changed");
    await tx
      .update(socialJobs)
      .set({ state: "cancelled", updatedAt: now })
      .where(
        and(
          eq(socialJobs.postId, id),
          eq(socialJobs.kind, "publish_post"),
          inArray(socialJobs.state, ["pending", "retry"]),
        ),
      );
    for (const target of targets) {
      await tx
        .update(socialPostTargets)
        .set({
          errorCode: null,
          errorMessage: null,
          scheduledAt: now,
          status: "scheduled",
          updatedAt: now,
        })
        .where(eq(socialPostTargets.id, target.id));
      await tx
        .insert(socialJobs)
        .values({
          kind: "publish_post",
          maxAttempts: 5,
          payload: { postId: id, targetId: target.id },
          postId: id,
          requestKey: `publish:${target.id}:${version}:now`,
          runAfter: now,
          targetId: target.id,
          workspaceId,
        })
        .onConflictDoNothing();
    }
  });
  await createAuditLog(database, {
    action: "social.post.publish_requested",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { targetCount: targets.length },
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function cancelSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (!cancellableStatuses.has(post.status)) throw conflict("social_post_not_cancellable");
  await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(socialPosts)
      .set({ status: "cancelled", updatedAt: new Date(), version: post.version + 1 })
      .where(and(eq(socialPosts.id, id), eq(socialPosts.version, post.version)))
      .returning({ id: socialPosts.id });
    if (!updated) throw conflict("social_post_changed");
    await tx
      .update(socialPostTargets)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(socialPostTargets.postId, id),
          inArray(socialPostTargets.status, ["pending", "scheduled"]),
        ),
      );
    await tx
      .update(socialJobs)
      .set({ state: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(socialJobs.postId, id),
          eq(socialJobs.kind, "publish_post"),
          inArray(socialJobs.state, ["pending", "retry"]),
        ),
      );
  });
  await createAuditLog(database, {
    action: "social.post.cancelled",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, id)).post;
}

export async function archiveSocialPost(
  database: typeof db,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(
      and(
        eq(socialPosts.id, id),
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
      ),
    )
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  if (post.status === "publishing") throw conflict("social_post_publishing");
  await database
    .update(socialPosts)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(socialPosts.id, id));
  await createAuditLog(database, {
    action: "social.post.archived",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: id,
    resourceType: "social_post",
    workspaceId,
  });
  return { ok: true };
}

export async function retrySocialPostTarget(
  database: typeof db,
  workspaceId: string,
  postId: string,
  targetId: string,
  actor: SocialActor,
) {
  const [target] = await database
    .select()
    .from(socialPostTargets)
    .where(
      and(
        eq(socialPostTargets.id, targetId),
        eq(socialPostTargets.postId, postId),
        eq(socialPostTargets.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!target) throw notFound("social_target_not_found");
  if (target.status !== "failed") throw conflict("social_target_not_failed");
  const [post] = await database
    .select()
    .from(socialPosts)
    .where(and(eq(socialPosts.id, postId), eq(socialPosts.workspaceId, workspaceId)))
    .limit(1);
  if (!post) throw notFound("social_post_not_found");
  await database.transaction(async (tx) => {
    await tx
      .update(socialPostTargets)
      .set({
        errorCode: null,
        errorMessage: null,
        status: "scheduled",
        scheduledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(socialPostTargets.id, targetId));
    await tx
      .update(socialPosts)
      .set({
        status: "scheduled",
        scheduledAt: new Date(),
        updatedAt: new Date(),
        version: post.version + 1,
      })
      .where(eq(socialPosts.id, postId));
    await tx
      .insert(socialJobs)
      .values({
        kind: "publish_post",
        payload: { postId, targetId },
        postId,
        requestKey: `publish:${targetId}:${post.version + 1}:retry`,
        runAfter: new Date(),
        targetId,
        workspaceId,
      })
      .onConflictDoNothing();
  });
  await createAuditLog(database, {
    action: "social.post.retried",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { targetId },
    resourceId: postId,
    resourceType: "social_post",
    workspaceId,
  });
  return (await getSocialPost(database, workspaceId, postId)).post;
}

export async function socialCalendar(
  database: typeof db,
  workspaceId: string,
  input: { from: string; to: string; clientId?: string },
) {
  const from = normalizeDate(input.from, "from");
  const to = normalizeDate(input.to, "to");
  if (!from || !to) throw badRequest("social_calendar_range_required");
  const rows = await database
    .select({ client: socialClients, post: socialPosts })
    .from(socialPosts)
    .innerJoin(socialClients, eq(socialClients.id, socialPosts.socialClientId))
    .where(
      and(
        eq(socialPosts.workspaceId, workspaceId),
        isNull(socialPosts.archivedAt),
        input.clientId ? eq(socialPosts.socialClientId, input.clientId) : undefined,
        inArray(socialPosts.status, [
          "scheduled",
          "publishing",
          "published",
          "failed",
          "partially_published",
        ]),
        gte(socialPosts.scheduledAt, from),
        lte(socialPosts.scheduledAt, to),
      ),
    )
    .orderBy(asc(socialPosts.scheduledAt));
  return await hydratePosts(database, workspaceId, rows);
}

export async function socialPostCounts(database: typeof db, workspaceId: string) {
  const rows = await database
    .select({ status: socialPosts.status })
    .from(socialPosts)
    .where(and(eq(socialPosts.workspaceId, workspaceId), isNull(socialPosts.archivedAt)));
  return {
    approved: rows.filter((row) => row.status === "approved").length,
    drafts: rows.filter((row) => row.status === "draft" || row.status === "rejected").length,
    failed: rows.filter((row) => row.status === "failed" || row.status === "partially_published")
      .length,
    pendingApproval: rows.filter((row) => row.status === "pending_approval").length,
    published: rows.filter((row) => row.status === "published").length,
    scheduled: rows.filter((row) => row.status === "scheduled" || row.status === "publishing")
      .length,
    total: rows.length,
  };
}

export function pendingSocialPublishJobs(database: typeof db, workspaceId: string) {
  return database
    .select()
    .from(socialJobs)
    .where(
      and(
        eq(socialJobs.workspaceId, workspaceId),
        eq(socialJobs.kind, "publish_post"),
        inArray(socialJobs.state, ["pending", "retry"]),
      ),
    )
    .orderBy(asc(socialJobs.runAfter))
    .limit(50);
}
