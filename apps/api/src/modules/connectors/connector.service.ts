import type { db } from "@scalyns/db";
import { connectorConfigs, oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { notFound, badRequest } from "../../shared/http/errors.js";
import { findConnector } from "./connector.registry.js";

export async function listConnectorConfigs(database: typeof db, workspaceId: string) {
  return database
    .select()
    .from(connectorConfigs)
    .where(eq(connectorConfigs.workspaceId, workspaceId))
    .orderBy(desc(connectorConfigs.createdAt));
}

export function redactConnectorConfig<T extends { config: Record<string, unknown>; connectorKey: string }>(config: T | undefined): T {
  if (!config) throw badRequest("connector_config_not_found");
  if (config.connectorKey === "slack") return { ...config, config: redactSlackConfig(config.config) };
  if (config.connectorKey === "jobber") return { ...config, config: redactJobberConfig(config.config) };
  return config;
}

export async function getConnectorConfig(database: typeof db, workspaceId: string, id: string) {
  const result = await database
    .select()
    .from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.id, id)))
    .limit(1);
  if (!result[0]) throw notFound("connector_config_not_found");
  if (!result[0]) throw badRequest("connector_create_failed");
  if (!result[0]) throw badRequest("connector_create_failed");
  return result[0];
}

export async function createConnectorConfig(
  database: typeof db,
  input: { connectorKey: string; label: string; config: Record<string, unknown> },
  actor: { workspaceId: string },
) {
  const definition = findConnector(input.connectorKey);
  if (!definition) throw badRequest("unknown_connector");

  if (input.connectorKey !== "google_ads") {
    const existing = await database
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.connectorKey, input.connectorKey)))
      .limit(1);

    if (existing[0]) throw badRequest("connector_already_configured");
  }

  const result = await database
    .insert(connectorConfigs)
    .values({
      workspaceId: actor.workspaceId,
      connectorKey: input.connectorKey,
      label: input.label,
      config: prepareConnectorConfigForStorage(input.connectorKey, input.config),
      status: definition.oauthRequired ? "disconnected" : "connected",
    })
    .returning();

  return result[0];
}

export async function updateConnectorConfig(
  database: typeof db,
  id: string,
  input: { label?: string; config?: Record<string, unknown>; enabled?: boolean },
  actor: { workspaceId: string },
) {
  const config = await getConnectorConfig(database, actor.workspaceId, id);
  const result = await database
    .update(connectorConfigs)
    .set({
      label: input.label ?? config.label,
      config: input.config ? prepareConnectorConfigForStorage(config.connectorKey, mergeConnectorConfig(config.config, input.config)) : config.config,
      enabled: input.enabled ?? config.enabled,
      updatedAt: new Date(),
    })
    .where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId)))
    .returning();

  if (!result[0]) throw notFound("connector_config_not_found");
  return result[0];
}

export async function deleteConnectorConfig(database: typeof db, id: string, actor: { workspaceId: string }) {
  await database
    .delete(connectorConfigs)
    .where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId)));
}

