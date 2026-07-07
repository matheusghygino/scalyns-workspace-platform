import type { db } from "@scalyns/db";
import { connectorConfigs, oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { notFound, badRequest } from "../../shared/http/errors.js";
import { findConnector } from "./connector.registry.js";

export async function listConnectorConfigs(database: typeof db, workspaceId: string) {
  return database
    .select()
    .from(connectorConfigs)
    .where(eq(connectorConfigs.workspaceId, workspaceId))
    .orderBy(desc(connectorConfigs.createdAt));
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
      config: input.config,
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
      config: input.config ?? config.config,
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
  env: { googleClientId?: string; googleRedirectUri?: string; metaAppId?: string; metaRedirectUri?: string },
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

  throw badRequest("oauth_not_supported_for_connector");
}

export async function handleOAuthCallback(
  database: typeof db,
  provider: string,
  code: string,
  state: string,
  env: { googleClientId?: string; googleClientSecret?: string; googleRedirectUri?: string; metaAppId?: string; metaAppSecret?: string; metaRedirectUri?: string },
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

  return { status: "connected", workspaceId: parsed.workspaceId };
}
