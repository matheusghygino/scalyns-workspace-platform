import type {
  IntegrationConnection,
  IntegrationCredentialField,
  IntegrationHubResponse,
  IntegrationProvider,
} from "@scalyns/api-contracts";
import { and, desc, eq, like } from "drizzle-orm";
import {
  auditLogs,
  calendarConnections,
  connectorConfigs,
  integrationAppGrants,
  workspaceApps,
  type db,
} from "@scalyns/db";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { connectorRegistry } from "../connectors/connector.registry.js";
import { getConnectorConfig } from "../connectors/connector.service.js";
import { capabilitiesFor, consumerCapabilities } from "./integration.catalog.js";
import { redactIntegrationConfig } from "./integration.credentials.js";
import type { IntegrationActor } from "./integration.lifecycle.js";

const credentialFields: Record<string, IntegrationCredentialField[]> = {
  openai: [{ key: "apiKey", label: "OpenAI API Key", secret: true, required: true }],
  deepseek: [
    { key: "apiKey", label: "DeepSeek API Key", secret: true, required: true },
    { key: "model", label: "Model", secret: false, required: false },
  ],
  groq: [{ key: "apiKey", label: "Groq API Key", secret: true, required: true }],
  openrouter: [{ key: "apiKey", label: "OpenRouter API Key", secret: true, required: true }],
  gemini: [{ key: "apiKey", label: "Gemini API Key", secret: true, required: true }],
  quo: [{ key: "apiKey", label: "API Key", secret: true, required: true }],
  jobber: [
    { key: "clientId", label: "Client ID", secret: false, required: true },
    { key: "clientSecret", label: "Client Secret", secret: true, required: true },
    { key: "redirectUri", label: "Redirect URI", secret: false, required: false },
  ],
  slack: [
    { key: "clientId", label: "Client ID", secret: false, required: true },
    { key: "clientSecret", label: "Client Secret", secret: true, required: true },
    { key: "signingSecret", label: "Signing Secret", secret: true, required: true },
    { key: "redirectUri", label: "Redirect URI", secret: false, required: false },
  ],
  google_calendar: [
    { key: "clientId", label: "Client ID", secret: false, required: true },
    { key: "clientSecret", label: "Client Secret", secret: true, required: true },
    { key: "publicUrl", label: "CRM Public URL", secret: false, required: false },
  ],
  google_ads: [
    { key: "customerId", label: "Customer ID", secret: false, required: true },
    { key: "managerId", label: "Manager ID", secret: false, required: false },
  ],
  google_local_services: [
    { key: "managerId", label: "Google Ads Manager (MCC) ID", secret: false, required: true },
    { key: "customerId", label: "Local Services customer account ID", secret: false, required: true },
  ],
};
const namespace: Record<string, string> = {
  quo: "quo",
  openai: "openai",
  deepseek: "deepseek",
  groq: "groq",
  openrouter: "openrouter",
  gemini: "gemini",
  jobber: "jobberApp",
  slack: "slackApp",
  google_calendar: "googleCalendarApp",
};

export function integrationProviders(): IntegrationProvider[] {
  const docs: Record<string, string> = {
    quo: "https://www.quo.com/docs",
    jobber: "https://developer.getjobber.com/docs/",
    slack: "https://api.slack.com/authentication/oauth-v2",
    google_calendar: "https://developers.google.com/calendar/api/guides/overview",
    google_ads: "https://developers.google.com/google-ads/api/docs/get-started/introduction",
    google_local_services: "https://localservices.googleapis.com/$discovery/rest?version=v1",
  };
  docs.openai = "https://developers.openai.com/api/docs";
  docs.deepseek = "https://api-docs.deepseek.com/";
  docs.groq = "https://console.groq.com/docs";
  docs.openrouter = "https://openrouter.ai/docs";
  docs.gemini = "https://ai.google.dev/gemini-api/docs";
  return connectorRegistry.map((entry) => ({
    key: entry.key,
    name: entry.label,
    description: entry.description,
    category: ["openai", "deepseek", "groq", "openrouter", "gemini"].includes(entry.key)
      ? "ai"
      : entry.key === "jobber"
        ? "operations"
        : entry.key === "quo" || entry.key === "slack"
          ? "communication"
          : entry.key === "google_calendar"
            ? "calendar"
            : entry.key.endsWith("ads")
              ? "marketing"
              : "data",
    availability: entry.status,
    authentication:
      entry.key === "google_calendar"
        ? "individual_oauth"
        : entry.oauthRequired
          ? "oauth"
          : "api_key",
    capabilities: entry.status === "available" ? capabilitiesFor(entry.key) : [],
    consumers: entry.status === "available" ? ["crm", "erp"].filter((app) => consumerCapabilities(entry.key, app).length > 0) : [],
    consumerCapabilities: Object.fromEntries(["crm", "erp"].map((app) => [app, consumerCapabilities(entry.key, app)])),
    credentialFields: credentialFields[entry.key] ?? [],
    testAvailable: ["quo", "openai", "deepseek", "groq", "openrouter", "gemini"].includes(entry.key),
    documentationUrl: docs[entry.key] ?? null,
  }));
}

