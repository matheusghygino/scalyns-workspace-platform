export interface SmsChannel {
  address?: string | null;
  channel: string;
  id: string;
  label: string;
  provider: string;
  status: string;
}

export interface SmsTemplate {
  body: string;
  id: string;
  name: string;
  status: string;
  variables?: string[];
}

export interface SmsCampaignStats {
  clicked: number;
  delivered: number;
  failed: number;
  optedOut: number;
  pending: number;
  replied: number;
  sent: number;
  total: number;
}

export interface SmsCampaign {
  body: string;
  channelId?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  id: string;
  name: string;
  scheduledAt?: string | null;
  segmentConfig?: Record<string, unknown> | null;
  startedAt?: string | null;
  stats?: SmsCampaignStats;
  status: string;
  templateId?: string | null;
}

export interface SmsDiagnostic {
  code?: string;
  correlationId?: string;
  endpoint?: string;
  fields?: Array<{ message: string; path: string }>;
  method?: string;
  provider?: string;
  providerCode?: string;
  providerMessage?: string;
  retryable?: boolean;
  title?: string;
  trace?: string;
  upstreamStatus?: number | null;
}
export interface SmsErrorDetails {
  code?: string;
  diagnostics?: SmsDiagnostic[];
  retryable?: boolean;
  upstreamStatus?: number | null;
}
export interface SmsRecipient {
  characterCount?: number | null;
  clickCount?: number | null;
  clickedAt?: string | null;
  contactId?: string | null;
  deliveredAt?: string | null;
  error?: string | null;
  errorDetails?: SmsErrorDetails | null;
  failedAt?: string | null;
  id: string;
  leadId?: string | null;
  name?: string | null;
  phone: string;
  repliedAt?: string | null;
  replyCount?: number | null;
  segmentCount?: number | null;
  sentAt?: string | null;
  status: string;
}

export interface SmsSeriesPoint {
  clicked: number;
  date: string;
  delivered: number;
  failed: number;
  replied: number;
  sent: number;
}

export interface SmsKpis {
  clicked: number;
  clickRate: number;
  clicks: number;
  delivered: number;
  deliveryRate: number;
  failed: number;
  failureRate: number;
  optedOut: number;
  pending: number;
  replied: number;
  replies: number;
  replyRate: number;
  sent: number;
  total: number;
}

export interface SmsAnalytics {
  kpis: SmsKpis;
  series: SmsSeriesPoint[];
}

export interface SmsOverviewKpis {
  clicked: number;
  clickRate: number;
  delivered: number;
  deliveryRate: number;
  failed: number;
  optedOut: number;
  pending: number;
  replied: number;
  replyRate: number;
  sent: number;
  total: number;
}

export interface SmsOverview {
  kpis: SmsOverviewKpis;
  previous: SmsOverviewKpis;
  range: { from: string; to: string };
  recentCampaigns: SmsCampaign[];
  series: SmsSeriesPoint[];
  statusCounts: Record<string, number>;
  totals: { campaigns: number };
}

export interface SmsEstimate {
  deliverable: number;
  optedOut: number;
  preview: Array<{ name?: string; phone: string }>;
  total: number;
}

export interface SmsSuppressionRow {
  contactId?: string | null;
  optedOutAt?: string | null;
  phone: string;
  source?: string | null;
}

export interface SmsSuppressionsResult {
  rows: SmsSuppressionRow[];
  total: number;
}

export interface SmsPipelineOption { id: string; name: string }
export interface SmsStageOption { id: string; name: string; pipelineId: string }
export interface SmsMembershipOption { id: string; membership?: { id: string }; user?: { email?: string; name?: string | null } | null }

export interface SmsAudience {
  allContacts: boolean;
  allLeads: boolean;
  contactIds: string[];
  contactTags: string[];
  country: "US" | "BR";
  leadIds: string[];
  leadTags: string[];
  manualRecipients: string;
  ownerMembershipId: string;
  pipelineId: string;
  stageId: string;
}

