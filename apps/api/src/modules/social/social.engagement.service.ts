import { and, asc, count, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import {
  pipelineStages,
  pipelines,
  socialAccounts,
  socialClients,
  socialEngagementItems,
  socialEngagementReplies,
  socialJobs,
  socialPostTargets,
  socialSyncStates,
  type db,
} from "@scalyns/db";

import { randomUUID } from "node:crypto";

import type { ApiEnv } from "../../shared/env.js";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { createContact } from "../contacts/contacts.service.js";
import { createLead } from "../pipelines/pipeline.service.js";
import { createMetaProvider } from "./providers/meta.provider.js";
import { SocialProviderError, type SocialActor } from "./social.types.js";
import type { Logger } from "../../shared/logger.js";

export interface EngagementFilters {
  status?: string;
  type?: string;
  clientId?: string;
  accountId?: string;
  platform?: string;
  assignedTo?: string;
  search?: string;
  cursor?: string;
  limit: number;
}

function encodeCursor(item: { id: string; receivedAt: Date }): string {
  return Buffer.from(`${item.receivedAt.toISOString()}|${item.id}`).toString("base64url");
}

function decodeCursor(cursor: string | undefined): { date: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [value, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
    const date = new Date(value!);
    if (Number.isNaN(date.getTime()) || !id) return null;
    return { date, id };
  } catch {
    return null;
  }
}

export async function listSocialEngagement(
  database: typeof db,
  workspaceId: string,
  filters: EngagementFilters,
) {
  const cursor = decodeCursor(filters.cursor);
  const where = and(
    eq(socialEngagementItems.workspaceId, workspaceId),
    filters.status && filters.status !== "all"
      ? filters.status === "open"
        ? inArray(socialEngagementItems.status, ["unread", "read"])
        : eq(socialEngagementItems.status, filters.status)
      : undefined,
    filters.type && filters.type !== "all"
      ? eq(socialEngagementItems.type, filters.type)
      : undefined,
    filters.clientId ? eq(socialEngagementItems.socialClientId, filters.clientId) : undefined,
    filters.accountId ? eq(socialEngagementItems.accountId, filters.accountId) : undefined,
    filters.platform && filters.platform !== "all"
      ? eq(socialEngagementItems.platform, filters.platform)
      : undefined,
    filters.assignedTo
      ? eq(socialEngagementItems.assignedToMembershipId, filters.assignedTo)
      : undefined,
    filters.search
      ? sql`(${socialEngagementItems.body} ilike ${`%${filters.search}%`} or ${socialEngagementItems.authorName} ilike ${`%${filters.search}%`})`
      : undefined,
    cursor
      ? or(
          lt(socialEngagementItems.receivedAt, cursor.date),
          and(
            eq(socialEngagementItems.receivedAt, cursor.date),
            lt(socialEngagementItems.id, cursor.id),
          ),
        )
      : undefined,
  );
  const rows = await database
    .select({
      account: socialAccounts,
      client: socialClients,
      item: socialEngagementItems,
    })
    .from(socialEngagementItems)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialEngagementItems.accountId))
    .innerJoin(socialClients, eq(socialClients.id, socialEngagementItems.socialClientId))
    .where(where)
    .orderBy(desc(socialEngagementItems.receivedAt), desc(socialEngagementItems.id))
    .limit(filters.limit);
  const [total] = await database
    .select({ value: count() })
    .from(socialEngagementItems)
    .where(eq(socialEngagementItems.workspaceId, workspaceId));
  const counts = await database
    .select({ status: socialEngagementItems.status, type: socialEngagementItems.type })
    .from(socialEngagementItems)
    .where(eq(socialEngagementItems.workspaceId, workspaceId));
  const nextCursor =
    rows.length === filters.limit ? encodeCursor(rows[rows.length - 1]!.item) : null;
  return {
    counts: {
      open: counts.filter((item) => item.status === "unread" || item.status === "read").length,
      reviews: counts.filter((item) => item.type === "review").length,
      total: Number(total?.value ?? 0),
      unread: counts.filter((item) => item.status === "unread").length,
    },
    items: rows.map(({ account, client, item }) => ({
      account: {
        avatarUrl: account.avatarUrl,
        displayName: account.displayName ?? account.username ?? account.externalAccountId,
        id: account.id,
        platform: account.platform,
        username: account.username,
      },
      assignedToMembershipId: item.assignedToMembershipId,
      authorAvatarUrl: item.authorAvatarUrl,
      authorName: item.authorName,
      body: item.body,
      client: { color: client.color, id: client.id, name: client.name },
      contactId: item.contactId,
      externalId: item.externalId,
      externalPostId: item.externalPostId,
      id: item.id,
      leadId: item.leadId,
      permalink: item.permalink,
      platform: item.platform,
      rating: item.rating,
      receivedAt: item.receivedAt,
      repliedAt: item.repliedAt,
      status: item.status,
      type: item.type,
    })),
    pagination: { nextCursor, total: Number(total?.value ?? 0) },
  };
}