export function connectionCredentialsPatch(
  providerKey: string,
  credentials: Record<string, string>,
): Record<string, unknown> {
  const fields = credentialFields[providerKey];
  if (!fields || Object.keys(credentials).some((key) => !fields.some((field) => field.key === key)))
    throw badRequest("integration_credential_field_invalid");
  for (const [key, value] of Object.entries(credentials)) {
    if (value.length > 16_384) throw badRequest("integration_credential_invalid");
    if ((key === "redirectUri" || key === "publicUrl") && value) {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw badRequest("integration_url_invalid");
      }
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        (url.protocol !== "https:" &&
          !(
            process.env.NODE_ENV !== "production" &&
            url.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(url.hostname)
          ))
      )
        throw badRequest("integration_url_invalid");
    }
  }
  return namespace[providerKey] ? { [namespace[providerKey]!]: credentials } : credentials;
}

export function connectionDto(
  row: typeof connectorConfigs.$inferSelect,
  grants: Array<typeof integrationAppGrants.$inferSelect>,
): IntegrationConnection {
  const safe = redactIntegrationConfig(row.config);
  const nested = namespace[row.connectorKey] ? safe[namespace[row.connectorKey]!] : safe;
  const credentials =
    nested && typeof nested === "object" ? (nested as Record<string, unknown>) : {};
  return {
    id: row.id,
    providerKey: row.connectorKey,
    label: row.label,
    version: row.version,
    operation: row.disconnectedAt ? "disconnected" : row.pausedAt ? "paused" : "active",
    credentialStatus: row.disconnectedAt
      ? "missing"
      : row.lastTestError
        ? "error"
        : row.lastTestedAt && !row.credentialTestRequired
          ? "verified"
          : "unverified",
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    testError: row.lastTestError ? "integration_connection_test_failed" : null,
    sync: {
      lastRecordedAt: row.lastSyncAt?.toISOString() ?? null,
      hasError: Boolean(row.lastError),
    },
    credentialFields: Object.fromEntries(
      (credentialFields[row.connectorKey] ?? []).map((field) => [
        field.key,
        typeof credentials[field.key] === "string" ? (credentials[field.key] as string) : "",
      ]),
    ),
    grants: grants
      .filter(
        (grant) => grant.connectorConfigId === row.id && grant.workspaceId === row.workspaceId,
      )
      .map(({ appKey, enabled, capabilities }) => ({ appKey, enabled, capabilities })),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getIntegrationHub(
  database: typeof db,
  actor: IntegrationActor & { membershipId: string },
): Promise<IntegrationHubResponse> {
  const [connections, grants, apps, personal] = await Promise.all([
    database
      .select()
      .from(connectorConfigs)
      .where(eq(connectorConfigs.workspaceId, actor.workspaceId))
      .orderBy(desc(connectorConfigs.createdAt)),
    database
      .select()
      .from(integrationAppGrants)
      .where(eq(integrationAppGrants.workspaceId, actor.workspaceId)),
    database
      .select({ appKey: workspaceApps.appKey, status: workspaceApps.status })
      .from(workspaceApps)
      .where(eq(workspaceApps.workspaceId, actor.workspaceId)),
    database
      .select({
        id: calendarConnections.id,
        provider: calendarConnections.provider,
        accountLabel: calendarConnections.accountLabel,
        calendarName: calendarConnections.calendarName,
        status: calendarConnections.status,
        enabled: calendarConnections.enabled,
        lastSyncAt: calendarConnections.lastSyncAt,
      })
      .from(calendarConnections)
      .where(
        and(
          eq(calendarConnections.workspaceId, actor.workspaceId),
          eq(calendarConnections.membershipId, actor.membershipId),
        ),
      ),
  ]);
  return {
    providers: integrationProviders(),
    connections: connections.map((row) => connectionDto(row, grants)),
    apps: apps.map((app) => ({
      appKey: app.appKey,
      enabled: app.status === "enabled",
      consumerAvailable: ["crm", "erp"].includes(app.appKey),
    })),
    personalConnections: personal.map((row) => ({
      ...row,
      lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    })),
  };
}

export async function getIntegrationDto(database: typeof db, workspaceId: string, id: string) {
  const connection = await getConnectorConfig(database, workspaceId, id);
  const grants = await database
    .select()
    .from(integrationAppGrants)
    .where(
      and(
        eq(integrationAppGrants.workspaceId, workspaceId),
        eq(integrationAppGrants.connectorConfigId, id),
      ),
    );
  return connectionDto(connection, grants);
}

export async function integrationActivity(database: typeof db, workspaceId: string, id: string) {
  await getConnectorConfig(database, workspaceId, id);
  return database
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      actorMembershipId: auditLogs.actorMembershipId,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.workspaceId, workspaceId),
        eq(auditLogs.resourceId, id),
        eq(auditLogs.resourceType, "integration"),
        like(auditLogs.action, "integration.%"),
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(50);
}

export function assertAvailableProvider(key: string) {
  const provider = integrationProviders().find((entry) => entry.key === key);
  if (!provider) throw notFound("unknown_connector");
  if (provider.availability !== "available") throw badRequest("integration_provider_unavailable");
  return provider;
}