export const emptySmsAudience: SmsAudience = {
  allContacts: false,
  allLeads: false,
  contactIds: [],
  contactTags: [],
  country: "US",
  leadIds: [],
  leadTags: [],
  manualRecipients: "",
  ownerMembershipId: "",
  pipelineId: "",
  stageId: "",
};

export function smsAudienceFromSegment(segment: Record<string, unknown> | null | undefined): SmsAudience {
  const source = segment ?? {};
  return {
    allContacts: source.allContacts === true,
    allLeads: source.allLeads === true,
    contactIds: stringArray(source.contactIds),
    contactTags: stringArray(source.contactTags),
    country: source.country === "BR" ? "BR" : "US",
    leadIds: stringArray(source.leadIds),
    leadTags: stringArray(source.leadTags),
    manualRecipients: Array.isArray(source.manualRecipients)
      ? (source.manualRecipients as Array<{ name?: string; phone?: string }>).map((row) => row.name ? `${row.phone}, ${row.name}` : String(row.phone ?? "")).filter(Boolean).join("\n")
      : "",
    ownerMembershipId: typeof source.ownerMembershipId === "string" ? source.ownerMembershipId : "",
    pipelineId: typeof source.pipelineId === "string" ? source.pipelineId : "",
    stageId: typeof source.stageId === "string" ? source.stageId : "",
  };
}

export function smsSegment(audience: SmsAudience): Record<string, unknown> {
  return cleanObject({
    allContacts: audience.allContacts || undefined,
    allLeads: audience.allLeads || undefined,
    contactIds: audience.contactIds,
    contactTags: audience.contactTags,
    country: audience.country,
    leadIds: audience.leadIds,
    leadTags: audience.leadTags,
    manualRecipients: parseSmsPhones(audience.manualRecipients),
    ownerMembershipId: audience.ownerMembershipId || undefined,
    pipelineId: audience.pipelineId || undefined,
    stageId: audience.stageId || undefined,
  });
}

export function smsAudienceIsEmpty(audience: SmsAudience) {
  return !audience.allContacts && !audience.allLeads && audience.contactIds.length === 0 && audience.leadIds.length === 0 && audience.contactTags.length === 0 && audience.leadTags.length === 0 && !audience.pipelineId && !audience.manualRecipients.trim();
}

export function parseSmsPhones(input: string): Array<{ name?: string; phone: string }> {
  const rows = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).flatMap((line, index) => {
    const parts = line.split(",").map((part) => part.trim().replace(/^"|"$/g, ""));
    if (index === 0 && parts.some((part) => part.toLowerCase() === "phone")) return [];
    const phonePart = parts.find((part) => /\+?[\d\s().-]{7,}/.test(part)) ?? "";
    const namePart = parts.find((part) => part !== phonePart && part.toLowerCase() !== "name");
    return phonePart ? [{ name: namePart || undefined, phone: phonePart }] : [];
  });
  const seen = new Set<string>();
  return rows.filter((row) => {
    const digits = row.phone.replace(/\D/g, "");
    if (digits.length < 7 || seen.has(digits)) return false;
    seen.add(digits);
    return true;
  });
}

export function smsSegmentsFor(body: string) {
  return body.length <= 160 ? 1 : Math.max(1, Math.ceil(body.length / 153));
}

export function smsPreviewText(body: string, name = "Maria") {
  return body
    .replace(/{{\s*contact\.firstName\s*}}/g, name.split(" ")[0] ?? name)
    .replace(/{{\s*contact\.fullName\s*}}/g, name)
    .replace(/{{\s*contact\.phone\s*}}/g, "+1 555 123 4567")
    .replace(/{{\s*lead\.id\s*}}/g, "lead_123")
    .replace(/{{\s*workspace\.id\s*}}/g, "workspace");
}

export function membershipId(item: SmsMembershipOption) {
  return item.membership?.id ?? item.id;
}

export function membershipLabel(item: SmsMembershipOption) {
  return item.user?.name || item.user?.email || membershipId(item);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function cleanObject(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "" && (!Array.isArray(value) || value.length > 0)));
}