export async function initiateOAuth(
  database: typeof db,
  input: { connectorConfigId: string },
  actor: { workspaceId: string },
  env: { googleClientId?: string; googleRedirectUri?: string; jobberClientId?: string; jobberRedirectUri?: string; metaAppId?: string; metaRedirectUri?: string; slackClientId?: string; slackRedirectUri?: string; secretsEncryptionKey?: string },
) {
  const config = await getConnectorConfig(database, actor.workspaceId, input.connectorConfigId);
  const definition = findConnector(config.connectorKey);
  if (!definition) throw badRequest("unknown_connector");

  if (definition.provider === "google") {
    if (!env.googleClientId) throw badRequest("google_oauth_not_configured");
    const redirectUri = env.googleRedirectUri ?? "http://localhost:4000/connectors/google/callback";
    const state = JSON.stringify({ connectorConfigId: config.id, workspaceId: actor.workspaceId });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", env.googleClientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/adwords");
    url.searchParams.set("state", state);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    return { authorizationUrl: url.toString() };
  }

  if (definition.provider === "meta") {
    if (!env.metaAppId) throw badRequest("meta_oauth_not_configured");
    const redirectUri = env.metaRedirectUri ?? "http://localhost:4000/connectors/meta/callback";
    const state = JSON.stringify({ connectorConfigId: config.id, workspaceId: actor.workspaceId });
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
    if (!credentials.clientId) throw badRequest("slack_oauth_not_configured");
    const redirectUri = credentials.redirectUri;
    const state = JSON.stringify({ connectorConfigId: config.id, workspaceId: actor.workspaceId });
    const url = new URL("https://slack.com/oauth/v2/authorize");
    url.searchParams.set("client_id", credentials.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("scope", "chat:write,channels:read,groups:read,channels:history,groups:history");
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString() };
  }

  if (definition.provider === "jobber") {
    const credentials = readJobberOAuthCredentials(config.config, env);
    if (!credentials.clientId) throw badRequest("jobber_oauth_not_configured");
    const state = JSON.stringify({ connectorConfigId: config.id, workspaceId: actor.workspaceId });
    const url = new URL("https://api.getjobber.com/api/oauth/authorize");
    url.searchParams.set("client_id", credentials.clientId);
    url.searchParams.set("redirect_uri", credentials.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString() };
  }

  throw badRequest("oauth_not_supported_for_connector");
}

