import { createHmac, timingSafeEqual } from "node:crypto";

import type { ApiEnv } from "../../../shared/env.js";
import { badRequest } from "../../../shared/http/errors.js";
import {
  SocialProviderError,
  type DiscoveredSocialAccount,
  type EngagementPage,
  type PublishInput,
  type PublishResult,
  type SocialAccountRecord,
  type SocialProviderAdapter,
} from "../social.types.js";

const graphVersion = "v22.0";
const graphBase = `https://graph.facebook.com/${graphVersion}`;
const instagramScopes = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_manage_posts",
  "pages_manage_engagement",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_comments",
];

interface MetaCredentials {
  appId: string;
  appSecret: string;
  redirectUri: string;
}

export function metaCredentials(env: ApiEnv): MetaCredentials {
  if (!env.metaSocialAppId || !env.metaSocialAppSecret || !env.metaSocialRedirectUri) {
    throw badRequest("social_meta_not_configured");
  }
  return {
    appId: env.metaSocialAppId,
    appSecret: env.metaSocialAppSecret,
    redirectUri: env.metaSocialRedirectUri,
  };
}

export function metaAuthorizationUrl(env: ApiEnv, state: string): string {
  const credentials = metaCredentials(env);
  const url = new URL(`https://www.facebook.com/${graphVersion}/dialog/oauth`);
  url.searchParams.set("client_id", credentials.appId);
  url.searchParams.set("redirect_uri", credentials.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", instagramScopes.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

export function metaConfigured(env: ApiEnv): boolean {
  return Boolean(env.metaSocialAppId && env.metaSocialAppSecret && env.metaSocialRedirectUri);
}

export function verifyMetaSignature(
  rawBody: string,
  header: string | undefined,
  appSecret: string,
): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const supplied = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = Buffer.from(
    createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex"),
    "hex",
  );
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function createMetaProvider(env: ApiEnv): SocialProviderAdapter {
  const credentials = metaCredentials(env);

  async function graph<T>(
    path: string,
    options: {
      method?: "GET" | "POST" | "DELETE";
      token: string;
      query?: Record<string, string | undefined>;
      body?: Record<string, string | undefined>;
    },
  ): Promise<T> {
    const url = new URL(`${graphBase}/${path.replace(/^\//, "")}`);
    for (const [key, value] of Object.entries(options.query ?? {}))
      if (value !== undefined) url.searchParams.set(key, value);
    url.searchParams.set(
      "appsecret_proof",
      createHmac("sha256", credentials.appSecret).update(options.token).digest("hex"),
    );
    const method = options.method ?? "GET";
    let body: URLSearchParams | undefined;
    if (method === "POST") {
      body = new URLSearchParams();
      for (const [key, value] of Object.entries(options.body ?? {}))
        if (value !== undefined) body.set(key, value);
    }
    let response: Response;
    try {
      response = await fetch(url, {
        body,
        headers: body ? { "content-type": "application/x-www-form-urlencoded" } : undefined,
        method,
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      throw new SocialProviderError(
        "meta_network_error",
        "Meta Graph API is temporarily unavailable.",
        true,
      );
    }
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
      error?: { code?: number; message?: string; type?: string; error_subcode?: number };
    };
    if (!response.ok || payload.error) {
      const apiError = payload.error;
      const retryAfter = Number(response.headers.get("retry-after") ?? 0) || undefined;
      throw new SocialProviderError(
        apiError?.error_subcode
          ? `meta_${apiError.code ?? response.status}_${apiError.error_subcode}`
          : `meta_${apiError?.code ?? response.status}`,
        apiError?.message ?? `Meta Graph API returned HTTP ${response.status}.`,
        response.status === 429 || response.status >= 500,
        retryAfter,
      );
    }
    return payload as T;
  }

  async function accountIdentity(token: string): Promise<{ id: string; name: string }> {
    const me = await graph<{ id: string; name?: string }>("me", {
      token,
      query: { fields: "id,name" },
    });
    return { id: me.id, name: me.name ?? me.id };
  }

  async function exchangeCode(code: string) {
    const shortLived = await fetch(
      `${graphBase}/oauth/access_token?${new URLSearchParams({
        client_id: credentials.appId,
        client_secret: credentials.appSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: credentials.redirectUri,
      })}`,
      { signal: AbortSignal.timeout(30_000) },
    ).then(async (response) => {
      const payload = (await response.json().catch(() => ({}))) as {
        access_token?: string;
        error?: { message?: string };
      };
      if (!response.ok || !payload.access_token)
        throw new SocialProviderError(
          "meta_code_exchange_failed",
          payload.error?.message ?? "Meta token exchange failed.",
        );
      return payload.access_token;
    });
    const longLived = await graph<{
      access_token: string;
      expires_in?: number;
      token_type?: string;
    }>("oauth/access_token", {
      token: shortLived,
      query: {
        client_id: credentials.appId,
        client_secret: credentials.appSecret,
        fb_exchange_token: shortLived,
        grant_type: "fb_exchange_token",
      },
    });
    const identity = await accountIdentity(longLived.access_token);
    return {
      accessToken: longLived.access_token,
      expiresAt: longLived.expires_in ? new Date(Date.now() + longLived.expires_in * 1000) : null,
      externalUserId: identity.id,
      label: identity.name,
      refreshToken: null,
      scopes: instagramScopes.join(","),
    };
  }

  async function discoverAccounts(accessToken: string): Promise<DiscoveredSocialAccount[]> {
    const pages = await graph<{
      data?: Array<{
        id: string;
        name: string;
        access_token: string;
        tasks?: string[];
        instagram_business_account?: {
          id: string;
          username?: string;
          name?: string;
          profile_picture_url?: string;
        };
      }>;
    }>("me/accounts", {
      token: accessToken,
      query: {
        fields:
          "id,name,access_token,tasks,instagram_business_account{id,username,name,profile_picture_url}",
        limit: "200",
      },
    });
    const accounts: DiscoveredSocialAccount[] = [];
    for (const page of pages.data ?? []) {
      const canPublish =
        !page.tasks || page.tasks.includes("CREATE_CONTENT") || page.tasks.includes("MANAGE");
      accounts.push({
        accessToken: page.access_token,
        accountType: "page",
        avatarUrl: null,
        capabilities: [
          ...(canPublish ? ["publish_text", "publish_photo", "publish_video"] : []),
          "comments_read",
          "comments_reply",
          "reviews_read",
          "reviews_reply",
        ],
        displayName: page.name,
        externalAccountId: page.id,
        metadata: { tasks: page.tasks ?? [] },
        platform: "facebook_page",
        username: page.name,
      });
      const instagram = page.instagram_business_account;
      if (instagram?.id) {
        accounts.push({
          accessToken: page.access_token,
          accountType: "business",
          avatarUrl: instagram.profile_picture_url ?? null,
          capabilities: [
            "publish_image",
            "publish_video",
            "publish_carousel",
            "publish_reel",
            "publish_story",
            "comments_read",
            "comments_reply",
          ],
          displayName: instagram.name ?? instagram.username ?? instagram.id,
          externalAccountId: instagram.id,
          metadata: { pageId: page.id },
          platform: "instagram_business",
          username: instagram.username ?? instagram.name ?? null,
        });
      }
    }
    return accounts;
  }

  async function waitForContainer(token: string, containerId: string): Promise<void> {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const container = await graph<{ status_code?: string; status?: string }>(containerId, {
        token,
        query: { fields: "status_code,status" },
      });
      if (container.status_code === "FINISHED") return;
      if (container.status_code === "ERROR" || container.status_code === "EXPIRED") {
        throw new SocialProviderError(
          "meta_instagram_container_failed",
          container.status ?? "Instagram media container failed.",
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    throw new SocialProviderError(
      "meta_instagram_container_timeout",
      "Instagram media processing timed out.",
      true,
    );
  }

  async function publishInstagram(input: PublishInput, token: string): Promise<PublishResult> {
    const igId = input.account.externalAccountId;
    const caption = input.post.body ?? "";
    const format = input.target.format;
    const media = input.media;
    if (format === "carousel") {
      if (media.length < 2 || media.length > 10)
        throw new SocialProviderError(
          "social_media_count_invalid",
          "Instagram carousels require between 2 and 10 items.",
        );
      const children: string[] = [];
      for (const item of media) {
        const isVideo = item.asset.contentType.startsWith("video/");
        const container = await graph<{ id: string }>(`${igId}/media`, {
          body: {
            ...(isVideo
              ? { media_type: "VIDEO", video_url: item.publicUrl }
              : { image_url: item.publicUrl }),
            is_carousel_item: "true",
          },
          method: "POST",
          token,
        });
        if (isVideo) await waitForContainer(token, container.id);
        children.push(container.id);
      }
      const parent = await graph<{ id: string }>(`${igId}/media`, {
        body: { caption, children: children.join(","), media_type: "CAROUSEL" },
        method: "POST",
        token,
      });
      await waitForContainer(token, parent.id);
      const published = await graph<{ id: string }>(`${igId}/media_publish`, {
        body: { creation_id: parent.id },
        method: "POST",
        token,
      });
      const permalink = await graph<{ permalink?: string }>(published.id, {
        token,
        query: { fields: "permalink" },
      })
        .then((result) => result.permalink ?? null)
        .catch(() => null);
      return { externalPostId: published.id, permalink, metadata: { containerId: parent.id } };
    }
    const item = media[0];
    if (!item)
      throw new SocialProviderError(
        "social_media_required",
        "Instagram posts require at least one media item.",
      );
    let body: Record<string, string | undefined>;
    if (format === "reel" || format === "feed_video") {
      body = { caption, media_type: "REELS", share_to_feed: "true", video_url: item.publicUrl };
    } else if (format === "story") {
      body = item.asset.contentType.startsWith("video/")
        ? { media_type: "STORIES", video_url: item.publicUrl }
        : { media_type: "STORIES", image_url: item.publicUrl };
    } else {
      body = { caption, image_url: item.publicUrl };
    }
    const container = await graph<{ id: string }>(`${igId}/media`, { body, method: "POST", token });
    await waitForContainer(token, container.id);
    const published = await graph<{ id: string }>(`${igId}/media_publish`, {
      body: { creation_id: container.id },
      method: "POST",
      token,
    });
    const permalink = await graph<{ permalink?: string }>(published.id, {
      token,
      query: { fields: "permalink" },
    })
      .then((result) => result.permalink ?? null)
      .catch(() => null);
    return { externalPostId: published.id, permalink, metadata: { containerId: container.id } };
  }

  async function publishFacebook(input: PublishInput, token: string): Promise<PublishResult> {
    const pageId = input.account.externalAccountId;
    const message = input.post.body ?? undefined;
    const media = input.media;
    if (media.length > 1)
      throw new SocialProviderError(
        "social_media_count_invalid",
        "Facebook page posts support a single image or video in this release.",
      );
    const item = media[0];
    let postId: string;
    if (item?.asset.contentType.startsWith("video/")) {
      const result = await graph<{ id: string }>(`${pageId}/videos`, {
        body: {
          description: message,
          file_url: item.publicUrl,
          title: input.post.title ?? undefined,
        },
        method: "POST",
        token,
      });
      postId = result.id;
    } else if (item) {
      const result = await graph<{ id: string; post_id?: string }>(`${pageId}/photos`, {
        body: { caption: message, published: "true", url: item.publicUrl },
        method: "POST",
        token,
      });
      postId = result.post_id ?? result.id;
    } else {
      const result = await graph<{ id: string }>(`${pageId}/feed`, {
        body: { link: input.post.linkUrl ?? undefined, message: message ?? "" },
        method: "POST",
        token,
      });
      postId = result.id;
    }
    const permalink = await graph<{ permalink_url?: string }>(postId, {
      token,
      query: { fields: "permalink_url" },
    })
      .then((result) => result.permalink_url ?? null)
      .catch(() => null);
    return { externalPostId: postId, permalink };
  }

  return {
    key: "meta",
    supports(platform, capability) {
      if (platform === "instagram_business")
        return [
          "publish_image",
          "publish_video",
          "publish_carousel",
          "publish_reel",
          "publish_story",
          "comments_read",
          "comments_reply",
        ].includes(capability);
      if (platform === "facebook_page")
        return [
          "publish_text",
          "publish_photo",
          "publish_video",
          "comments_read",
          "comments_reply",
          "reviews_read",
          "reviews_reply",
        ].includes(capability);
      return false;
    },
    exchangeCode,
    async discoverAccounts(accessToken) {
      return await discoverAccounts(accessToken);
    },
    async publish(input) {
      return input.account.platform === "instagram_business"
        ? await publishInstagram(input, input.accessToken)
        : await publishFacebook(input, input.accessToken);
    },
    async reply(account, accessToken, engagementType, externalId, message) {
      const path =
        account.platform === "instagram_business"
          ? engagementType === "review"
            ? `${externalId}/comments`
            : `${externalId}/replies`
          : `${externalId}/comments`;
      const result = await graph<{ id: string }>(path, {
        body: { message },
        method: "POST",
        token: accessToken,
      });
      return { externalId: result.id ?? null };
    },
    async fetchEngagement(account, accessToken, input): Promise<EngagementPage> {
      const items: EngagementPage["items"] = [];
      if (account.platform === "instagram_business") {
        for (const postId of input.postExternalIds.slice(0, 30)) {
          const comments = await graph<{
            data?: Array<{ id: string; text?: string; username?: string; timestamp?: string }>;
          }>(`${postId}/comments`, {
            token: accessToken,
            query: { fields: "id,text,username,timestamp,like_count", limit: "100" },
          }).catch(() => ({ data: [] }));
          for (const comment of comments.data ?? []) {
            items.push({
              authorExternalId: null,
              authorName: comment.username ?? null,
              authorAvatarUrl: null,
              body: comment.text ?? null,
              externalId: comment.id,
              externalParentId: null,
              externalPostId: postId,
              permalink: null,
              rating: null,
              raw: comment as unknown as Record<string, unknown>,
              receivedAt: comment.timestamp ? new Date(comment.timestamp) : new Date(),
              type: "comment",
            });
          }
        }
        return { items, nextCursor: null };
      }
      for (const postId of input.postExternalIds.slice(0, 30)) {
        const comments = await graph<{
          data?: Array<{
            id: string;
            message?: string;
            created_time?: string;
            permalink_url?: string;
            from?: { id?: string; name?: string };
            parent?: { id?: string };
          }>;
        }>(`${postId}/comments`, {
          token: accessToken,
          query: {
            fields: "id,message,created_time,permalink_url,from{id,name},parent{id}",
            limit: "100",
          },
        }).catch(() => ({ data: [] }));
        for (const comment of comments.data ?? []) {
          items.push({
            authorExternalId: comment.from?.id ?? null,
            authorName: comment.from?.name ?? null,
            authorAvatarUrl: null,
            body: comment.message ?? null,
            externalId: comment.id,
            externalParentId: comment.parent?.id ?? null,
            externalPostId: postId,
            permalink: comment.permalink_url ?? null,
            rating: null,
            raw: comment as unknown as Record<string, unknown>,
            receivedAt: comment.created_time ? new Date(comment.created_time) : new Date(),
            type: "comment",
          });
        }
      }
      const ratings = await graph<{
        data?: Array<{
          review_text?: string;
          created_time?: string;
          rating?: number;
          recommendation_type?: string;
          reviewer?: { id?: string; name?: string };
        }>;
      }>(`${account.externalAccountId}/ratings`, {
        token: accessToken,
        query: {
          fields: "review_text,created_time,rating,recommendation_type,reviewer{id,name}",
          limit: "100",
        },
      }).catch(() => ({ data: [] }));
      for (const review of ratings.data ?? []) {
        const externalId = `rating:${account.externalAccountId}:${review.reviewer?.id ?? "anon"}:${review.created_time ?? ""}`;
        items.push({
          authorExternalId: review.reviewer?.id ?? null,
          authorName: review.reviewer?.name ?? null,
          authorAvatarUrl: null,
          body: review.review_text ?? null,
          externalId,
          externalParentId: null,
          externalPostId: null,
          permalink: null,
          rating: review.rating ?? null,
          raw: review as unknown as Record<string, unknown>,
          receivedAt: review.created_time ? new Date(review.created_time) : new Date(),
          type: "review",
        });
      }
      return { items, nextCursor: null };
    },
  };
}

export async function debugMetaAccount(
  account: SocialAccountRecord,
  accessToken: string,
  env: ApiEnv,
): Promise<{ id: string; name?: string }> {
  const credentials = metaCredentials(env);
  const url = new URL(`${graphBase}/${account.externalAccountId}`);
  url.searchParams.set("fields", "id,name,username");
  url.searchParams.set(
    "appsecret_proof",
    createHmac("sha256", credentials.appSecret).update(accessToken).digest("hex"),
  );
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    error?: { message?: string };
  };
  if (!response.ok || !payload.id)
    throw new SocialProviderError(
      "meta_account_unavailable",
      payload.error?.message ?? "Social account is unavailable.",
    );
  return { id: payload.id, name: payload.name };
}