export async function getSocialEngagement(database: typeof db, workspaceId: string, id: string) {
  const [row] = await database
    .select({ account: socialAccounts, client: socialClients, item: socialEngagementItems })
    .from(socialEngagementItems)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialEngagementItems.accountId))
    .innerJoin(socialClients, eq(socialClients.id, socialEngagementItems.socialClientId))
    .where(
      and(eq(socialEngagementItems.id, id), eq(socialEngagementItems.workspaceId, workspaceId)),
    )
    .limit(1);
  if (!row) throw notFound("social_engagement_not_found");
  const replies = await database
    .select()
    .from(socialEngagementReplies)
    .where(
      and(
        eq(socialEngagementReplies.itemId, id),
        eq(socialEngagementReplies.workspaceId, workspaceId),
      ),
    )
    .orderBy(asc(socialEngagementReplies.createdAt));
  return {
    account: {
      avatarUrl: row.account.avatarUrl,
      displayName: row.account.displayName ?? row.account.username ?? row.account.externalAccountId,
      id: row.account.id,
      platform: row.account.platform,
      username: row.account.username,
    },
    client: { color: row.client.color, id: row.client.id, name: row.client.name },
    item: row.item,
    replies,
  };
}

export async function updateSocialEngagement(
  database: typeof db,
  workspaceId: string,
  id: string,
  input: {
    status?: "unread" | "read" | "resolved" | "ignored" | "replied";
    assignedToMembershipId?: string | null;
  },
  actor: SocialActor,
) {
  const [item] = await database
    .select()
    .from(socialEngagementItems)
    .where(
      and(eq(socialEngagementItems.id, id), eq(socialEngagementItems.workspaceId, workspaceId)),
    )
    .limit(1);
  if (!item) throw notFound("social_engagement_not_found");
  const [updated] = await database
    .update(socialEngagementItems)
    .set({
      assignedToMembershipId:
        input.assignedToMembershipId === undefined
          ? item.assignedToMembershipId
          : input.assignedToMembershipId,
      readAt:
        input.status === "read" || input.status === "resolved"
          ? (item.readAt ?? new Date())
          : item.readAt,
      status: input.status ?? item.status,
      updatedAt: new Date(),
    })
    .where(
      and(eq(socialEngagementItems.id, id), eq(socialEngagementItems.workspaceId, workspaceId)),
    )
    .returning();
  await createAuditLog(database, {
    action: "social.engagement.updated",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { assignedToMembershipId: input.assignedToMembershipId, status: input.status },
    resourceId: id,
    resourceType: "social_engagement",
    workspaceId,
  });
  return updated!;
}

