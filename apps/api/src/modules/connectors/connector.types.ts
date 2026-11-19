export type ConnectorStatus = "disconnected" | "connecting" | "connected" | "error";

export interface ConnectorDefinition {
  key: string;
  label: string;
  description: string;
  icon: string;
  provider: "google" | "google_calendar" | "meta" | "slack" | "jobber" | "quo" | "openai" | "deepseek" | "groq" | "openrouter" | "gemini" | "csv_json" | "external_database";
  supports: string[];
  oauthRequired: boolean;
  configFields: Array<{ key: string; label: string; type: "text" | "password" | "select" | "file"; required: boolean; options?: string[] }>;
  status: "available" | "coming_soon";
}

export interface ConnectorInstance {
  id: string;
  workspaceId: string;
  connectorKey: string;
  label: string;
  enabled: boolean;
  config: Record<string, unknown>;
  status: ConnectorStatus;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}
