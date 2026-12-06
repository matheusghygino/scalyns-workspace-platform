import type { db } from "@scalyns/db";
import { connectorConfigs, integrationAppGrants, oauthTokens, workspaceApps } from "@scalyns/db";
import { and, desc, eq, sql } from "drizzle-orm";

import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { notFound, badRequest, conflict } from "../../shared/http/errors.js";
import { findConnector } from "./connector.registry.js";
import {
  protectIntegrationConfig,
  redactIntegrationConfig,
} from "../integrations/integration.credentials.js";
import { consumerCapabilities } from "../integrations/integration.catalog.js";
import {
  changeIntegrationLifecycle,
  type IntegrationActor,
} from "../integrations/integration.lifecycle.js";
import { createAuditLog } from "../audit/audit.repository.js";
import {
  consumeIntegrationOAuthState,
  createIntegrationOAuthState,
} from "../integrations/integration.oauth.js";

export interface ConnectorOAuthEnv {
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  jobberClientId?: string;
  jobberClientSecret?: string;
  jobberRedirectUri?: string;
  metaAppId?: string;
  metaAppSecret?: string;
  metaRedirectUri?: string;
  slackClientId?: string;
  slackClientSecret?: string;
  slackRedirectUri?: string;
  secretsEncryptionKey?: string;
  nodeEnv?: string;
}

export async function listConnectorConfigs(database: typeof db, workspaceId: string) {
  return database
    .select()
    .from(connectorConfigs)
    .where(eq(connectorConfigs.workspaceId, workspaceId))
    .orderBy(desc(connectorConfigs.createdAt));
}

export function redactConnectorConfig<
  T extends { config: Record<string, unknown>; connectorKey: string },
>(config: T | undefined): T {
  if (!config) throw badRequest("connector_config_not_found");
  return { ...config, config: redactIntegrationConfig(config.config) };
}

export async function getConnectorConfig(database: typeof db, workspaceId: string, id: string) {
  const result = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.id, id)))
    .limit(1);
  if (!result[0]) throw notFound("connector_config_not_found");
  return result[0];
}

export async function createConnectorConfig(
  database: typeof db,
  input: { connectorKey: string; label: string; config: Record<string, unknown> },
  actor: IntegrationActor,
  options: { capabilities?: string[]; secretsEncryptionKey?: string; consumerApp?: string } = {},
) {
  const definition = findConnector(input.connectorKey);
  if (!definition) throw badRequest("unknown_connector");
  if (definition.status !== "available") throw badRequest("integration_provider_unavailable");
  const appKey = options.consumerApp ?? "crm";
  const allowed = consumerCapabilities(input.connectorKey, appKey);
  if (!allowed.length) throw badRequest("integration_consumer_unavailable");
  const capabilities = options.capabilities ?? allowed.filter((capability) => capability !== "ai.chat");
  if (capabilities.some((capability) => !allowed.includes(capability)))
    throw badRequest("integration_capability_unavailable");

  if (input.connectorKey !== "google_ads") {
    const existing = await database
      .select()
      .from(connectorConfigs)
      .where(
        and(
          eq(connectorConfigs.workspaceId, actor.workspaceId),
          eq(connectorConfigs.connectorKey, input.connectorKey),
        ),
      )
      .limit(1);

    if (existing[0]) throw badRequest("connector_already_configured");
  }

  return database.transaction(async (tx) => {
    // Serialize legacy single-account creation across API processes without a broker.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.workspaceId}:${input.connectorKey}`}, 0))`,
    );
    if (capabilities.length) {
      const [app] = await tx
        .select({ id: workspaceApps.id })
        .from(workspaceApps)
        .where(
          and(
            eq(workspaceApps.workspaceId, actor.workspaceId),
            eq(workspaceApps.appKey, appKey),
            eq(workspaceApps.status, "enabled"),
          ),
        )
        .limit(1);
      if (!app) throw badRequest("integration_app_disabled");
    }
    if (input.connectorKey !== "google_ads") {
      const [existing] = await tx
        .select({ id: connectorConfigs.id })
        .from(connectorConfigs)
        .where(
          and(
            eq(connectorConfigs.workspaceId, actor.workspaceId),
            eq(connectorConfigs.connectorKey, input.connectorKey),
          ),
        )
        .limit(1);
      if (existing) throw badRequest("connector_already_configured");
    }
    const result = await tx
      .insert(connectorConfigs)
      .values({
        workspaceId: actor.workspaceId,
        connectorKey: input.connectorKey,
        label: input.label,
        config: protectIntegrationConfig(input.config, {}, options.secretsEncryptionKey),
        credentialTestRequired: ["quo", "openai", "deepseek", "groq", "openrouter", "gemini"].includes(
          input.connectorKey,
        ),
        status:
          definition.oauthRequired ||
          ["quo", "openai", "deepseek", "groq", "openrouter", "gemini"].includes(input.connectorKey)
            ? "disconnected"
            : "connected",
      })
      .returning();

    const created = result[0]!;
    await tx
      .insert(integrationAppGrants)
      .values({
        workspaceId: actor.workspaceId,
        connectorConfigId: created.id,
        appKey,
        enabled: capabilities.length > 0,
        capabilities,
        updatedByMembershipId: actor.membershipId,
      });
    await createAuditLog(tx as unknown as typeof db, {
      action: "integration.created",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceId: created.id,
      resourceType: "integration",
      workspaceId: actor.workspaceId,
      metadata: { provider: created.connectorKey, capabilities },
    });
    return created;
  });
}

