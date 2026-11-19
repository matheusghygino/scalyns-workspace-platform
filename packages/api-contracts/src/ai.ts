export type AiValue = string | number | boolean | string[] | null;
export interface AiActivityDraft {
  intent: "call_customer" | "send_quote" | "follow_up" | "other";
  type: "task" | "call" | "email_followup" | "meeting" | "visit";
  title: string;
  description: string;
  dueAt: string | null;
  confidence: number;
}
export interface AiWorkRequestDraft {
  title: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  dueAt: string | null;
}
export interface AiActivityUpdateDraft {
  activityId: string;
  action: "complete" | "reschedule";
  dueAt: string | null;
  title: string;
}
export interface AiWorkRequestUpdateDraft {
  workRequestId: string;
  title: string;
  status: "in_progress" | "waiting" | "done" | "canceled" | null;
  priority: "low" | "normal" | "high" | "urgent" | null;
  dueAt: string | null;
  waitingReason: string | null;
}
export type AiProposedChange = { evidenceIds: string[]; reason: string } & (
  | { kind: "field" | "stage"; key: string; value: AiValue }
  | { kind: "activity"; key: "createActivity"; value: AiActivityDraft }
  | { kind: "activity_update"; key: "updateActivity"; value: AiActivityUpdateDraft }
  | { kind: "work_request"; key: "createWorkRequest"; value: AiWorkRequestDraft }
  | { kind: "work_request_update"; key: "updateWorkRequest"; value: AiWorkRequestUpdateDraft }
);
export type AiReviewValue = AiValue | AiActivityDraft | AiActivityUpdateDraft | AiWorkRequestDraft | AiWorkRequestUpdateDraft;
export interface AiScanWindow {
  mode: "yesterday_today" | "last_days" | "custom";
  days: number;
  from: string | null;
  to: string | null;
}
export interface AiRuleConfig {
  model: string;
  mode: "summary" | "review" | "automatic";
  channelIds: string[];
  sources: Array<"sms" | "calls">;
  callContent: "transcript" | "summary" | "both";
  lookbackDays: number;
  debounceMinutes: number;
  instructions: string;
  allowedFields: string[];
  allowedContactFields?: string[];
  transitions: Array<{ fromStageId: string; toStageId: string }>;
  locale: "en" | "pt-BR";
  reporting?: {
    enabled: boolean;
    runAt: string;
    timezone: string;
    channelRoles: Array<{ channelId: string; area: "sales" | "operations" | "both"; ownerMembershipId: string | null }>;
  };
  planner?: {
    activities: boolean;
    workRequests: boolean;
    workRequestBoardId: string | null;
    autoCreateActivities: boolean;
    autoApplyConfidence: number;
  };
  reconciliation: {
    enabled: boolean;
    activatedAt?: string | null;
    runAt: string;
    timezone: string;
    dailyWindow?: "previous_day" | "yesterday_today";
    window?: AiScanWindow;
    createMissingLeads: boolean;
    autoApplyConfidence: number;
    reviewConfidence: number;
    stageMappings: Array<{ outcome: string; stageId: string }>;
  };
}
export interface AiRuleInput {
  name: string;
  connectionId: string;
  sourceConnectionId: string;
  pipelineId: string;
  enabled: boolean;
  scheduleEnabled: boolean;
  config: AiRuleConfig;
}
export interface AiRule extends AiRuleInput {
  id: string;
  version: number;
  runAsMembershipId: string;
  updatedAt: string;
}
export interface AiSource {
  id: string;
  resourceId: string;
  kind: "sms" | "transcript" | "summary";
  occurredAt: string;
  speaker: "internal" | "external" | "unknown";
  text: string;
  startSeconds?: number;
  endSeconds?: number;
}
export interface AiOutput {
  outcome: "new_lead" | "qualified" | "quote_sent" | "follow_up" | "schedule_cleaning" | "job_completed" | "won" | "lost";
  confidence: number;
  outcomeEvidenceIds: string[];
  summary: string;
  extractedFields: Array<{ key: string; value: AiValue; evidenceIds: string[] }>;
  evidenceReferences: Array<{ id: string; sourceId: string; quote: string }>;
  proposedChanges: AiProposedChange[];
  criticalPoints?: Array<{ text: string; evidenceIds: string[] }>;
  nextAction: string | null;
  ambiguities: string[];
  requiresReview: boolean;
}
export interface AiAnalysis {
  id: string;
  ruleId: string;
  ruleName: string;
  ruleVersion: number;
  leadId: string;
  conversationId: string;
  state: "pending" | "ready" | "applied" | "discarded" | "failed";
  version: number;
  model: string;
  promptVersion: string;
  jobId: string;
  jobState: string;
  errorCode: string | null;
  blockedBy: string | null;
  sources: AiSource[];
  warnings: string[];
  output: AiOutput | null;
  appliedChanges: unknown[];
  createdAt: string;
  reviewedAt: string | null;
  usage: Array<{ state: string; inputTokens: number | null; cachedInputTokens: number | null; outputTokens: number | null; totalTokens: number | null; reservedTokens: number; estimatedCostMicrousd: number | null; pricingVersion: string; providerRequestId: string | null }>;
}
export interface AiBudget {
  dailyTokenLimit: number;
  dailyRequestLimit: number;
}
export interface AiSettings {
  runtimeEnabled: boolean;
  canManage: boolean;
  rules: AiRule[];
  models: Array<{ id: string; label: string }>;
  contactFields: Array<{ key: string; label: string; dataType: string; options: unknown }>;
  connections: Array<{ id: string; label: string; provider: string; verified: boolean; active: boolean; version: number; budget?: AiBudget; usage?: { day: string; requests: number; knownTokens: number; heldTokens: number; unknownRequests: number; estimatedCostMicrousd: number } }>;
  channels: Array<{ id: string; connectionId: string; label: string; address: string | null }>;
  pipelines: Array<{ id: string; name: string }>;
  stages: Array<{ id: string; pipelineId: string; name: string; type: string; order: number }>;
  fields: Array<{ key: string; label: string; dataType: string; options: unknown }>;
  workRequestBoards?: Array<{ id: string; name: string }>;
  members?: Array<{ id: string; name: string }>;
}
export interface AiMonitoringUsage {
  requests: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  reservedTokens: number;
  unknownRequests: number;
  pendingRequests: number;
  estimatedCostMicrousd: number;
}
export interface AiMonitoringAnalysis {
  id: string;
  leadId: string;
  leadTitle: string;
  ruleId: string;
  ruleName: string;
  state: string;
  model: string;
  errorCode: string | null;
  jobId: string;
  jobState: string | null;
  jobErrorCode: string | null;
  createdAt: string;
  usage: AiMonitoringUsage;
}
export interface AiMonitoringScanItem {
  id: string;
  leadId: string | null;
  conversationId: string | null;
  analysisId: string | null;
  state: string;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
  analysisState: string | null;
  jobState: string | null;
  leadTitle: string | null;
}
export interface AiMonitoringScan {
  id: string;
  ruleId: string;
  ruleName: string;
  state: string;
  day: string;
  timezone: string;
  windowStart: string | null;
  windowEnd: string | null;
  totalItems: number;
  processedItems: number;
  reviewItems: number;
  createdLeads: number;
  appliedActions: number;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  analysisCounts: { queued: number; running: number; ready: number; applied: number; failed: number; discarded: number };
  items: AiMonitoringScanItem[];
}
export interface AiMonitoringJobFailure {
  id: string;
  kind: string;
  state: string;
  errorCode: string | null;
  createdAt: string;
}
export interface AiMonitoringJobSummary {
  pending: number;
  running: number;
  retry: number;
  failed: number;
  succeeded: number;
  recentFailures: AiMonitoringJobFailure[];
}
export interface AiMonitoringSource {
  id: string;
  label: string;
  provider: string;
  status: string;
  lastSyncAt: string | null;
  lastError: string | null;
  lastTestedAt: string | null;
  lastTestError: string | null;
}
export interface AiConnectionTest {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  output: string | null;
  requestId: string | null;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
}
export interface AiMonitoringWorker {
  running: boolean;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastProcessed: number;
  lastError: string | null;
}
export interface AiMonitoring {
  generatedAt: string;
  analyses: AiMonitoringAnalysis[];
  scans: AiMonitoringScan[];
  jobs: AiMonitoringJobSummary;
  sources: AiMonitoringSource[];
  worker: AiMonitoringWorker;
}
export interface AiLeadPanel {
  runtimeEnabled: boolean;
  canRun: boolean;
  canReview: boolean;
  rules: Array<{ id: string; name: string; channelIds: string[]; mode: AiRuleConfig["mode"] }>;
  conversations: Array<{ id: string; title: string; channelId: string | null; bindingConfirmed: boolean }>;
  analyses: AiAnalysis[];
  stages: Array<{ id: string; name: string }>;
  fields: Array<{ key: string; label: string; dataType: string; options: unknown }>;
  canCreateActivity?: boolean;
  canCreateWorkRequest?: boolean;
}
