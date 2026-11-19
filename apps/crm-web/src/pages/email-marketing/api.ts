import { apiBaseUrl, fetchJson, getCsrfToken } from "@scalyns/sdk";

import { getApiErrorMessage } from "./shared";
import type { CampaignAnalytics, CampaignDetail, CampaignEstimate, EmailAccount, EmailCampaign, EmailTemplate, MarketingOverview, MarketingSettings, SuppressionsResult } from "./types";

async function readPayload<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(getApiErrorMessage(payload));
  return payload as T;
}

export async function apiGet<T>(path: string, workspaceId: string): Promise<T> {
  return readPayload<T>(await fetchJson(path, { workspaceId }));
}

export async function apiWrite<T>(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown, workspaceId: string): Promise<T> {
  return readPayload<T>(await fetchJson(path, { body, csrf: true, method, workspaceId }));
}

export const emailApi = {
  accounts: (workspaceId: string) => apiGet<{ accounts: EmailAccount[] }>("/email/accounts", workspaceId),
  analytics: (workspaceId: string, campaignId: string) => apiGet<CampaignAnalytics>(`/email/campaigns/${campaignId}/analytics`, workspaceId),
  archiveTemplate: (workspaceId: string, templateId: string) => apiWrite<{ ok: boolean }>(`/email/templates/${templateId}`, "DELETE", {}, workspaceId),
  campaign: (workspaceId: string, campaignId: string) => apiGet<CampaignDetail>(`/email/campaigns/${campaignId}`, workspaceId),
  cancelCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ campaignId: string; cancelled: number }>(`/email/campaigns/${campaignId}/cancel`, "POST", {}, workspaceId),
  createCampaign: (workspaceId: string, body: Record<string, unknown>) => apiWrite<{ campaign: EmailCampaign }>("/email/campaigns", "POST", body, workspaceId),
  createTemplate: (workspaceId: string, body: Record<string, unknown>) => apiWrite<{ template: EmailTemplate }>("/email/templates", "POST", body, workspaceId),
  createPostalAccount: (workspaceId: string, body: Record<string, unknown>) => apiWrite<{ account: EmailAccount }>("/email/accounts/scalyns-postal", "POST", body, workspaceId),
  deleteCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ ok: boolean }>(`/email/campaigns/${campaignId}`, "DELETE", {}, workspaceId),
  estimate: (workspaceId: string, segmentConfig: Record<string, unknown>) => apiWrite<CampaignEstimate>("/email/campaigns/estimate", "POST", { segmentConfig }, workspaceId),
  listCampaigns: (workspaceId: string) => apiGet<{ campaigns: EmailCampaign[] }>("/email/campaigns", workspaceId),
  listTemplates: (workspaceId: string) => apiGet<{ templates: EmailTemplate[] }>("/email/templates", workspaceId),
  marketingSettings: (workspaceId: string) => apiGet<MarketingSettings>("/email/marketing/postal-config", workspaceId),
  overview: (workspaceId: string, from: Date, to: Date) => apiGet<MarketingOverview>(`/email/reports/overview?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`, workspaceId),
  preview: (workspaceId: string, campaignId: string, email?: string) => apiWrite<{ html: string; subject: string; text?: string }>(`/email/campaigns/${campaignId}/preview`, "POST", { email }, workspaceId),
  resendUnopened: (workspaceId: string, campaignId: string) => apiWrite<{ queued: number }>(`/email/campaigns/${campaignId}/resend-unopened`, "POST", {}, workspaceId),
  runJobs: (workspaceId: string, limit = 50) => apiWrite<{ completed: number; failed: number; picked: number }>("/email/jobs/run", "POST", { limit }, workspaceId),
  sendCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ campaignId: string; processed: number; queued: number }>(`/email/campaigns/${campaignId}/send`, "POST", {}, workspaceId),
  sendTest: (workspaceId: string, campaignId: string, email: string) => apiWrite<{ ok: boolean }>(`/email/campaigns/${campaignId}/test`, "POST", { email }, workspaceId),
  suppressions: (workspaceId: string, search: string) => apiGet<SuppressionsResult>(`/email/marketing/suppressions?limit=50${search ? `&search=${encodeURIComponent(search)}` : ""}`, workspaceId),
  updateCampaign: (workspaceId: string, campaignId: string, body: Record<string, unknown>) => apiWrite<{ campaign: EmailCampaign }>(`/email/campaigns/${campaignId}`, "PATCH", body, workspaceId),
  updateTemplate: (workspaceId: string, templateId: string, body: Record<string, unknown>) => apiWrite<{ template: EmailTemplate }>(`/email/templates/${templateId}`, "PATCH", body, workspaceId),
};

export async function uploadEmailAsset(file: File, workspaceId: string): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  const headers: Record<string, string> = {};
  const csrfToken = await getCsrfToken();
  if (csrfToken) headers["x-csrf-token"] = csrfToken;
  if (workspaceId) headers["x-workspace-id"] = workspaceId;
  const response = await fetch(`${apiBaseUrl}/email/assets`, { body, credentials: "include", headers, method: "POST" });
  return String(await readPayload<{ url: string }>(response).then((payload) => payload.url));
}