export async function replyToSocialEngagement(
  database: typeof db,
  env: ApiEnv,
  workspaceId: string,
  id: string,
  body: string,
  actor: SocialActor,
) {
  const message = body.trim();
  if (!message) throw badRequest("social_reply_required");
  if (message.length > 2_200) throw badRequest("social_reply_too_long");
  const [row] = await database
    .select({ account: socialAccounts, item: socialEngagementItems })
    .from(socialEngagementItems)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialEngagementItems.accountId))
    .where(
      and(eq(socialEngagementItems.id, id), eq(socialEngagementItems.workspaceId, workspaceId)),
    )
    .limit(1);
  if (!row) throw notFound("social_engagement_not_found");
  if (row.account.status !== "connected") throw badRequest("social_account_paused");
  if (!row.account.accessTokenEncrypted) throw badRequest("social_account_needs_reauth");
  const token = decryptSecret(row.account.accessTokenEncrypted, env.secretsEncryptionKey);
  if (!token) throw badRequest("social_account_needs_reauth");
  const [pending] = await database
    .insert(socialEngagementReplies)
    .values({
      body: message,
      itemId: id,
      sentByMembershipId: actor.membershipId,
      status: "pending",
      workspaceId,
    })
    .returning();
  try {
    const result = await createMetaProvider(env).reply(
      row.account as never,
      token,
      row.item.type === "review" ? "review" : "comment",
      row.item.externalId,
      message,
    );
    const [reply] = await database
      .update(socialEngagementReplies)
      .set({
        externalId: result.externalId,
        sentAt: new Date(),
        status: "sent",
        updatedAt: new Date(),
      })
      .where(eq(socialEngagementReplies.id, pending!.id))
      .returning();
    await database
      .update(socialEngagementItems)
      .set({ repliedAt: new Date(), status: "replied", updatedAt: new Date() })
      .where(eq(socialEngagementItems.id, id));
    await createAuditLog(database, {
      action: "social.engagement.replied",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      metadata: { engagementType: row.item.type, platform: row.item.platform },
      resourceId: id,
      resourceType: "social_engagement",
      workspaceId,
    });
    return { reply };
  } catch (error) {
    const providerError =
      error instanceof SocialProviderError
        ? error
        : new SocialProviderError(
            "social_reply_failed",
            error instanceof Error ? error.message : "Reply failed.",
          );
    await database
      .update(socialEngagementReplies)
      .set({
        errorCode: providerError.code,
        errorMessage: providerError.message.slice(0, 2_000),
        status: "failed",
        updatedAt: new Date(),
      })
      .where(eq(socialEngagementReplies.id, pending!.id));
    throw badRequest(providerError.code);
  }
}

export async function convertSocialEngagementToLead(
  database: typeof db,
  env: ApiEnv,
  workspaceId: string,
  id: string,
  actor: SocialActor,
) {
  const [row] = await database
    .select({ account: socialAccounts, client: socialClients, item: socialEngagementItems })
    .from(socialEngagementItems)
    .innerJoin(socialAccounts, eq(socialAccounts.id, socialEngagementItems.accountId))
    .innerJoin(socialClients, eq(socialClients.id, socialEngagementItems.socialClientId))
    .where(
      and(eq(socialEngagementItems.id, id), eq(socialEngagementItems.workspaceId, workspaceId)),
    )
    .limit(1);
  if (!row) throw notFound("social_engagement_not_found");
  if (row.item.leadId) throw conflict("social_engagement_already_linked");
  const [pipeline] = await database
    .select()
    .from(pipelines)
    .where(and(eq(pipelines.workspaceId, workspaceId), isNull(pipelines.archivedAt)))
    .orderBy(desc(pipelines.isDefault), asc(pipelines.createdAt))
    .limit(1);
  if (!pipeline) throw badRequest("social_pipeline_required");
  const [stage] = await database
    .select()
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.pipelineId, pipeline.id),
        isNull(pipelineStages.archivedAt),
        inArray(pipelineStages.type, ["open", "new"]),
      ),
    )
    .orderBy(asc(pipelineStages.order))
    .limit(1);
  if (!stage) throw badRequest("social_pipeline_stage_required");
  let contactId = row.item.contactId;
  if (!contactId) {
    const created = await createContact(
      database,
      {
        addresses: [],
        customFields: { socialPlatform: row.item.platform, socialUsername: row.item.authorName },
        emails: [],
        forced: true,
        fullName: row.item.authorName ?? "Social contact",
        organizationId: row.client.organizationId ?? undefined,
        phones: [],
        primaryEmail: undefined,
        primaryPhone: undefined,
        tags: ["social"],
        type: "person",
      },
      actor,
    );
    const createdContact = "contact" in created ? created.contact : undefined;
    if (!createdContact) throw badRequest("social_contact_creation_failed");
    contactId = createdContact.id;
  }
  const lead = await createLead(
    database,
    {
      contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
      customFields: { socialEngagementId: id, socialExternalId: row.item.externalId },
      description: row.item.body ?? undefined,
      organizationId: row.client.organizationId ?? undefined,
      pipelineId: pipeline.id,
      primaryContactId: contactId ?? undefined,
      source: row.item.platform,
      stageId: stage.id,
      tags: ["social"],
      title: `Social lead — ${row.item.authorName ?? row.item.platform}`,
    },
    actor,
    { auditMetadata: { socialEngagementId: id } },
  );
  await database
    .update(socialEngagementItems)
    .set({
      contactId: contactId ?? null,
      leadId: lead.lead.id,
      status: "resolved",
      updatedAt: new Date(),
    })
    .where(eq(socialEngagementItems.id, id));
  await createAuditLog(database, {
    action: "social.engagement.lead_created",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { leadId: lead.lead.id },
    resourceId: id,
    resourceType: "social_engagement",
    workspaceId,
  });
  return { contactId, leadId: lead.lead.id };
}

