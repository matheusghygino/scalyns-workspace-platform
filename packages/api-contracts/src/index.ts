export interface HealthResponse {
  status: "ok";
  service: string;
  uptimeSeconds: number;
  timestamp: string;
  version?: string;
  commit?: string;
  contractVersion?: string;
  catalogHash?: string;
}

export type { IntegrationActivity, IntegrationConnection, IntegrationCredentialField, IntegrationGrant, IntegrationHubResponse, IntegrationProvider } from "./integrations.js";
export type { IntegrationRuntimeHistory, IntegrationSyncResult, QuoDiagnostic, QuoSyncWarning, QuoSyncFreshness } from "./integrations.js";
export * from "./ai.js";
export * from "./ai-reports.js";
export * from "./assistant.js";
export * from "./assistant-actions.js";
export * from "./automation.js";
export * from "./marketing-sequences.js";
