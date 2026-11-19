import type { EmailAccount } from "../email-account-model";

export type { EmailAccount };

export interface CampaignStats {
  bounced: number;
  clicked: number;
  delivered: number;
  failed: number;
  opened: number;
  sent: number;
  total: number;
  unsubscribed: number;
}

export interface EmailCampaign {
  completedAt?: string | null;
  createdAt?: string;
  emailAccountId?: string | null;
  id: string;
  name: string;
  resendUnopenedAfterHours?: number | null;
  scheduledAt?: string | null;
  segmentConfig?: Record<string, unknown> | null;
  startedAt?: string | null;
  stats?: CampaignStats;
  status: string;
  subject: string;
  templateId?: string | null;
}

export interface CampaignRecipient {
  bouncedAt?: string | null;
  clickedAt?: string | null;
  complainedAt?: string | null;
  contactId?: string | null;
  deliveredAt?: string | null;
  email: string;
  error?: string | null;
  failedAt?: string | null;
  heldAt?: string | null;
  id: string;
  name?: string | null;
  openedAt?: string | null;
  resendOfRecipientId?: string | null;
  sentAt?: string | null;
  status: string;
}

export interface CampaignKpis {
  bounced: number;
  bounceRate: number;
  clicked: number;
  clickRate: number;
  complained: number;
  complaintRate: number;
  delayed: number;
  delivered: number;
  deliveryRate: number;
  failed: number;
  failureRate: number;
  held: number;
  openRate: number;
  opened: number;
  pending: number;
  sent: number;
  total: number;
  unsubscribed: number;
  unsubscribeRate: number;
}

export interface CampaignSeriesPoint {
  bounced: number;
  clicked: number;
  date: string;
  delivered: number;
  failed: number;
  opened: number;
  sent: number;
}

export interface CampaignAnalytics {
  events?: Array<{ createdAt?: string; eventType: string; payload?: Record<string, unknown> }>;
  kpis: CampaignKpis;
  links: Array<{ clicks: number; uniqueClicks: number; url: string }>;
  series: CampaignSeriesPoint[];
}

export interface CampaignDetail {
  campaign: EmailCampaign;
  recipients: CampaignRecipient[];
}

export interface OverviewKpis {
  bounced: number;
  clicked: number;
  clickRate: number;
  complained: number;
  delivered: number;
  deliveredRate: number;
  failed: number;
  opened: number;
  openRate: number;
  pending: number;
  sent: number;
  total: number;
  unsubscribed: number;
}

export interface MarketingOverview {
  kpis: OverviewKpis;
  links: Array<{ clicks: number; uniqueClicks: number; url: string }>;
  previous: OverviewKpis;
  range: { from: string; to: string };
  recentCampaigns: EmailCampaign[];
  series: CampaignSeriesPoint[];
  statusCounts: Record<string, number>;
  totals: { campaigns: number };
}

export interface CampaignEstimate {
  deliverable: number;
  optedOut: number;
  preview: Array<{ email: string; name?: string }>;
  total: number;
}

export interface EmailTemplate {
  designJson?: Record<string, unknown> | null;
  editorType?: "visual" | "code" | "text" | string;
  folderName?: string | null;
  htmlBody?: string | null;
  id: string;
  name: string;
  previewText?: string | null;
  status: string;
  subject: string;
  textBody?: string | null;
  variables?: string[];
}

export interface MarketingSettings {
  limits: { maxRecipientsPerCampaign: number };
  postal: { defaultDomain?: string; enabled: boolean; smtpHost?: string; smtpPort?: number; smtpSecure?: boolean; smtpUsername?: string };
}

export interface SuppressionRow {
  contactId?: string | null;
  email: string;
  optedOutAt?: string | null;
  source?: string | null;
}

export interface SuppressionsResult {
  rows: SuppressionRow[];
  total: number;
}

export interface PipelineOption { id: string; name: string }
export interface StageOption { id: string; name: string; pipelineId: string; type?: string }
export interface MembershipOption { id: string; membership?: { id: string }; user?: { email?: string; name?: string | null } | null }