export async function handleOAuthCallback(
  database: typeof db,
  provider: string,
  code: string,
  state: string,
  env: { googleClientId?: string; googleClientSecret?: string; googleRedirectUri?: string; jobberClientId?: string; jobberClientSecret?: string; jobberRedirectUri?: string; metaAppId?: string; metaAppSecret?: string; metaRedirectUri?: string; slackClientId?: string; slackClientSecret?: string; slackRedirectUri?: string; secretsEncryptionKey?: string },
) {
  let parsed: { connectorConfigId: string; workspaceId: string };
  try { parsed = JSON.parse(state); } catch { throw badRequest("invalid_state"); }

  if (provider === "google") {
    if (!env.googleClientId || !env.googleClientSecret) throw badRequest("google_oauth_not_configured");
    const tokenUrl = "https://oauth2.googleapis.com/token";
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.googleClientId,
        client_secret: env.googleClientSecret,
        redirect_uri: env.googleRedirectUri ?? "http://localhost:4000/connectors/google/callback",
        grant_type: "authorization_code",
      }).toString(),
    });
    const tokenData = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
    if (!tokenData.access_token) throw badRequest("oauth_token_exchange_failed");

    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;

    await database.insert(oauthTokens).values({
      workspaceId: parsed.workspaceId,
      provider: "google",
      connectorConfigId: parsed.connectorConfigId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      scope: tokenData.scope,
      expiresAt,
    });

    await database.update(connectorConfigs).set({ status: "connected", updatedAt: new Date() })
      .where(eq(connectorConfigs.id, parsed.connectorConfigId));
  }

  if (provider === "meta") {
    if (!env.metaAppId || !env.metaAppSecret) throw badRequest("meta_oauth_not_configured");
    const tokenUrl = "https://graph.facebook.com/v22.0/oauth/access_token";
    const response = await fetch(`${tokenUrl}?client_id=${env.metaAppId}&redirect_uri=${encodeURIComponent(env.metaRedirectUri ?? "http://localhost:4000/connectors/meta/callback")}&client_secret=${env.metaAppSecret}&code=${code}`);
    const tokenData = await response.json() as { access_token?: string; expires_in?: number };
    if (!tokenData.access_token) throw badRequest("oauth_token_exchange_failed");

    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;

    await database.insert(oauthTokens).values({
      workspaceId: parsed.workspaceId,
      provider: "meta",
      connectorConfigId: parsed.connectorConfigId,
      accessToken: tokenData.access_token,
      expiresAt,
    });

    await database.update(connectorConfigs).set({ status: "connected", updatedAt: new Date() })
      .where(eq(connectorConfigs.id, parsed.connectorConfigId));
  }

  if (provider === "slack") {
    const [config] = await database.select().from(connectorConfigs).where(eq(connectorConfigs.id, parsed.connectorConfigId)).limit(1);
    const credentials = readSlackOAuthCredentials(config?.config ?? {}, env);
    if (!credentials.clientId || !credentials.clientSecret) throw badRequest("slack_oauth_not_configured");
    const response = await fetch("https://slack.com/api/oauth.v2.access", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        code,
        redirect_uri: credentials.redirectUri,
      }).toString(),
    });
    const tokenData = await response.json() as { access_token?: string; bot_user_id?: string; error?: string; ok?: boolean; scope?: string; team?: { id?: string; name?: string } };
    if (!tokenData.ok || !tokenData.access_token || !tokenData.team?.id) throw badRequest(tokenData.error ?? "oauth_token_exchange_failed");

    await database.insert(oauthTokens).values({
      workspaceId: parsed.workspaceId,
      provider: "slack",
      connectorConfigId: parsed.connectorConfigId,
      accessToken: encryptSecret(tokenData.access_token, env.secretsEncryptionKey) ?? tokenData.access_token,
      scope: tokenData.scope,
    });

    await database.update(connectorConfigs).set({
      config: {
        ...(config?.config ?? {}),
        slackBotUserId: tokenData.bot_user_id,
        slackTeamId: tokenData.team.id,
        slackTeamName: tokenData.team.name,
      },
      enabled: true,
      status: "connected",
      updatedAt: new Date(),
    }).where(eq(connectorConfigs.id, parsed.connectorConfigId));
  }

  if (provider === "jobber") {
    const [config] = await database.select().from(connectorConfigs).where(eq(connectorConfigs.id, parsed.connectorConfigId)).limit(1);
    const credentials = readJobberOAuthCredentials(config?.config ?? {}, env);
    if (!credentials.clientId || !credentials.clientSecret) throw badRequest("jobber_oauth_not_configured");
    const response = await fetch("https://api.getjobber.com/api/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: credentials.redirectUri,
      }).toString(),
    });
    const tokenData = await response.json() as { access_token?: string; refresh_token?: string; error?: string; expires_in?: number; scope?: string };
    if (!response.ok || !tokenData.access_token) throw badRequest(tokenData.error ?? "oauth_token_exchange_failed");

    await database.insert(oauthTokens).values({
      workspaceId: parsed.workspaceId,
      provider: "jobber",
      connectorConfigId: parsed.connectorConfigId,
      accessToken: encryptSecret(tokenData.access_token, env.secretsEncryptionKey) ?? tokenData.access_token,
      refreshToken: encryptSecret(tokenData.refresh_token, env.secretsEncryptionKey),
      scope: tokenData.scope,
      expiresAt: tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null,
    });

    await database.update(connectorConfigs).set({ enabled: true, status: "connected", updatedAt: new Date() })
      .where(eq(connectorConfigs.id, parsed.connectorConfigId));
  }

  return { status: "connected", workspaceId: parsed.workspaceId };
}

export function readSlackOAuthCredentials(config: Record<string, unknown>, env: { secretsEncryptionKey?: string; slackClientId?: string; slackClientSecret?: string; slackRedirectUri?: string }) {
  const slackApp = objectValue(config.slackApp);
  return {
    clientId: stringValue(slackApp.clientId) ?? env.slackClientId,
    clientSecret: decryptSecret(stringValue(slackApp.clientSecret), env.secretsEncryptionKey) ?? env.slackClientSecret,
    redirectUri: stringValue(slackApp.redirectUri) ?? env.slackRedirectUri ?? "http://localhost:4000/connectors/slack/callback",
  };
}

export function readSlackSigningSecret(config: Record<string, unknown>, secretsEncryptionKey?: string) {
  return decryptSecret(stringValue(objectValue(config.slackApp).signingSecret), secretsEncryptionKey);
}