export async function updateConnectorConfig(
  database: typeof db,
  id: string,
  input: {
    label?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
    expectedVersion?: number;
  },
  actor: IntegrationActor & { secretsEncryptionKey?: string },
) {
  const config = await getConnectorConfig(database, actor.workspaceId, id);
  if (input.expectedVersion !== undefined && config.version !== input.expectedVersion)
    throw conflict("integration_changed");
  if (input.enabled && config.disconnectedAt) throw badRequest("integration_reconnect_required");
  const protectedConfig = input.config
    ? protectIntegrationConfig(input.config, config.config, actor.secretsEncryptionKey)
    : config.config;
  const nextQuoKey = objectValue(input.config?.quo).apiKey;
  const quoKeyChanged =
    config.connectorKey === "quo" &&
    typeof nextQuoKey === "string" &&
    Boolean(nextQuoKey) &&
    nextQuoKey !== "********" &&
    readQuoApiKey(config.config, actor.secretsEncryptionKey) !==
      readQuoApiKey(protectedConfig, actor.secretsEncryptionKey);
  const aiNamespace = ["deepseek", "groq", "openrouter", "gemini"].includes(config.connectorKey)
    ? config.connectorKey
    : "openai";
  const nextAiKey = objectValue(input.config?.[aiNamespace]).apiKey;
  const aiKeyChanged =
    ["openai", "deepseek", "groq", "openrouter", "gemini"].includes(config.connectorKey) &&
    typeof nextAiKey === "string" &&
    Boolean(nextAiKey) &&
    nextAiKey !== "********" &&
    objectValue(config.config[aiNamespace]).apiKey !==
      objectValue(protectedConfig[aiNamespace]).apiKey;
  const calendarApp = objectValue(protectedConfig.googleCalendarApp);
  const reconnectCalendarApp = Boolean(
    config.connectorKey === "google_calendar" &&
    config.disconnectedAt &&
    input.config &&
    calendarApp.clientId &&
    calendarApp.clientSecret,
  );
  return database.transaction(async (tx) => {
    const result = await tx
      .update(connectorConfigs)
      .set({
        label: input.label ?? config.label,
        config: protectedConfig,
        enabled: reconnectCalendarApp ? true : (input.enabled ?? config.enabled),
        pausedAt: reconnectCalendarApp
          ? null
          : input.enabled === undefined
            ? config.pausedAt
            : input.enabled
              ? null
              : new Date(),
        ...(reconnectCalendarApp ? { disconnectedAt: null, status: "connected" } : {}),
        ...(quoKeyChanged || aiKeyChanged ? { credentialTestRequired: true } : {}),
        version: sql`${connectorConfigs.version} + 1`,
        ...(input.config ? { lastTestedAt: null, lastTestError: null } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(connectorConfigs.id, id),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
          eq(connectorConfigs.version, config.version),
        ),
      )
      .returning();

    if (!result[0]) throw conflict("integration_changed");
    await createAuditLog(tx as unknown as typeof db, {
      action: "integration.updated",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceId: id,
      resourceType: "integration",
      workspaceId: actor.workspaceId,
      metadata: { configurationChanged: Boolean(input.config), enabled: input.enabled },
    });
    return result[0];
  });
}

export async function deleteConnectorConfig(
  database: typeof db,
  id: string,
  actor: IntegrationActor,
) {
  await changeIntegrationLifecycle(database, id, "disconnect", actor);
}

export async function initiateOAuth(
  database: typeof db,
  input: { connectorConfigId: string; returnApp?: "crm" | "erp" | "workspace" },
  actor: { workspaceId: string; membershipId: string; sessionId: string },
  env: ConnectorOAuthEnv,
) {
  const config = await getConnectorConfig(database, actor.workspaceId, input.connectorConfigId);
  const definition = findConnector(config.connectorKey);
  if (!definition) throw badRequest("unknown_connector");
  if (!env.secretsEncryptionKey) throw badRequest("secrets_encryption_key_required");
  const newState = () =>
    createIntegrationOAuthState(database, {
      connectorConfigId: config.id,
      connectionVersion: config.version,
      workspaceId: actor.workspaceId,
      membershipId: actor.membershipId,
      sessionId: actor.sessionId,
      provider: definition.provider,
      returnApp: input.returnApp,
    });

  if (definition.provider === "google") {
    if (!env.googleClientId || !env.googleClientSecret)
      throw badRequest("google_oauth_not_configured");
    const redirectUri = env.googleRedirectUri ?? "http://localhost:4000/connectors/google/callback";
    validateOAuthRedirectUri(redirectUri, env.nodeEnv);
    const state = await newState();
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.googleClientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set(
      "scope",
      ["google_ads", "google_local_services"].includes(config.connectorKey)
        ? "https://www.googleapis.com/auth/adwords"
        : "https://www.googleapis.com/auth/analytics.readonly",
    );
    url.searchParams.set("state", state);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    return { authorizationUrl: url.toString() };
  }

  if (definition.provider === "meta") {
    if (!env.metaAppId) throw badRequest("meta_oauth_not_configured");
    const redirectUri = env.metaRedirectUri ?? "http://localhost:4000/connectors/meta/callback";
    validateOAuthRedirectUri(redirectUri, env.nodeEnv);
    const state = await newState();
    const url = new URL("https://www.facebook.com/v22.0/dialog/oauth");
    url.searchParams.set("client_id", env.metaAppId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "ads_read,ads_management,business_management");
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString() };
  }

  if (definition.provider === "slack") {
    const credentials = readSlackOAuthCredentials(config.config, env);
    if (!credentials.clientId || !credentials.clientSecret)
      throw badRequest("slack_oauth_not_configured");
    const redirectUri = credentials.redirectUri;
    validateOAuthRedirectUri(redirectUri, env.nodeEnv);
    const state = await newState();
    const url = new URL("https://slack.com/oauth/v2/authorize");
    url.searchParams.set("client_id", credentials.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set(
      "scope",
      "chat:write,channels:read,groups:read,channels:history,groups:history",
    );
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString() };
  }

  if (definition.provider === "jobber") {
    const credentials = readJobberOAuthCredentials(config.config, env);
    if (!credentials.clientId || !credentials.clientSecret)
      throw badRequest("jobber_oauth_not_configured");
    validateOAuthRedirectUri(credentials.redirectUri, env.nodeEnv);
    const state = await newState();
    const url = new URL("https://api.getjobber.com/api/oauth/authorize");
    url.searchParams.set("client_id", credentials.clientId);
    url.searchParams.set("redirect_uri", credentials.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString() };
  }

  throw badRequest("oauth_not_supported_for_connector");
}