export interface AudienceState {
  allContacts: boolean;
  allLeads: boolean;
  contactIds: string[];
  contactTags: string[];
  leadIds: string[];
  leadTags: string[];
  pipelineId: string;
  stageId: string;
  ownerMembershipId: string;
  manualRecipients: string;
}

export const emptyAudience: AudienceState = {
  allContacts: false,
  allLeads: false,
  contactIds: [],
  contactTags: [],
  leadIds: [],
  leadTags: [],
  pipelineId: "",
  stageId: "",
  ownerMembershipId: "",
  manualRecipients: "",
};

export function audienceToSegment(audience: AudienceState): Record<string, unknown> {
  return cleanObject({
    allContacts: audience.allContacts || undefined,
    allLeads: audience.allLeads || undefined,
    contactIds: audience.contactIds,
    contactTags: audience.contactTags,
    leadIds: audience.leadIds,
    leadTags: audience.leadTags,
    manualRecipients: parseRecipients(audience.manualRecipients),
    ownerMembershipId: audience.ownerMembershipId || undefined,
    pipelineId: audience.pipelineId || undefined,
    stageId: audience.stageId || undefined,
  });
}

export function audienceFromSegment(segment: Record<string, unknown> | null | undefined): AudienceState {
  const source = segment ?? {};
  return {
    allContacts: source.allContacts === true,
    allLeads: source.allLeads === true,
    contactIds: stringArray(source.contactIds),
    contactTags: stringArray(source.contactTags),
    leadIds: stringArray(source.leadIds),
    leadTags: stringArray(source.leadTags),
    manualRecipients: Array.isArray(source.manualRecipients)
      ? (source.manualRecipients as Array<{ email?: string; name?: string }>).map((row) => row.name ? `${row.email}, ${row.name}` : String(row.email ?? "")).filter(Boolean).join("\n")
      : "",
    ownerMembershipId: typeof source.ownerMembershipId === "string" ? source.ownerMembershipId : "",
    pipelineId: typeof source.pipelineId === "string" ? source.pipelineId : "",
    stageId: typeof source.stageId === "string" ? source.stageId : "",
  };
}

export function audienceIsEmpty(audience: AudienceState) {
  return !audience.allContacts && !audience.allLeads && audience.contactIds.length === 0 && audience.leadIds.length === 0 && audience.contactTags.length === 0 && audience.leadTags.length === 0 && !audience.pipelineId && !audience.manualRecipients.trim();
}

export function parseRecipients(input: string): Array<{ email: string; name?: string }> {
  const trimmed = input.trim();
  if (!trimmed) return [];
  const rows = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).flatMap((line, index) => {
    const parts = line.split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
    if (index === 0 && parts.some((part) => part.toLowerCase() === "email")) return [];
    const emailPart = parts.find((part) => /.+@.+\..+/.test(part)) ?? "";
    const namePart = parts.find((part) => part !== emailPart && part.toLowerCase() !== "name");
    return emailPart ? [{ email: emailPart.toLowerCase(), name: namePart || undefined }] : [];
  });
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (!/.+@.+\..+/.test(row.email) || seen.has(row.email)) return false;
    seen.add(row.email);
    return true;
  });
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function cleanObject(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0)));
}

export function membershipId(item: MembershipOption) {
  return item.membership?.id ?? item.id;
}

export function membershipLabel(item: MembershipOption) {
  return item.user?.name || item.user?.email || membershipId(item);
}

export function campaignDate(campaign: EmailCampaign) {
  return campaign.startedAt ?? campaign.scheduledAt ?? campaign.createdAt ?? null;
}

export function campaignStatusLabel(status: string) {
  const labels: Record<string, [string, string]> = {
    cancelled: ["Cancelled", "Cancelada"],
    completed: ["Completed", "Concluída"],
    draft: ["Draft", "Rascunho"],
    failed: ["Failed", "Falha"],
    scheduled: ["Scheduled", "Agendada"],
    sending: ["Sending", "Enviando"],
  };
  return labels[status] ?? [status, status];
}
