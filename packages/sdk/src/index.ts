export { apiBaseUrl, fetchJson, getCsrfToken, getStoredWorkspaceId, setStoredWorkspaceId, workspaceIdStorageKey } from "./api.js";
export { getLocale, setLocale, t, type Locale } from "./i18n.js";
export { displayName, formatTag, parseTag, type ParsedTag } from "./utils.js";
export { getPublicConfig, type PublicConfig } from "./public-config.js";
export { consumeDemoEntryLocale, hasDemoMarker } from "./demo.js";
export type { DemoInfo } from "./demo.js";
export * from "./integrations.js";
export type { AiDailyReport, AiReportAction, AiReportItem, AiReportMetrics, AiReportCoverage, AiReportNarrative, AiReportFact, AiReportEvidence, AiReportState, AiReportArea, AiReportOutcome } from "@scalyns/api-contracts";
export type { AiValue, AiActivityDraft, AiActivityUpdateDraft, AiWorkRequestDraft, AiWorkRequestUpdateDraft, AiProposedChange, AiReviewValue, AiRuleConfig, AiRuleInput, AiRule, AiSource, AiOutput, AiAnalysis, AiBudget, AiSettings, AiLeadPanel, AiConnectionTest, AiMonitoring, AiMonitoringAnalysis, AiMonitoringScan, AiMonitoringUsage, AiMonitoringWorker } from "@scalyns/api-contracts";

export type { ConnectedAccount, AssistantMessage, AssistantConversation, AssistantConnection, AssistantQueryResult } from "@scalyns/api-contracts";
export { assistantRequest, assistantStream } from "./assistant.js";
export { workspaceAdminRequest } from "./workspace-admin.js";
export { loadAccountPreferences, saveAccountPreferences, type AccountPreferences } from "./preferences.js";
export type { AssistantStreamEvent } from "@scalyns/api-contracts";
