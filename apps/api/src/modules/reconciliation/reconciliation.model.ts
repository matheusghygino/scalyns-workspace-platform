import { createHash } from "node:crypto";

export type ReconciliationMode = "observe" | "assisted" | "controlled_automatic";

export const reconciliationRuleVersion = 1;

export const defaultReconciliationRules = {
  scanWindowMinutes: 60,
  staleStageDays: 30,
  missingDueDateHours: 24,
  missingOwnerHours: 24,
  reengagementDays: 120,
  maxFirstStageCards: 50,
  maxStageCards: 200,
  slackRequireParsedFields: true,
  notifySlackSeverity: "critical",
  autoApplySafeRules: false,
  autoMergeExactIdentity: false,
  autoMergeExactOpportunities: false,
  autoCompleteActivityFromExternalEvidence: false,
  autoCompleteWorkRequestFromServiceEvidence: false,
  duplicateActivityWindowHours: 24,
  staleActivityDays: 180,
  scanPageSize: 1000,
  scanMaxPages: 200,
  notifySlackConnectionId: "",
  notifySlackChannelId: "",
  notifyMinimumSeverity: "critical",
  notifyCaseTypes: "identity_ambiguity,contact_identity_conflict,pipeline_stage_overload",
} as const;

export type ReconciliationRules = typeof defaultReconciliationRules & Record<string, unknown>;

export type ReconciliationFinding = {
  provider: string;
  caseClass?: "data_quality" | "commercial_intent" | "service_request" | "sla" | "task" | "complaint" | "financial" | "contact_only";
  priority?: "low" | "normal" | "high" | "urgent";
  ownerMembershipId?: string | null;
  dueAt?: string | null;
  objective?: string | null;
  caseType: string;
  entityType: string;
  entityId?: string | null;
  externalEntityId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  activityId?: string | null;
  workRequestId?: string | null;
  classification: string;
  confidence: number;
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  evidence: Array<Record<string, unknown>>;
  conflicts?: Array<Record<string, unknown>>;
  proposal: ReconciliationProposal;
  fingerprint: string;
};

export type ReconciliationProposal =
  | { action: "create_contact_and_lead"; contact: ContactProposal; lead: LeadProposal }
  | { action: "create_contact"; contact: ContactProposal }
  | { action: "create_lead"; contactId?: string | null; lead: LeadProposal }
  | { action: "create_activity"; activity: ActivityProposal }
  | { action: "set_activity_due_date"; activityId: string; dueAt: string }
  | { action: "assign_activity"; activityId: string; ownerMembershipId: string }
  | { action: "set_work_request_due_date"; workRequestId: string; dueDate: string }
  | { action: "link_identity"; externalEntityType: string; externalId: string; contactId: string; confidence?: number }
  | { action: "merge_contacts"; contactIds: string[] }
  | { action: "merge_leads"; leadIds: string[] }
  | { action: "complete_activity"; activityId: string; evidence: Array<Record<string, unknown>> }
  | { action: "complete_work_request"; workRequestId: string; evidence: Array<Record<string, unknown>> }
  | { action: "flag_lead_review"; leadId: string; reason: string }
  | { action: "manual_review"; reason: string }
  | { action: "dismiss"; reason: string };

export type ContactProposal = {
  fullName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  source: string;
  customFields?: Record<string, unknown>;
  tags?: string[];
};

export type LeadProposal = {
  title: string;
  description?: string;
  pipelineId: string;
  stageId: string;
  source: string;
  valueAmount?: string;
  valueCurrency?: string;
  ownerMembershipId?: string;
  tags?: string[];
  customFields?: Record<string, unknown>;
};

export type ActivityProposal = {
  title: string;
  description?: string;
  type?: "task" | "call" | "meeting" | "email_followup" | "note" | "visit";
  priority?: "low" | "medium" | "high" | "urgent";
  dueAt?: string | null;
  ownerMembershipId?: string;
  contactId?: string | null;
  leadId?: string | null;
  visibility?: "workspace" | "team" | "personal";
};

export type ReconciliationConfigView = {
  enabled: boolean;
  mode: ReconciliationMode;
  timezone: string;
  rules: ReconciliationRules;
  lastScanAt?: string | null;
};

export function normalizeConfigRules(input: unknown): ReconciliationRules {
  const value = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  return {
    ...defaultReconciliationRules,
    ...Object.fromEntries(
      Object.entries(value).filter(([, item]) => ["string", "number", "boolean"].includes(typeof item)),
    ),
  } as ReconciliationRules;
}

export function normalizedEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return null;
  return normalized;
}

export function normalizedPhone(value: string | null | undefined): string | null {
  const digits = value?.replace(/\D/g, "") ?? "";
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

export function payloadHash(payload: unknown): string {
  return createHash("sha256").update(stableJson(payload)).digest("hex");
}

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

export function caseFingerprint(parts: Array<string | null | undefined>): string {
  return createHash("sha256").update(parts.filter(Boolean).join("|")).digest("hex");
}

export function isLikelySpamOrTest(input: { text?: string | null; name?: string | null; phone?: string | null; email?: string | null }): boolean {
  const text = `${input.text ?? ""} ${input.name ?? ""}`.toLowerCase();
  if (/\b(test|teste|spam|fake|asdf|qwerty|demo)\b/.test(text)) return true;
  if (/(https?:\/\/|www\.)/i.test(text) && /(seo|marketing|crypto|loan|bitcoin|casino|\$\$)/i.test(text)) return true;
  const phone = normalizedPhone(input.phone);
  if (phone && /^(\d)\1+$/.test(phone)) return true;
  const email = normalizedEmail(input.email);
  if (email && /@(example\.(com|org|net)|test\.(com|org))$/.test(email)) return true;
  return false;
}

export function missingDueDate(value: Date | null): boolean {
  return value === null;
}
