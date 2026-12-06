import { apiBaseUrl, fetchJson, getCsrfToken } from "@scalyns/sdk";

import { socialApiErrorMessage } from "./shared";
import type {
  SocialAccount,
  SocialClient,
  SocialConfig,
  SocialDiscovery,
  SocialEngagementDetail,
  SocialEngagementItem,
  SocialOverview,
  SocialPost,
} from "./types";

async function readPayload<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(socialApiErrorMessage(payload));
  return payload as T;
}

async function apiGet<T>(path: string, workspaceId: string): Promise<T> {
  return readPayload<T>(await fetchJson(path, { workspaceId }));
}

async function apiWrite<T>(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
  workspaceId: string,
): Promise<T> {
  return readPayload<T>(await fetchJson(path, { body, csrf: true, method, workspaceId }));
}

export const socialApi = {
  config: (workspaceId: string) => apiGet<SocialConfig>("/social/config", workspaceId),
  overview: (workspaceId: string) => apiGet<SocialOverview>("/social/overview", workspaceId),
  clients: (workspaceId: string) =>
    apiGet<{ clients: SocialClient[] }>("/social/clients", workspaceId),
  createClient: (workspaceId: string, body: Record<string, unknown>) =>
    apiWrite<{ client: SocialClient }>("/social/clients", "POST", body, workspaceId),
  updateClient: (workspaceId: string, id: string, body: Record<string, unknown>) =>
    apiWrite<{ client: SocialClient }>(`/social/clients/${id}`, "PATCH", body, workspaceId),
  accounts: (workspaceId: string) =>
    apiGet<{ accounts: SocialAccount[] }>("/social/accounts", workspaceId),
  updateAccount: (workspaceId: string, id: string, body: Record<string, unknown>) =>
    apiWrite<{ account: SocialAccount }>(`/social/accounts/${id}`, "PATCH", body, workspaceId),
  disconnectAccount: (workspaceId: string, id: string) =>
    apiWrite<{ ok: boolean }>(`/social/accounts/${id}`, "DELETE", {}, workspaceId),
  testAccount: (workspaceId: string, id: string) =>
    apiWrite<{ account: { id: string; name?: string; status: string } }>(
      `/social/accounts/${id}/test`,
      "POST",
      {},
      workspaceId,
    ),
  syncAccount: (workspaceId: string, id: string) =>
    apiWrite<{ queued?: boolean; duplicate?: boolean }>(
      `/social/accounts/${id}/sync`,
      "POST",
      {},
      workspaceId,
    ),
  startMetaOauth: (workspaceId: string) =>
    apiWrite<{ authorizationUrl: string }>("/social/oauth/meta/start", "POST", {}, workspaceId),
  discovery: (workspaceId: string, id: string) =>
    apiGet<SocialDiscovery>(`/social/connections/discovery/${id}`, workspaceId),
  finalizeDiscovery: (workspaceId: string, body: Record<string, unknown>) =>
    apiWrite<{ accounts: SocialAccount[]; connectionId: string }>(
      "/social/connections",
      "POST",
      body,
      workspaceId,
    ),
  posts: (workspaceId: string, params: Record<string, string>) =>
    apiGet<{ posts: SocialPost[] }>(`/social/posts?${new URLSearchParams(params)}`, workspaceId),
  calendar: (workspaceId: string, from: Date, to: Date, clientId?: string) => {
    const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    if (clientId) params.set("clientId", clientId);
    return apiGet<{ posts: SocialPost[] }>(`/social/calendar?${params}`, workspaceId);
  },
  post: (workspaceId: string, id: string) =>
    apiGet<{ client: SocialPost["client"]; post: SocialPost }>(`/social/posts/${id}`, workspaceId),
  createPost: (workspaceId: string, body: Record<string, unknown>) =>
    apiWrite<{ post: SocialPost }>("/social/posts", "POST", body, workspaceId),
  updatePost: (
    workspaceId: string,
    id: string,
    body: Record<string, unknown>,
    expectedVersion?: number,
  ) =>
    apiWrite<{ post: SocialPost }>(
      `/social/posts/${id}${expectedVersion ? `?expectedVersion=${expectedVersion}` : ""}`,
      "PATCH",
      body,
      workspaceId,
    ),
  submitPost: (workspaceId: string, id: string) =>
    apiWrite<{ post: SocialPost }>(`/social/posts/${id}/submit`, "POST", {}, workspaceId),
  approvePost: (workspaceId: string, id: string) =>
    apiWrite<{ post: SocialPost }>(`/social/posts/${id}/approve`, "POST", {}, workspaceId),
  rejectPost: (workspaceId: string, id: string, reason: string) =>
    apiWrite<{ post: SocialPost }>(`/social/posts/${id}/reject`, "POST", { reason }, workspaceId),
  schedulePost: (workspaceId: string, id: string, scheduledAt: string, timezone?: string) =>
    apiWrite<{ post: SocialPost }>(
      `/social/posts/${id}/schedule`,
      "POST",
      { scheduledAt, timezone },
      workspaceId,
    ),
  publishPostNow: (workspaceId: string, id: string) =>
    apiWrite<{ post: SocialPost }>(`/social/posts/${id}/publish`, "POST", {}, workspaceId),
  cancelPost: (workspaceId: string, id: string) =>
    apiWrite<{ post: SocialPost }>(`/social/posts/${id}/cancel`, "POST", {}, workspaceId),
  archivePost: (workspaceId: string, id: string) =>
    apiWrite<{ ok: boolean }>(`/social/posts/${id}`, "DELETE", {}, workspaceId),
  retryTarget: (workspaceId: string, postId: string, targetId: string) =>
    apiWrite<{ post: SocialPost }>(
      `/social/posts/${postId}/targets/${targetId}/retry`,
      "POST",
      {},
      workspaceId,
    ),
  engagement: (workspaceId: string, params: Record<string, string>) =>
    apiGet<{
      counts: { open: number; reviews: number; total: number; unread: number };
      items: SocialEngagementItem[];
      pagination: { nextCursor: string | null; total: number };
    }>(`/social/engagement?${new URLSearchParams(params)}`, workspaceId),
  engagementDetail: (workspaceId: string, id: string) =>
    apiGet<SocialEngagementDetail>(`/social/engagement/${id}`, workspaceId),
  updateEngagement: (workspaceId: string, id: string, body: Record<string, unknown>) =>
    apiWrite<SocialEngagementDetail["item"]>(
      `/social/engagement/${id}`,
      "PATCH",
      body,
      workspaceId,
    ),
  replyEngagement: (workspaceId: string, id: string, body: string) =>
    apiWrite<{ reply: SocialEngagementDetail["replies"][number] }>(
      `/social/engagement/${id}/replies`,
      "POST",
      { body },
      workspaceId,
    ),
  convertEngagement: (workspaceId: string, id: string) =>
    apiWrite<{ contactId?: string; leadId: string }>(
      `/social/engagement/${id}/lead`,
      "POST",
      {},
      workspaceId,
    ),
};

export async function uploadSocialMedia(
  file: File,
  workspaceId: string,
): Promise<{
  contentType: string;
  durationSeconds: number | null;
  fileName: string;
  height: number | null;
  id: string;
  previewUrl: string;
  sizeBytes: number;
  status: string;
  width: number | null;
}> {
  const body = new FormData();
  body.append("file", file);
  const headers: Record<string, string> = {};
  const csrfToken = await getCsrfToken();
  if (csrfToken) headers["x-csrf-token"] = csrfToken;
  if (workspaceId) headers["x-workspace-id"] = workspaceId;
  const response = await fetch(`${apiBaseUrl}/social/media`, {
    body,
    credentials: "include",
    headers,
    method: "POST",
  });
  const payload = await readPayload<{
    asset: {
      contentType: string;
      durationSeconds: number | null;
      fileName: string;
      height: number | null;
      id: string;
      previewUrl: string;
      sizeBytes: number;
      status: string;
      width: number | null;
    };
  }>(response);
  return payload.asset;
}
