import { apiGet, apiWrite } from "../email-marketing/api";
import type { SmsAnalytics, SmsCampaign, SmsChannel, SmsEstimate, SmsOverview, SmsSuppressionsResult, SmsTemplate } from "./types";

export const smsApi = {
  analytics: (workspaceId: string, campaignId: string) => apiGet<SmsAnalytics>(`/sms/campaigns/${campaignId}/analytics`, workspaceId),
  archiveCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ ok: boolean }>(`/sms/campaigns/${campaignId}`, "DELETE", {}, workspaceId),
  cancelCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ campaignId: string; cancelled: number }>(`/sms/campaigns/${campaignId}/cancel`, "POST", {}, workspaceId),
  campaign: (workspaceId: string, campaignId: string) => apiGet<{ campaign: SmsCampaign; recipients: import("./types").SmsRecipient[] }>(`/sms/campaigns/${campaignId}`, workspaceId),
  channels: (workspaceId: string) => apiGet<{ channels: SmsChannel[] }>("/communications/channels", workspaceId),
  createCampaign: (workspaceId: string, body: Record<string, unknown>) => apiWrite<{ campaign: SmsCampaign }>("/sms/campaigns", "POST", body, workspaceId),
  createTemplate: (workspaceId: string, body: Record<string, unknown>) => apiWrite<{ template: SmsTemplate }>("/sms/templates", "POST", body, workspaceId),
  deleteTemplate: (workspaceId: string, templateId: string) => apiWrite<{ ok: boolean }>(`/sms/templates/${templateId}`, "DELETE", {}, workspaceId),
  estimate: (workspaceId: string, segmentConfig: Record<string, unknown>) => apiWrite<SmsEstimate>("/sms/campaigns/estimate", "POST", { segmentConfig }, workspaceId),
  listCampaigns: (workspaceId: string) => apiGet<{ campaigns: SmsCampaign[] }>("/sms/campaigns", workspaceId),
  listTemplates: (workspaceId: string) => apiGet<{ templates: SmsTemplate[] }>("/sms/templates", workspaceId),
  overview: (workspaceId: string, from: Date, to: Date) => apiGet<SmsOverview>(`/sms/reports/overview?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`, workspaceId),
  retryFailed: (workspaceId: string, campaignId: string, recipientIds?: string[]) => apiWrite<{ queued: number; processed: { completed: number; deferred: number; failed: number; finalized: number; picked: number } }>(`/sms/campaigns/${campaignId}/retry-failed`, "POST", recipientIds?.length ? { recipientIds } : {}, workspaceId),
  runJobs: (workspaceId: string, limit = 50) => apiWrite<{ completed: number; failed: number; picked: number }>("/sms/jobs/run", "POST", { limit }, workspaceId),
  sendCampaign: (workspaceId: string, campaignId: string) => apiWrite<{ campaignId: string; processed: unknown; queued: number }>(`/sms/campaigns/${campaignId}/send`, "POST", {}, workspaceId),
  sendTest: (workspaceId: string, campaignId: string, phone: string, name?: string) => apiWrite<{ ok: boolean }>(`/sms/campaigns/${campaignId}/test`, "POST", { phone, name }, workspaceId),
  suppressions: (workspaceId: string, search: string) => apiGet<SmsSuppressionsResult>(`/sms/marketing/suppressions?limit=50${search ? `&search=${encodeURIComponent(search)}` : ""}`, workspaceId),
  updateCampaign: (workspaceId: string, campaignId: string, body: Record<string, unknown>) => apiWrite<{ campaign: SmsCampaign }>(`/sms/campaigns/${campaignId}`, "PATCH", body, workspaceId),
  updateTemplate: (workspaceId: string, templateId: string, body: Record<string, unknown>) => apiWrite<{ template: SmsTemplate }>(`/sms/templates/${templateId}`, "PATCH", body, workspaceId),
};
