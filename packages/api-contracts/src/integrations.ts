export interface IntegrationCredentialField {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
}

export interface IntegrationProvider {
  key: string;
  name: string;
  description: string;
  category: "communication" | "operations" | "marketing" | "calendar" | "data" | "ai";
  availability: "available" | "coming_soon";
  authentication: "api_key" | "oauth" | "individual_oauth";
  capabilities: string[];
  consumers: string[];
  consumerCapabilities?: Record<string, string[]>;
  credentialFields: IntegrationCredentialField[];
  testAvailable: boolean;
  documentationUrl: string | null;
}

export interface IntegrationGrant {
  appKey: string;
  enabled: boolean;
  capabilities: string[];
}

export interface IntegrationConnection {
  id: string;
  providerKey: string;
  label: string;
  version: number;
  operation: "active" | "paused" | "disconnected";
  credentialStatus: "verified" | "unverified" | "error" | "missing";
  lastTestedAt: string | null;
  testError: string | null;
  sync: { lastRecordedAt: string | null; hasError: boolean };
  credentialFields: Record<string, string>;
  grants: IntegrationGrant[];
  updatedAt: string;
}

export interface IntegrationHubResponse {
  runtime?: { enabled: boolean; providers: string[] };
  providers: IntegrationProvider[];
  connections: IntegrationConnection[];
  apps: Array<{ appKey: string; enabled: boolean; consumerAvailable: boolean }>;
  personalConnections: Array<{ id: string; provider: string; accountLabel: string | null; calendarName: string | null; status: string; enabled: boolean; lastSyncAt: string | null }>;
}

export interface IntegrationSyncResult {
  fetchedCounts: Record<string, number>;
  projectionCounts: Record<string, number>;
  hasMore: boolean;
  diagnostics?: QuoDiagnostic[];
  warnings?: QuoSyncWarning[];
  freshness?: QuoSyncFreshness;
}

export interface QuoSyncFreshness {
  latestActivityAt: string | null;
  checkedThrough: string | null;
  recentPending: boolean;
  historyPending: boolean;
  contactsPending: boolean;
  numbers: Array<{ phoneNumberId: string; label: string; latestActivityAt: string | null; checkedThrough: string | null; recentPending: boolean; historyPending: boolean; pendingThreads: number }>;
}

/** Public, sanitized provider diagnostics. Never includes request headers or raw payloads. */
export interface QuoDiagnostic {
  provider: "quo";
  endpoint: string;
  method: string;
  code: string;
  upstreamStatus: number | null;
  providerCode?: string;
  title?: string;
  providerMessage?: string;
  trace?: string;
  correlationId: string;
  retryable: boolean;
  fields?: Array<{ path: string; message: string }>;
}

export interface QuoSyncWarning {
  code: string;
  count: number;
}
export interface IntegrationRuntimeHistory {
  executorAvailable: boolean;
  unavailableReason: string | null;
  jobs: Array<{ id: string; kind: string; state: string; version: number; trigger: string; attempts: number; failures: number; maxFailures: number; lastErrorCode: string | null; correlationId: string; runAfter: string; startedAt: string | null; completedAt: string | null; createdAt: string; recoverable: boolean; blockedBy: string | null; result: IntegrationSyncResult }>;
  attempts: Array<{ id: string; jobId: string; attempt: number; state: string; executedBy: string; errorCode: string | null; startedAt: string; completedAt: string | null; result: IntegrationSyncResult }>;
  events: Array<{ id: string; version: number; type: string; source: string; jobId: string; resourceType: string; resourceId: string; correlationId: string; causationId: string | null; occurredAt: string; receivedAt: string }>;
}

export interface IntegrationActivity {
  id: string;
  action: string;
  actorMembershipId: string | null;
  createdAt: string;
}
