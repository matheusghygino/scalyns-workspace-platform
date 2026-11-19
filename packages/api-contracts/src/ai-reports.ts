import type { AiSource } from "./ai.js";

export type AiReportState = "queued" | "collecting" | "analyzing" | "summarizing" | "ready" | "partial" | "failed" | "canceled";
export type AiReportArea = "sales" | "operations" | "administration" | "other" | "spam";
export type AiReportOutcome = "new_lead" | "qualified" | "quote_sent" | "follow_up" | "service_booked" | "visit_booked" | "service_completed" | "won" | "lost" | "customer_issue" | "other";
export interface AiReportEvidence { sourceId: string; quote: string }
export interface AiReportFieldSuggestion {
  target: "contact" | "lead";
  key: string;
  value: string;
  evidenceIds: string[];
}
export interface AiReportFact {
  summary: string;
  area: AiReportArea;
  topics: string[];
  dialogue: boolean;
  waitingFor: "team" | "customer" | "none" | "unknown";
  outcomes: AiReportOutcome[];
  criticalPoints: Array<{ text: string; priority: "normal" | "high" | "urgent"; evidenceIds: string[] }>;
  evidence: AiReportEvidence[];
  fields?: AiReportFieldSuggestion[];
  actions: Array<{
    kind: "activity" | "work_request";
    intent: "call_customer" | "send_quote" | "follow_up" | "other";
    title: string;
    description: string;
    priority: "normal" | "high" | "urgent";
    dueAt: string | null;
    evidenceIds: string[];
  }>;
}
export interface AiReportMetrics {
  messages: number;
  inboundMessages: number;
  outboundMessages: number;
  calls: number;
  answeredCalls: number;
  missedCalls: number;
  conversations: number;
  externalContacts: number;
  dialogueContacts: number;
  awaitingTeam: number;
  awaitingCustomer: number;
  salesOutcomes: Record<string, number>;
  byChannel: Array<{ id: string; label: string; messages: number; calls: number; missedCalls: number }>;
  services: Array<{ id: string; title: string; status: string; provider: string; scheduledAt: string | null; completedAt: string | null; contactId: string | null; leadId: string | null }>;
  business?: AiReportBusinessMetrics;
}
export interface AiReportBusinessMetrics {
  newLeads: number;
  reactivatedLeads: number;
  wonLeads: number;
  returningCustomers: number;
  completedServices: number;
  bySource: Array<{ source: string; arrivals: number; newLeads: number; wonLeads: number }>;
  policyVersion: string;
  timezone: string;
  asOf: string;
  unknownDates: number;
  ambiguousIdentities?: number;
  undatedServices?: number;
}
export interface AiReportExecutive {
  version: 2;
  revision: number;
  generatedAt: string;
  overview: string;
  strengths: string[];
  attention: string[];
  improve: string[];
  maintain: string[];
  coverageNote: string | null;
}
export interface AiReportCoverage {
  syncComplete: boolean;
  lastSyncAt: string | null;
  warnings: string[];
  transcriptsAvailable: number;
  unavailableCalls: number;
  analyzedChunks: number;
}
export interface AiReportNarrative {
  executiveSummary: string;
  sections: Array<{ title: string; points: Array<{ text: string; itemIds: string[] }> }>;
}
export interface AiReportItem {
  id: string;
  conversationId: string | null;
  callIds: string[];
  leadId: string | null;
  contactId: string | null;
  name: string;
  personKey: string;
  state: string;
  nextChunk: number;
  chunkCount: number;
  warnings: string[];
  outputs: AiReportFact[];
  errorCode: string | null;
  evidenceSources: AiSource[];
  callSources: AiSource[];
}
export interface AiReportAction {
  id: string;
  reportId: string;
  itemId: string;
  conversationId: string | null;
  leadId: string | null;
  contactId: string | null;
  contactName: string;
  kind: "activity" | "work_request" | "stage" | "contact_create" | "contact_update" | "lead_create" | "lead_update" | "lead_reopen";
  title: string;
  description: string;
  priority: string;
  dueAt: string | null;
  ownerMembershipId: string | null;
  pipelineName: string | null;
  state: string;
  payload: Record<string, unknown>;
  evidence: AiReportEvidence[];
  resourceId: string | null;
  resourceType: string | null;
  errorCode: string | null;
  version: number;
}
export interface AiDailyReport {
  id: string;
  ruleId: string;
  ruleName: string;
  name: string;
  model: string;
  locale: string;
  timezone: string;
  from: string;
  to: string;
  state: AiReportState;
  totalItems: number;
  processedItems: number;
  failedItems: number;
  metrics: AiReportMetrics | null;
  coverage: AiReportCoverage;
  narrative: AiReportNarrative | null;
  executive?: AiReportExecutive | null;
  errorCode: string | null;
  createdAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  usage: { requests: number; totalTokens: number; heldTokens: number; unknownRequests: number };
  items?: AiReportItem[];
  actions?: AiReportAction[];
}