function validateOAuthRedirectUri(value: string, nodeEnv?: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw badRequest("oauth_redirect_uri_not_configured");
  }
  const developmentLoopback =
    nodeEnv !== "production" &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    (url.protocol !== "https:" && !developmentLoopback)
  )
    throw badRequest("oauth_redirect_uri_not_configured");
}

export async function handleOAuthCallback(
  database: typeof db,
  provider: string,
  code: string,
  state: string,
  env: ConnectorOAuthEnv,
  actor: { sessionId: string; userId: string },
) {
  if (!env.secretsEncryptionKey) throw badRequest("secrets_encryption_key_required");
  const { pending, connection } = await consumeIntegrationOAuthState(
    database,
    state,
    provider,
    actor,
  );
  if (findConnector(connection.connectorKey)?.provider !== provider)
    throw badRequest("invalid_state_connector");
  const credentials =
    provider === "jobber"
      ? readJobberOAuthCredentials(connection.config, env)
      : provider === "slack"
        ? readSlackOAuthCredentials(connection.config, env)
        : {
            clientId: provider === "google" ? env.googleClientId : env.metaAppId,
            clientSecret: provider === "google" ? env.googleClientSecret : env.metaAppSecret,
            redirectUri:
              provider === "google"
                ? (env.googleRedirectUri ?? "http://localhost:4000/connectors/google/callback")
                : (env.metaRedirectUri ?? "http://localhost:4000/connectors/meta/callback"),
          };
  if (!credentials.clientId || !credentials.clientSecret) throw badRequest("oauth_not_configured");
  const tokenUrl =
    provider === "google"
      ? "https://oauth2.googleapis.com/token"
      : provider === "slack"
        ? "https://slack.com/api/oauth.v2.access"
        : provider === "jobber"
          ? "https://api.getjobber.com/api/oauth/token"
          : "https://graph.facebook.com/v22.0/oauth/access_token";
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: credentials.redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    ok?: boolean;
    bot_user_id?: string;
    team?: { id?: string; name?: string };
  };
  if (!response.ok || !data.access_token || (provider === "slack" && (!data.ok || !data.team?.id)))
    throw badRequest("oauth_token_exchange_failed");
  let nextConfig = connection.config;
  if (provider === "slack") {
    if (connection.config.slackTeamId && connection.config.slackTeamId !== data.team!.id)
      throw badRequest("integration_account_mismatch");
    nextConfig = {
      ...nextConfig,
      slackBotUserId: data.bot_user_id,
      slackTeamId: data.team!.id,
      slackTeamName: data.team!.name,
    };
  }
  if (provider === "jobber") {
    const accountResponse = await fetch("https://api.getjobber.com/api/graphql", {
      method: "POST",
      headers: {
        authorization: `Bearer ${data.access_token}`,
        "content-type": "application/json",
        "X-JOBBER-GRAPHQL-VERSION": "2025-04-16",
      },
      body: JSON.stringify({ query: "query ScalynsConnectionAccount { account { id name } }" }),
      signal: AbortSignal.timeout(15_000),
    });
    const accountData = (await accountResponse.json().catch(() => ({}))) as {
      data?: { account?: { id?: string; name?: string } };
      errors?: unknown[];
    };
    const account = accountData.data?.account;
    if (!accountResponse.ok || accountData.errors?.length || !account?.id)
      throw badRequest("integration_account_verification_failed");
    const oldId = objectValue(objectValue(connection.config.jobber).account).id;
    if (oldId && oldId !== account.id) throw badRequest("integration_account_mismatch");
    nextConfig = { ...nextConfig, jobber: { ...objectValue(nextConfig.jobber), account } };
  }
  await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(connectorConfigs)
      .set({
        config: nextConfig,
        disconnectedAt: null,
        enabled: !connection.pausedAt || Boolean(connection.disconnectedAt),
        pausedAt: connection.disconnectedAt ? null : connection.pausedAt,
        status: "connected",
        lastTestedAt: new Date(),
        lastTestError: null,
        version: sql`${connectorConfigs.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(connectorConfigs.id, connection.id),
          eq(connectorConfigs.workspaceId, pending.workspaceId),
          eq(connectorConfigs.version, pending.connectionVersion),
        ),
      )
      .returning({ id: connectorConfigs.id });
    if (!updated) throw conflict("integration_oauth_connection_changed");
    await tx
      .delete(oauthTokens)
      .where(
        and(
          eq(oauthTokens.connectorConfigId, connection.id),
          eq(oauthTokens.workspaceId, pending.workspaceId),
          eq(oauthTokens.provider, provider),
        ),
      );
    await tx
      .insert(oauthTokens)
      .values({
        workspaceId: pending.workspaceId,
        provider,
        connectorConfigId: connection.id,
        accessToken: encryptSecret(data.access_token, env.secretsEncryptionKey)!,
        refreshToken: encryptSecret(data.refresh_token, env.secretsEncryptionKey),
        scope: data.scope,
        expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
      });
    await createAuditLog(tx as unknown as typeof db, {
      action: "integration.oauth.connected",
      actorMembershipId: pending.membershipId,
      actorUserId: actor.userId,
      resourceId: connection.id,
      resourceType: "integration",
      workspaceId: pending.workspaceId,
      metadata: { provider },
    });
  });
  return { status: "connected", workspaceId: pending.workspaceId, returnApp: pending.returnApp };
}

export function readSlackOAuthCredentials(
  config: Record<string, unknown>,
  env: {
    secretsEncryptionKey?: string;
    slackClientId?: string;
    slackClientSecret?: string;
    slackRedirectUri?: string;
  },
) {
  const slackApp = objectValue(config.slackApp);
  return {
    clientId: stringValue(slackApp.clientId) ?? env.slackClientId,
    clientSecret:
      decryptSecret(stringValue(slackApp.clientSecret), env.secretsEncryptionKey) ??
      env.slackClientSecret,
    redirectUri:
      stringValue(slackApp.redirectUri) ??
      env.slackRedirectUri ??
      "http://localhost:4000/connectors/slack/callback",
  };
}

export function readSlackSigningSecret(
  config: Record<string, unknown>,
  secretsEncryptionKey?: string,
) {
  return decryptSecret(
    stringValue(objectValue(config.slackApp).signingSecret),
    secretsEncryptionKey,
  );
}

export function readJobberOAuthCredentials(
  config: Record<string, unknown>,
  env: {
    jobberClientId?: string;
    jobberClientSecret?: string;
    jobberRedirectUri?: string;
    secretsEncryptionKey?: string;
  },
) {
  const jobberApp = objectValue(config.jobberApp);
  return {
    clientId: stringValue(jobberApp.clientId) ?? env.jobberClientId,
    clientSecret:
      decryptSecret(stringValue(jobberApp.clientSecret), env.secretsEncryptionKey) ??
      env.jobberClientSecret,
    redirectUri:
      stringValue(jobberApp.redirectUri) ??
      env.jobberRedirectUri ??
      "http://localhost:4000/connectors/jobber/callback",
  };
}

export function readQuoApiKey(config: Record<string, unknown>, secretsEncryptionKey?: string) {
  return decryptSecret(stringValue(objectValue(config.quo).apiKey), secretsEncryptionKey);
}

export function readQuoWebhookKey(config: Record<string, unknown>, secretsEncryptionKey?: string) {
  return decryptSecret(stringValue(objectValue(config.quo).webhookKey), secretsEncryptionKey);
}

export function readGoogleCalendarCredentials(
  config: Record<string, unknown>,
  env: {
    crmPublicUrl?: string;
    googleCalendarClientId?: string;
    googleCalendarClientSecret?: string;
    googleCalendarRedirectUri?: string;
    googleCalendarWebhookUrl?: string;
    secretsEncryptionKey?: string;
  },
) {
  const app = objectValue(config.googleCalendarApp);
  return {
    clientId: stringValue(app.clientId) ?? env.googleCalendarClientId,
    clientSecret:
      decryptSecret(stringValue(app.clientSecret), env.secretsEncryptionKey) ??
      env.googleCalendarClientSecret,
    publicUrl: stringValue(app.publicUrl),
    redirectUri: stringValue(app.redirectUri),
    webhookUrl: stringValue(app.webhookUrl) ?? env.googleCalendarWebhookUrl,
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
