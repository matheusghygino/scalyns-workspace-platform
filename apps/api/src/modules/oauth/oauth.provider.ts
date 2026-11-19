import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { users, workspaceOauthGrants, type db } from "@scalyns/db";
import { assistantScopes } from "@scalyns/api-contracts";
import { Provider, errors, type AccessToken, type KoaContextWithOIDC } from "oidc-provider";
import type { ApiEnv } from "../../shared/env.js";
import type { McpOAuthConfig } from "../../shared/oauth-config.js";
import { oauthAdapter } from "./oauth.adapter.js";
import { boundGrant } from "./oauth.grants.js";

export const tokenExchangeGrant = "urn:ietf:params:oauth:grant-type:token-exchange";
const accessTokenType = "urn:ietf:params:oauth:token-type:access_token";
const providers = new WeakMap<ApiEnv, Provider>();
export function oauthProvider(database: typeof db, env: ApiEnv) {
  const config = env.mcpOAuth;
  if (!config) throw new Error("mcp_disabled");
  const cached = providers.get(env); if (cached) return cached;
  const provider = new Provider(config.issuer, {
    adapter: oauthAdapter(database, config.storageKey), jwks: config.jwks,
    clients: [
      ...config.clients.map((client) => ({ ...client, grant_types: ["authorization_code", "refresh_token"], response_types: ["code" as const] })),
      { client_id: config.adapterClientId, client_secret: config.adapterClientSecret, token_endpoint_auth_method: "client_secret_basic", grant_types: [tokenExchangeGrant], response_types: [], redirect_uris: [] },
      ...config.executorClients.map((client) => ({ client_id: client.client_id, client_secret: client.client_secret, token_endpoint_auth_method: "client_secret_basic" as const, grant_types: [tokenExchangeGrant], response_types: [], redirect_uris: [] })),
    ],
    responseTypes: ["code"], scopes: [], clientAuthMethods: ["none", "client_secret_basic", "client_secret_post"],
    pkce: { required: () => true },
    features: { devInteractions: { enabled: false }, userinfo: { enabled: false }, revocation: { enabled: true }, registration: { enabled: false }, resourceIndicators: { enabled: true, getResourceServerInfo(_ctx, resource, client) {
      if (resource !== config.resource || isDelegationClient(client.clientId, config)) throw new errors.InvalidTarget();
      return { scope: assistantScopes.join(" "), audience: config.resource, accessTokenTTL: config.accessTtl, accessTokenFormat: "opaque" };
    } } },
    cookies: { keys: [createHash("sha256").update(`oauth-cookie:${config.storageKey}`).digest("hex")], long: { httpOnly: true, sameSite: "lax", secure: env.nodeEnv === "production" }, short: { httpOnly: true, sameSite: "lax", secure: env.nodeEnv === "production" } },
    interactions: { url: (_ctx, interaction) => `${config.consentUrl.replace(/\/$/, "")}/?page=oauth-consent&request=${encodeURIComponent(interaction.uid)}` },
    async findAccount(_ctx, id) {
      const [user] = await database.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.status, "active"), isNull(users.archivedAt))).limit(1);
      return user ? { accountId: user.id, claims: () => ({ sub: user.id }) } : undefined;
    },
    loadExistingGrant(ctx) {
      // Reuse only the consent just completed in this authorization, never a previous workspace grant.
      const grantId = ctx.oidc.result?.consent?.grantId;
      return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
    },
    issueRefreshToken: (_ctx, client) => !isDelegationClient(client.clientId, config) && Boolean(client.grantTypes?.includes("refresh_token")),
    rotateRefreshToken: true, expiresWithSession: () => false,
    ttl: { AccessToken: config.accessTtl, AuthorizationCode: 60, Interaction: 600, Grant: config.refreshTtl, Session: config.refreshTtl, RefreshToken: (_ctx, token) => Math.max(1, Math.min(config.refreshTtl, (token.iiat ?? Math.floor(Date.now() / 1000)) + config.refreshTtl - Math.floor(Date.now() / 1000))) },
    routes: { authorization: "/authorize", token: "/token", revocation: "/revoke", jwks: "/jwks" },
    discovery: { scopes_supported: [...assistantScopes], authorization_response_iss_parameter_supported: true },
    async extraTokenClaims(ctx, token) {
      const target = ctx.oidc.params?.resource;
      const expected = ctx.oidc.params?.grant_type === tokenExchangeGrant ? config.apiResource : config.resource;
      if (target !== expected) throw new errors.InvalidTarget("resource binding required");
      if (!("grantId" in token) || !token.grantId) throw new errors.InvalidGrant();
      const { grant } = await boundGrant(database, token.grantId);
      if (token.accountId !== grant.userId) throw new errors.InvalidGrant();
      return { workspace_id: grant.workspaceId, membership_id: grant.membershipId, grant_id: grant.id };
    },
    renderError(ctx, out) { ctx.type = "application/json"; ctx.body = { error: out.error, ...(out.state ? { state: out.state } : {}) }; },
  });
  // The mount overwrites forwarded origin headers using the configured issuer, never client input.
  provider.proxy = true;
  provider.registerGrantType<{ subject_token?: string; subject_token_type?: string; requested_token_type?: string; resource?: string; scope?: string }>(tokenExchangeGrant, async (ctx) => {
    const p = ctx.oidc.params;
    if (!isDelegationClient(ctx.oidc.client.clientId, config) || p.resource !== config.apiResource || p.subject_token_type !== accessTokenType || (p.requested_token_type && p.requested_token_type !== accessTokenType) || !p.subject_token) throw new errors.InvalidGrant();
    const original = await readOAuthAccessToken(database, env, p.subject_token, config.resource);
    const scopes = p.scope ? p.scope.split(" ") : [...original.token.scopes];
    if (!scopes.length || scopes.some((scope) => !original.token.scopes.has(scope) || !original.grant.scopes.includes(scope))) throw new errors.InvalidScope("scope escalation denied", scopes.join(" "));
    const delegated = new provider.AccessToken({ client: ctx.oidc.client, accountId: original.grant.userId, grantId: original.token.grantId, gty: tokenExchangeGrant, scope: scopes.join(" ") });
    delegated.setAudience(config.apiResource);
    delegated.exp = Math.min(original.token.exp!, Math.floor(Date.now() / 1000) + 60);
    const accessToken = await delegated.save();
    ctx.body = { access_token: accessToken, issued_token_type: accessTokenType, token_type: "Bearer", expires_in: Math.max(0, delegated.exp - Math.floor(Date.now() / 1000)), scope: delegated.scope };
  }, ["subject_token", "subject_token_type", "requested_token_type", "resource", "scope"]);
  provider.use(async (ctx: KoaContextWithOIDC, next) => {
    if (ctx.path === "/authorize") {
      if (ctx.query.resource !== config.resource) throw new errors.InvalidTarget();
      if (ctx.query.code_challenge_method !== "S256" || typeof ctx.query.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(ctx.query.code_challenge)) throw new errors.InvalidRequest("PKCE S256 required");
    }
    ctx.set("Cache-Control", "no-store");
    await next();
  });
  provider.on("server_error", () => { /* Caller logs an outcome only; provider request objects contain credentials. */ });
  providers.set(env, provider);
  return provider;
}

