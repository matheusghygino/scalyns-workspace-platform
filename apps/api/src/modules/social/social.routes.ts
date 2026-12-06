import { z } from "zod";

import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { badRequest } from "../../shared/http/errors.js";
import { readJson, readRawBody, type Router } from "../../shared/http/router.js";
import { requireAuth } from "../../shared/http/middleware.js";
import { requireSocialEnabled } from "./social.credentials.js";
import {
  disconnectSocialAccount,
  finalizeSocialDiscovery,
  getSocialDiscovery,
  handleMetaSocialCallback,
  listSocialAccounts,
  metaSocialConfigured,
  startMetaSocialOAuth,
  testSocialAccount,
  updateSocialAccount,
} from "./social.accounts.service.js";
import {
  createSocialClient,
  listSocialClients,
  updateSocialClient,
} from "./social.clients.service.js";
import {
  cancelSocialPost,
  createSocialPost,
  archiveSocialPost,
  getSocialPost,
  listSocialPosts,
  publishSocialPostNow,
  rejectSocialPost,
  retrySocialPostTarget,
  scheduleSocialPost,
  socialCalendar,
  socialPostCounts,
  submitSocialPost,
  updateSocialPost,
  approveSocialPost,
} from "./social.posts.service.js";
import {
  listSocialEngagement,
  getSocialEngagement,
  replyToSocialEngagement,
  updateSocialEngagement,
  convertSocialEngagementToLead,
  enqueueSocialEngagementSync,
} from "./social.engagement.service.js";
import {
  sendPublicSocialAsset,
  sendSocialAssetContent,
  uploadSocialAsset,
} from "./social.media.service.js";
import {
  processMetaDataDeletion,
  processMetaDeauthorize,
  processMetaWebhook,
  verifyMetaWebhookChallenge,
} from "./social.webhooks.service.js";

const idSchema = z.string().uuid();
const clientSchema = z
  .object({
    color: z.string().trim().max(32).nullable().optional(),
    name: z.string().trim().min(1).max(160).optional(),
    organizationId: z.string().uuid().nullable().optional(),
    timezone: z.string().trim().max(80).optional(),
  })
  .strict();
const accountUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(160).optional(),
    socialClientId: z.string().uuid().optional(),
    status: z.enum(["connected", "paused"]).optional(),
  })
  .strict();
const targetSchema = z
  .object({
    accountId: idSchema,
    format: z.enum(["feed_image", "feed_video", "carousel", "reel", "story", "facebook_post"]),
    scheduledAt: z.string().datetime().nullable().optional(),
  })
  .strict();
const postSchema = z
  .object({
    body: z.string().max(5_000).nullable().optional(),
    firstComment: z.string().max(2_200).nullable().optional(),
    linkUrl: z.string().url().max(2_000).nullable().optional(),
    media: z
      .array(
        z.object({
          altText: z.string().max(500).nullable().optional(),
          assetId: idSchema,
          role: z.string().max(20).optional(),
        }),
      )
      .max(10)
      .default([]),
    scheduledAt: z.string().datetime().nullable().optional(),
    socialClientId: idSchema,
    targets: z.array(targetSchema).min(1).max(20),
    timezone: z.string().trim().max(80).optional(),
    title: z.string().trim().max(160).nullable().optional(),
  })
  .strict();
const scheduleSchema = z
  .object({ scheduledAt: z.string().datetime(), timezone: z.string().trim().max(80).optional() })
  .strict();
const discoverySchema = z
  .object({
    accounts: z
      .array(
        z.object({
          externalAccountId: z.string().min(1).max(200),
          platform: z.enum(["instagram_business", "facebook_page"]),
          socialClientId: idSchema,
        }),
      )
      .min(1)
      .max(100),
    discoveryId: idSchema,
  })
  .strict();
const engagementUpdateSchema = z
  .object({
    assignedToMembershipId: z.string().uuid().nullable().optional(),
    status: z.enum(["unread", "read", "resolved", "ignored", "replied"]).optional(),
  })
  .strict();
const replySchema = z.object({ body: z.string().trim().min(1).max(2_200) }).strict();

function actor(context: Parameters<Parameters<Router["add"]>[2]>[0]) {
  return {
    membershipId: context.workspace!.membership.id,
    userId: context.auth!.user.id,
    workspaceId: context.workspace!.id,
  };
}

async function requireSocialPermission(
  context: Parameters<Parameters<Router["add"]>[2]>[0],
  permission: string,
) {
  requireSocialEnabled(context.env);
  await requirePermission(context, permission);
}