export async function upsertEngagementItem(
  database: typeof db,
  input: {
    workspaceId: string;
    account: typeof socialAccounts.$inferSelect;
    item: {
      type: "comment" | "review";
      externalId: string;
      externalParentId: string | null;
      externalPostId: string | null;
      permalink: string | null;
      authorExternalId: string | null;
      authorName: string | null;
      authorAvatarUrl: string | null;
      body: string | null;
      rating: number | null;
      receivedAt: Date;
      raw: Record<string, unknown>;
    };
  },
) {
  let postTargetId: string | null = null;
  if (input.item.externalPostId) {
    const [target] = await database
      .select({ id: socialPostTargets.id })
      .from(socialPostTargets)
      .where(
        and(
          eq(socialPostTargets.workspaceId, input.workspaceId),
          eq(socialPostTargets.accountId, input.account.id),
          eq(socialPostTargets.externalPostId, input.item.externalPostId),
        ),
      )
      .limit(1);
    postTargetId = target?.id ?? null;
  }
  const [item] = await database
    .insert(socialEngagementItems)
    .values({
      accountId: input.account.id,
      authorAvatarUrl: input.item.authorAvatarUrl,
      authorExternalId: input.item.authorExternalId,
      authorName: input.item.authorName,
      body: input.item.body,
      externalId: input.item.externalId,
      externalParentId: input.item.externalParentId,
      externalPostId: input.item.externalPostId,
      permalink: input.item.permalink,
      platform: input.account.platform,
      postTargetId,
      rating: input.item.rating,
      rawPayload: input.item.raw,
      receivedAt: input.item.receivedAt,
      socialClientId: input.account.socialClientId,
      status: "unread",
      type: input.item.type,
      workspaceId: input.workspaceId,
    })
    .onConflictDoUpdate({
      target: [
        socialEngagementItems.workspaceId,
        socialEngagementItems.platform,
        socialEngagementItems.externalId,
      ],
      set: {
        authorAvatarUrl: input.item.authorAvatarUrl,
        authorName: input.item.authorName,
        body: input.item.body,
        permalink: input.item.permalink,
        rating: input.item.rating,
        rawPayload: input.item.raw,
        updatedAt: new Date(),
      },
    })
    .returning();
  return item!;
}

export async function enqueueSocialEngagementSync(
  database: typeof db,
  workspaceId: string,
  accountId: string,
  trigger: string,
) {
  const bucket = Math.floor(Date.now() / (5 * 60_000));
  const [job] = await database
    .insert(socialJobs)
    .values({
      accountId,
      kind: "sync_engagement",
      payload: { accountId, trigger },
      requestKey: `sync_engagement:${accountId}:${bucket}`,
      runAfter: new Date(),
      workspaceId,
    })
    .onConflictDoNothing()
    .returning();
  return { duplicate: !job, job };
}