export function oauthDiscoveryMetadata(env: ApiEnv) {
  const config = env.mcpOAuth;
  if (!config) throw new Error("mcp_disabled");
  return {
    issuer: config.issuer,
    authorization_endpoint: `${config.issuer}/authorize`,
    token_endpoint: `${config.issuer}/token`,
    revocation_endpoint: `${config.issuer}/revoke`,
    jwks_uri: `${config.issuer}/jwks`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token", tokenExchangeGrant],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    scopes_supported: ["openid", ...assistantScopes],
    authorization_response_iss_parameter_supported: true,
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    claims_supported: ["sub", "sid", "auth_time", "iss"],
  };
}

export async function readOAuthAccessToken(database: typeof db, env: ApiEnv, value: string, expectedResource: string) {
  if (value.length < 20 || value.length > 4096) throw new errors.InvalidToken();
  const token = await oauthProvider(database, env).AccessToken.find(value) as AccessToken | undefined;
  if (!token || !token.isValid || token.aud !== expectedResource || !token.exp || token.exp <= Math.floor(Date.now() / 1000)) throw new errors.InvalidToken();
  const result = await boundGrant(database, token.grantId);
  if (token.accountId !== result.grant.userId || [...token.scopes].some((scope) => !result.grant.scopes.includes(scope))) throw new errors.InvalidToken();
  return { token, ...result };
}
export function isDelegationClient(clientId: string, config: McpOAuthConfig): boolean {
  return clientId === config.adapterClientId || config.executorClients.some((client) => client.client_id === clientId);
}
export function authenticateDelegationClient(header: string | undefined, config: McpOAuthConfig): boolean {
  if (!header?.startsWith("Basic ") || header.length > 4096) return false;
  const supplied = Buffer.from(header.slice(6), "base64");
  return [{ clientId: config.adapterClientId, clientSecret: config.adapterClientSecret }, ...config.executorClients.map((client) => ({ clientId: client.client_id, clientSecret: client.client_secret }))]
    .some((client) => {
      const expected = Buffer.from(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`);
      return expected.length === supplied.length && timingSafeEqual(expected, supplied);
    });
}
export async function revokeWorkspaceGrant(database: typeof db, id: string, userId: string) {
  await database.update(workspaceOauthGrants).set({ revokedAt: new Date() }).where(and(eq(workspaceOauthGrants.id, id), eq(workspaceOauthGrants.userId, userId)));
}