function redirectToCrm(
  context: Parameters<Parameters<Router["add"]>[2]>[0],
  params: Record<string, string>,
) {
  const base = (context.env.crmPublicUrl ?? context.env.publicAppUrl ?? "").replace(/\/$/, "");
  const url = new URL(base || "http://localhost:3001");
  const existing = url.searchParams.get("page");
  if (existing !== "social-accounts") url.searchParams.set("page", "social-accounts");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  context.response.writeHead(302, { location: url.toString() });
  context.response.end();
  return null;
}

export function registerSocialRoutes(router: Router): void {
  router.add("GET", "/social/config", async (context) => {
    requireSocialEnabled(context.env);
    await requireWorkspace(context);
    return {
      enabled: context.env.socialEnabled,
      maxMediaBytes: context.env.socialMediaMaxBytes,
      mediaStorage: context.env.socialMediaStorage,
      metaConfigured: context.env.socialMetaEnabled && metaSocialConfigured(context.env),
      webhookConfigured: Boolean(context.env.metaWebhookVerifyToken),
    };
  });

  router.add("GET", "/social/overview", async (context) => {
    await requireSocialPermission(context, "social.accounts.read.workspace");
    const [clients, accounts, counts] = await Promise.all([
      listSocialClients(context.db, context.workspace!.id),
      listSocialAccounts(context.db, context.workspace!.id),
      socialPostCounts(context.db, context.workspace!.id),
    ]);
    const now = new Date();
    const upcoming = await socialCalendar(context.db, context.workspace!.id, {
      from: now.toISOString(),
      to: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const engagement = await listSocialEngagement(context.db, context.workspace!.id, {
      limit: 5,
      status: "open",
    });
    return {
      accounts,
      clients,
      counts,
      engagement,
      upcoming,
      metaConfigured: context.env.socialMetaEnabled && metaSocialConfigured(context.env),
    };
  });

  router.add("GET", "/social/clients", async (context) => {
    await requireSocialPermission(context, "social.clients.read.workspace");
    return { clients: await listSocialClients(context.db, context.workspace!.id) };
  });

  router.add("POST", "/social/clients", async (context) => {
    await requireSocialPermission(context, "social.clients.manage.workspace");
    const input = clientSchema.parse(await readJson(context.request));
    return { client: await createSocialClient(context.db, input, actor(context)) };
  });

  router.add("PATCH", "/social/clients/:id", async (context) => {
    await requireSocialPermission(context, "social.clients.manage.workspace");
    const input = clientSchema
      .extend({ archived: z.boolean().optional() })
      .parse(await readJson(context.request));
    return {
      client: await updateSocialClient(
        context.db,
        idSchema.parse(context.params.id),
        input,
        actor(context),
      ),
    };
  });

  router.add("GET", "/social/accounts", async (context) => {
    await requireSocialPermission(context, "social.accounts.read.workspace");
    return { accounts: await listSocialAccounts(context.db, context.workspace!.id) };
  });

  router.add("POST", "/social/oauth/meta/start", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    return await startMetaSocialOAuth(context.db, context.env, {
      ...actor(context),
      sessionId: context.auth!.sessionId,
    });
  });

  router.add("GET", "/social/oauth/meta/callback", async (context) => {
    requireSocialEnabled(context.env);
    await requireAuth(context);
    const workspaceParam: Record<string, string> = context.auth?.currentWorkspaceId
      ? { workspaceId: context.auth.currentWorkspaceId }
      : {};
    if (context.url.searchParams.get("error"))
      return redirectToCrm(context, {
        ...workspaceParam,
        socialError: context.url.searchParams.get("error") ?? "oauth_denied",
      });
    const code = context.url.searchParams.get("code");
    const state = context.url.searchParams.get("state");
    if (!code || !state)
      return redirectToCrm(context, { ...workspaceParam, socialError: "oauth_missing_code" });
    try {
      const result = await handleMetaSocialCallback(
        context.db,
        context.env,
        { sessionId: context.auth!.sessionId, userId: context.auth!.user.id },
        code,
        state,
      );
      return redirectToCrm(context, {
        socialConnected: "meta",
        socialDiscovery: result.discoveryId,
        workspaceId: result.workspaceId,
      });
    } catch (error) {
      const message =
        error instanceof Error && "code" in error
          ? String((error as { code?: unknown }).code)
          : "oauth_failed";
      context.logger.error("Meta social OAuth callback failed", error);
      return redirectToCrm(context, { ...workspaceParam, socialError: message });
    }
  });

  router.add("GET", "/social/connections/discovery/:id", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    return await getSocialDiscovery(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });

  router.add("POST", "/social/connections", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    const input = discoverySchema.parse(await readJson(context.request));
    return await finalizeSocialDiscovery(
      context.db,
      { ...actor(context), sessionId: context.auth!.sessionId },
      input,
    );
  });

  router.add("PATCH", "/social/accounts/:id", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    return {
      account: await updateSocialAccount(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        accountUpdateSchema.parse(await readJson(context.request)),
        actor(context),
      ),
    };
  });

  router.add("DELETE", "/social/accounts/:id", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    return await disconnectSocialAccount(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      actor(context),
    );
  });

  router.add("POST", "/social/accounts/:id/test", async (context) => {
    await requireSocialPermission(context, "social.accounts.manage.workspace");
    return await testSocialAccount(
      context.db,
      context.env,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });

  router.add("POST", "/social/accounts/:id/sync", async (context) => {
    await requireSocialPermission(context, "social.engagement.read.workspace");
    const accountId = idSchema.parse(context.params.id);
    return await enqueueSocialEngagementSync(
      context.db,
      context.workspace!.id,
      accountId,
      "manual",
    );
  });

  router.add("GET", "/social/posts", async (context) => {
    await requireSocialPermission(context, "social.posts.read.workspace");
    const query = context.url.searchParams;
    return {
      posts: await listSocialPosts(context.db, context.workspace!.id, {
        accountId: query.get("accountId") ?? undefined,
        clientId: query.get("clientId") ?? undefined,
        from: query.get("from") ?? undefined,
        limit: Number(query.get("limit") ?? 100),
        search: query.get("search") ?? undefined,
        status: query.get("status") ?? undefined,
        to: query.get("to") ?? undefined,
      }),
    };
  });

  router.add("GET", "/social/calendar", async (context) => {
    await requireSocialPermission(context, "social.posts.read.workspace");
    return {
      posts: await socialCalendar(context.db, context.workspace!.id, {
        clientId: context.url.searchParams.get("clientId") ?? undefined,
        from: context.url.searchParams.get("from") ?? new Date().toISOString(),
        to:
          context.url.searchParams.get("to") ??
          new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    };
  });

  router.add("GET", "/social/posts/:id", async (context) => {
    await requireSocialPermission(context, "social.posts.read.workspace");
    return await getSocialPost(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });

  router.add("POST", "/social/posts", async (context) => {
    await requireSocialPermission(context, "social.posts.create.workspace");
    const input = postSchema.parse(await readJson(context.request));
    return {
      post: await createSocialPost(context.db, context.workspace!.id, input, actor(context)),
    };
  });

  router.add("PATCH", "/social/posts/:id", async (context) => {
    await requireSocialPermission(context, "social.posts.update.workspace");
    const input = postSchema.parse(await readJson(context.request));
    const expectedVersion = context.url.searchParams.get("expectedVersion");
    return {
      post: await updateSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        input,
        expectedVersion ? Number(expectedVersion) : undefined,
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/submit", async (context) => {
    await requireSocialPermission(context, "social.posts.update.workspace");
    return {
      post: await submitSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/approve", async (context) => {
    await requireSocialPermission(context, "social.posts.approve.workspace");
    return {
      post: await approveSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/reject", async (context) => {
    await requireSocialPermission(context, "social.posts.approve.workspace");
    const { reason } = z
      .object({ reason: z.string().trim().min(3).max(1_000) })
      .strict()
      .parse(await readJson(context.request));
    return {
      post: await rejectSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        reason,
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/schedule", async (context) => {
    await requireSocialPermission(context, "social.posts.schedule.workspace");
    return {
      post: await scheduleSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        scheduleSchema.parse(await readJson(context.request)),
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/publish", async (context) => {
    await requireSocialPermission(context, "social.posts.publish.workspace");
    return {
      post: await publishSocialPostNow(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/posts/:id/cancel", async (context) => {
    await requireSocialPermission(context, "social.posts.cancel.workspace");
    return {
      post: await cancelSocialPost(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        actor(context),
      ),
    };
  });

  router.add("DELETE", "/social/posts/:id", async (context) => {
    await requireSocialPermission(context, "social.posts.update.workspace");
    return await archiveSocialPost(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      actor(context),
    );
  });

  router.add("POST", "/social/posts/:id/targets/:targetId/retry", async (context) => {
    await requireSocialPermission(context, "social.posts.publish.workspace");
    return {
      post: await retrySocialPostTarget(
        context.db,
        context.workspace!.id,
        idSchema.parse(context.params.id),
        idSchema.parse(context.params.targetId),
        actor(context),
      ),
    };
  });

  router.add("POST", "/social/media", async (context) => {
    await requireSocialPermission(context, "social.posts.create.workspace");
    return { asset: await uploadSocialAsset(context, actor(context)) };
  });

  router.add("GET", "/social/media/:id/content", async (context) => {
    await requireSocialPermission(context, "social.posts.read.workspace");
    return await sendSocialAssetContent(
      context,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });

  router.add("GET", "/social/media/public", async (context) => {
    requireSocialEnabled(context.env);
    return await sendPublicSocialAsset(context);
  });

  router.add("GET", "/social/engagement", async (context) => {
    await requireSocialPermission(context, "social.engagement.read.workspace");
    const query = context.url.searchParams;
    return await listSocialEngagement(context.db, context.workspace!.id, {
      accountId: query.get("accountId") ?? undefined,
      assignedTo: query.get("assignedTo") ?? undefined,
      clientId: query.get("clientId") ?? undefined,
      cursor: query.get("cursor") ?? undefined,
      limit: Math.min(Math.max(Number(query.get("limit") ?? 50), 1), 100),
      platform: query.get("platform") ?? undefined,
      search: query.get("search") ?? undefined,
      status: query.get("status") ?? undefined,
      type: query.get("type") ?? undefined,
    });
  });

  router.add("GET", "/social/engagement/:id", async (context) => {
    await requireSocialPermission(context, "social.engagement.read.workspace");
    return await getSocialEngagement(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
    );
  });

  router.add("PATCH", "/social/engagement/:id", async (context) => {
    await requireSocialPermission(context, "social.engagement.read.workspace");
    const input = engagementUpdateSchema.parse(await readJson(context.request));
    if (input.assignedToMembershipId !== undefined)
      await requirePermission(context, "social.engagement.assign.workspace");
    if (input.status && !["read", "unread"].includes(input.status))
      await requirePermission(context, "social.engagement.reply.workspace");
    return await updateSocialEngagement(
      context.db,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      input,
      actor(context),
    );
  });

  router.add("POST", "/social/engagement/:id/replies", async (context) => {
    await requireSocialPermission(context, "social.engagement.reply.workspace");
    const input = replySchema.parse(await readJson(context.request));
    return await replyToSocialEngagement(
      context.db,
      context.env,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      input.body,
      actor(context),
    );
  });

  router.add("POST", "/social/engagement/:id/lead", async (context) => {
    await requireSocialPermission(context, "social.engagement.reply.workspace");
    await requirePermission(context, "leads.create.workspace");
    return await convertSocialEngagementToLead(
      context.db,
      context.env,
      context.workspace!.id,
      idSchema.parse(context.params.id),
      actor(context),
    );
  });

  router.add("GET", "/social/webhooks/meta", async (context) => {
    if (!context.env.socialEnabled) throw badRequest("social_disabled");
    const challenge = verifyMetaWebhookChallenge(context.env, context.url.searchParams);
    context.response.writeHead(200, { "cache-control": "no-store", "content-type": "text/plain" });
    context.response.end(challenge);
    return null;
  });

  router.add("POST", "/social/webhooks/meta", async (context) => {
    if (!context.env.socialEnabled) throw badRequest("social_disabled");
    const rawBody = await readRawBody(context.request, context.env.maxJsonBodyBytes);
    return await processMetaWebhook(
      context.db,
      context.env,
      rawBody,
      context.request.headers["x-hub-signature-256"]?.toString(),
    );
  });

  router.add("POST", "/social/webhooks/meta/deauthorize", async (context) => {
    if (!context.env.socialEnabled) throw badRequest("social_disabled");
    const rawBody = await readRawBody(context.request, context.env.maxJsonBodyBytes);
    let signedRequest: string | undefined;
    if ((context.request.headers["content-type"] ?? "").includes("application/json")) {
      try {
        signedRequest = (JSON.parse(rawBody) as { signed_request?: string }).signed_request;
      } catch {
        signedRequest = undefined;
      }
    } else {
      signedRequest = new URLSearchParams(rawBody).get("signed_request") ?? undefined;
    }
    return await processMetaDeauthorize(context.db, context.env, signedRequest);
  });

  router.add("POST", "/social/webhooks/meta/data-deletion", async (context) => {
    if (!context.env.socialEnabled) throw badRequest("social_disabled");
    const rawBody = await readRawBody(context.request, context.env.maxJsonBodyBytes);
    let signedRequest: string | undefined;
    if ((context.request.headers["content-type"] ?? "").includes("application/json")) {
      try {
        signedRequest = (JSON.parse(rawBody) as { signed_request?: string }).signed_request;
      } catch {
        signedRequest = undefined;
      }
    } else {
      signedRequest = new URLSearchParams(rawBody).get("signed_request") ?? undefined;
    }
    const result = await processMetaDataDeletion(context.db, context.env, signedRequest);
    const apiBase =
      context.env.nodeEnv === "production" && context.env.publicAppUrl
        ? `${context.env.publicAppUrl.replace(/\/$/, "")}/api`
        : `http://localhost:${context.env.port}`;
    return {
      confirmation_code: result.confirmationCode,
      url: `${apiBase}/social/webhooks/meta/data-deletion/${result.confirmationCode}`,
    };
  });

  router.add("GET", "/social/webhooks/meta/data-deletion/:code", async (context) => {
    if (!context.env.socialEnabled) throw badRequest("social_disabled");
    return { confirmation_code: context.params.code, status: "completed" };
  });
}