export async function syncSocialAccountEngagement(
  database: typeof db,
  env: ApiEnv,
  workspaceId: string,
  accountId: string,
) {
  const [account] = await database
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, accountId),
        eq(socialAccounts.workspaceId, workspaceId),
        isNull(socialAccounts.archivedAt),
      ),
    )
    .limit(1);
  if (!account) throw notFound("social_account_not_found");
  if (account.status !== "connected") throw badRequest("social_account_paused");
  if (!["instagram_business", "facebook_page"].includes(account.platform))
    throw badRequest("social_platform_unsupported");
  if (!account.accessTokenEncrypted) throw badRequest("social_account_needs_reauth");
  const token = decryptSecret(account.accessTokenEncrypted, env.secretsEncryptionKey);
  if (!token) throw badRequest("social_account_needs_reauth");
  const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  const targets = await database
    .select({ externalPostId: socialPostTargets.externalPostId })
    .from(socialPostTargets)
    .where(
      and(
        eq(socialPostTargets.workspaceId, workspaceId),
        eq(socialPostTargets.accountId, accountId),
        eq(socialPostTargets.status, "published"),
        gte(socialPostTargets.publishedAt, since),
      ),
    )
    .orderBy(desc(socialPostTargets.publishedAt))
    .limit(30);
  const page = await createMetaProvider(env).fetchEngagement(account as never, token, {
    postExternalIds: targets
      .map((target) => target.externalPostId)
      .filter((id): id is string => Boolean(id)),
  });
  let imported = 0;
  for (const item of page.items) {
    await upsertEngagementItem(database, { account, item, workspaceId });
    imported += 1;
  }
  const now = new Date();
  await database
    .update(socialAccounts)
    .set({ lastEngagementAt: now, lastError: null, lastSyncedAt: now, updatedAt: now })
    .where(eq(socialAccounts.id, accountId));
  await database
    .insert(socialSyncStates)
    .values({
      accountId,
      cursor: page.nextCursor,
      kind: "engagement",
      lastSyncedAt: now,
      workspaceId,
    })
    .onConflictDoUpdate({
      target: [socialSyncStates.accountId, socialSyncStates.kind],
      set: { cursor: page.nextCursor, lastError: null, lastSyncedAt: now, updatedAt: now },
    });
  return { imported, accountId };
}

export async function runSocialEngagementQueue(
  database: typeof db,
  env: ApiEnv,
  logger: Logger,
  limit = 10,
) {
  if (!env.socialEnabled) return { processed: 0 };
  const now = new Date();
  const dueAccounts = await database
    .select({ id: socialAccounts.id, workspaceId: socialAccounts.workspaceId })
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.status, "connected"),
        inArray(socialAccounts.platform, ["instagram_business", "facebook_page"]),
        isNull(socialAccounts.archivedAt),
        or(
          isNull(socialAccounts.lastEngagementAt),
          lte(socialAccounts.lastEngagementAt, new Date(now.getTime() - 10 * 60_000)),
        ),
      ),
    )
    .limit(limit);
  for (const account of dueAccounts) {
    await enqueueSocialEngagementSync(database, account.workspaceId, account.id, "schedule");
  }
  const jobs = await database
    .select({ id: socialJobs.id })
    .from(socialJobs)
    .where(
      and(
        eq(socialJobs.kind, "sync_engagement"),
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
  let processed = 0;
  for (const candidate of jobs) {
    const [job] = await database
      .update(socialJobs)
      .set({
        attempts: sql`${socialJobs.attempts} + 1`,
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() + 120_000),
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
    if (!job) continue;
    processed += 1;
    const accountId =
      typeof job.payload.accountId === "string" ? job.payload.accountId : job.accountId;
    if (!accountId) {
      await database
        .update(socialJobs)
        .set({ completedAt: new Date(), state: "failed", updatedAt: new Date() })
        .where(eq(socialJobs.id, job.id));
      continue;
    }
    try {
      const result = await syncSocialAccountEngagement(database, env, job.workspaceId, accountId);
      await database
        .update(socialJobs)
        .set({ completedAt: new Date(), result, state: "completed", updatedAt: new Date() })
        .where(eq(socialJobs.id, job.id));
    } catch (error) {
      const providerError = error instanceof SocialProviderError ? error : null;
      const retryable = providerError ? providerError.retryable : true;
      const state = retryable && job.attempts < job.maxAttempts ? "retry" : "failed";
      logger.error("Social engagement sync failed", error);
      await database
        .update(socialJobs)
        .set({
          lastErrorCode: providerError?.code ?? "social_engagement_sync_failed",
          runAfter: new Date(Date.now() + Math.min(30 * 60_000, 2 ** job.attempts * 30_000)),
          state,
          updatedAt: new Date(),
        })
        .where(eq(socialJobs.id, job.id));
      await database
        .insert(socialSyncStates)
        .values({
          accountId,
          kind: "engagement",
          lastError: providerError?.code ?? "sync_failed",
          workspaceId: job.workspaceId,
        })
        .onConflictDoUpdate({
          target: [socialSyncStates.accountId, socialSyncStates.kind],
          set: { lastError: providerError?.code ?? "sync_failed", updatedAt: new Date() },
        });
    }
  }
  return { processed };
}