export function readJobberOAuthCredentials(config: Record<string, unknown>, env: { jobberClientId?: string; jobberClientSecret?: string; jobberRedirectUri?: string; secretsEncryptionKey?: string }) {
  const jobberApp = objectValue(config.jobberApp);
  return {
    clientId: stringValue(jobberApp.clientId) ?? env.jobberClientId,
    clientSecret: decryptSecret(stringValue(jobberApp.clientSecret), env.secretsEncryptionKey) ?? env.jobberClientSecret,
    redirectUri: stringValue(jobberApp.redirectUri) ?? env.jobberRedirectUri ?? "http://localhost:4000/connectors/jobber/callback",
  };
}

function prepareConnectorConfigForStorage(connectorKey: string, config: Record<string, unknown>) {
  if (connectorKey === "jobber") return prepareJobberConfigForStorage(config);
  if (connectorKey !== "slack") return config;
  const slackApp = objectValue(config.slackApp);
  if (!Object.keys(slackApp).length) return config;
  return {
    ...config,
    slackApp: {
      ...slackApp,
      clientId: stringValue(slackApp.clientId),
      clientSecret: prepareSecretValue(slackApp.clientSecret),
      redirectUri: stringValue(slackApp.redirectUri),
      signingSecret: prepareSecretValue(slackApp.signingSecret),
    },
  };
}

function prepareJobberConfigForStorage(config: Record<string, unknown>) {
  const jobberApp = objectValue(config.jobberApp);
  if (!Object.keys(jobberApp).length) return config;
  return {
    ...config,
    jobberApp: {
      ...jobberApp,
      clientId: stringValue(jobberApp.clientId),
      clientSecret: prepareSecretValue(jobberApp.clientSecret),
      redirectUri: stringValue(jobberApp.redirectUri),
    },
  };
}

function prepareSecretValue(value: unknown) {
  const text = stringValue(value);
  if (!text || text === "********") return undefined;
  return encryptSecret(text, undefined);
}

function mergeConnectorConfig(current: Record<string, unknown>, next: Record<string, unknown>) {
  const merged: Record<string, unknown> = { ...current, ...next };
  if (objectValue(current.slackApp) && objectValue(next.slackApp)) merged.slackApp = mergeSlackAppConfig(objectValue(current.slackApp), objectValue(next.slackApp));
  if (objectValue(current.jobberApp) && objectValue(next.jobberApp)) merged.jobberApp = mergeSecretAppConfig(objectValue(current.jobberApp), objectValue(next.jobberApp));
  if (objectValue(current.crm) && objectValue(next.crm)) merged.crm = { ...objectValue(current.crm), ...objectValue(next.crm) };
  return merged;
}

function mergeSlackAppConfig(current: Record<string, unknown>, next: Record<string, unknown>) {
  return {
    ...current,
    ...next,
    clientSecret: stringValue(next.clientSecret) && stringValue(next.clientSecret) !== "********" ? next.clientSecret : current.clientSecret,
    signingSecret: stringValue(next.signingSecret) && stringValue(next.signingSecret) !== "********" ? next.signingSecret : current.signingSecret,
  };
}

function mergeSecretAppConfig(current: Record<string, unknown>, next: Record<string, unknown>) {
  return {
    ...current,
    ...next,
    clientSecret: stringValue(next.clientSecret) && stringValue(next.clientSecret) !== "********" ? next.clientSecret : current.clientSecret,
  };
}

function redactSlackConfig(config: Record<string, unknown>) {
  const slackApp = objectValue(config.slackApp);
  if (!Object.keys(slackApp).length) return config;
  return {
    ...config,
    slackApp: {
      ...slackApp,
      clientSecret: stringValue(slackApp.clientSecret) ? "********" : "",
      signingSecret: stringValue(slackApp.signingSecret) ? "********" : "",
    },
  };
}

function redactJobberConfig(config: Record<string, unknown>) {
  const jobberApp = objectValue(config.jobberApp);
  if (!Object.keys(jobberApp).length) return config;
  return {
    ...config,
    jobberApp: {
      ...jobberApp,
      clientSecret: stringValue(jobberApp.clientSecret) ? "********" : "",
    },
  };
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
