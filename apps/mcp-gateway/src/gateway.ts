import { randomUUID } from "node:crypto";
import type { AssistantScope } from "@scalyns/api-contracts";
import type { GatewayConfig } from "./config.js";
import { html, json, oauthError, readForm, redirect, withQuery } from "./http.js";
import { connectPage } from "./oauth/pages.js";
import { exchangeTenantCode, refreshTenantToken, tenantAuthorizationUrl } from "./oauth/upstream.js";
import { DirectMcpExecutor } from "./direct-executor.js";
import { decryptValue, encryptValue, hashToken, pkceChallenge, randomToken } from "./security/crypto.js";
import type { ConnectionRecord, TenantRecord } from "./store/types.js";
import type { GatewayStore } from "./store/types.js";

export type FetchLike = typeof fetch;
export interface GatewayLogger { info(message: string, fields?: Record<string, unknown>): void; error(message: string, fields?: Record<string, unknown>): void }
export interface GatewayDependencies { fetch?: FetchLike; logger?: GatewayLogger }

const defaultLogger: GatewayLogger = { info: (message, fields) => console.info(message, fields ?? ""), error: (message, fields) => console.error(message, fields ?? "") };

export function createGatewayHandler(config: GatewayConfig, store: GatewayStore, dependencies: GatewayDependencies = {}) {
  const fetchImpl = dependencies.fetch ?? fetch;
  const logger = dependencies.logger ?? defaultLogger;
  const resource = new URL(config.resourceUrl);
  const issuer = new URL(config.issuer);
  const oauthPath = issuer.pathname.replace(/\/$/, "") || "/oauth";
  const metadataUrl = `${resource.origin}/.well-known/oauth-protected-resource${resource.pathname === "/" ? "" : resource.pathname}`;
  const authorizationMetadata = authMetadata(config);
  const callbackUri = `${config.issuer.replace(/\/$/, "")}/tenant/callback`;
  const directExecutor = new DirectMcpExecutor(fetchImpl, logger, config.allowLocalHttp);

  function challenge(): string {
    return `Bearer resource_metadata="${metadataUrl}", error="invalid_token", error_description="Reconnect your Scalyns account"`;
  }

  async function fetchHandler(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ status: "ok", service: "scalyns-mcp-gateway" });
    if (request.method === "GET" && url.pathname === "/ready") return ready();
    if (request.method === "GET" && (url.pathname === "/.well-known/oauth-protected-resource" || url.pathname === `/.well-known/oauth-protected-resource${resource.pathname}`)) {
      return json({ resource: config.resourceUrl, authorization_servers: [config.issuer], scopes_supported: config.allowedScopes, bearer_methods_supported: ["header"], resource_name: "Scalyns" }, 200, { "access-control-allow-origin": "*" });
    }
    if (request.method === "GET" && (url.pathname === "/.well-known/oauth-authorization-server" || url.pathname === `/.well-known/oauth-authorization-server${oauthPath}` || url.pathname === "/.well-known/openid-configuration" || url.pathname === `${oauthPath}/.well-known/openid-configuration`)) {
      return json(authorizationMetadata, 200, { "access-control-allow-origin": "*" });
    }
    if (request.method === "GET" && url.pathname === `${oauthPath}/authorize`) return authorizeGet(request, url);
    if (request.method === "POST" && url.pathname === `${oauthPath}/authorize`) return authorizePost(request);
    if (request.method === "GET" && url.pathname === `${oauthPath}/tenant/callback`) return tenantCallback(request, url);
    if (request.method === "POST" && url.pathname === `${oauthPath}/token`) return token(request);
    if (request.method === "POST" && url.pathname === `${oauthPath}/revoke`) return revoke(request);
    if (url.pathname === "/mcp") return proxyMcp(request);
    return json({ error: "not_found" }, 404);
  }

  async function ready(): Promise<Response> {
    try {
      await store.listTenants();
      return json({ status: "ready" });
    } catch {
      return json({ status: "unavailable" }, 503);
    }
  }

  async function authorizeGet(request: Request, url: URL): Promise<Response> {
    const redirectUri = url.searchParams.get("redirect_uri") ?? "";
    try {
      const clientId = requireValue(url.searchParams.get("client_id"), "client_id");
      if (clientId !== config.chatgptClientId) throw new OAuthIssue("invalid_client", "Unknown client");
      if (!config.chatgptRedirectUris.includes(redirectUri)) throw new OAuthIssue("invalid_request", "Redirect URI is not registered");
      const responseType = requireValue(url.searchParams.get("response_type"), "response_type");
      if (responseType !== "code") throw new OAuthIssue("unsupported_response_type", "Only authorization code is supported");
      const resource = requireValue(url.searchParams.get("resource"), "resource");
      if (resource !== config.resourceUrl) throw new OAuthIssue("invalid_target", "Resource must match the Scalyns MCP resource");
      const method = requireValue(url.searchParams.get("code_challenge_method"), "code_challenge_method");
      if (method !== "S256") throw new OAuthIssue("invalid_request", "PKCE S256 is required");
      const challengeValue = requireValue(url.searchParams.get("code_challenge"), "code_challenge");
      if (!/^[A-Za-z0-9_-]{43}$/.test(challengeValue)) throw new OAuthIssue("invalid_request", "Invalid PKCE challenge");
      const scopes = requestedScopes(url.searchParams.get("scope"));
      if (scopes.some((scope) => !config.allowedScopes.includes(scope))) throw new OAuthIssue("invalid_scope", "Requested scope is not enabled");
      const id = randomToken(24);
      await store.createAuthorizationRequest({ id, clientId, redirectUri, scopes, resource, centralState: url.searchParams.get("state"), codeChallenge: challengeValue, expiresAt: new Date(Date.now() + 15 * 60_000) });
      const tenant = await tenantFromCookie(request);
      // A saved tenant is a convenience, not an authorization choice. Always
      // show the selector so a second CRM cannot be silently routed to the
      // tenant selected during an earlier connection.
      return html(connectPage({ requestId: id, tenantCode: tenant?.status === "active" ? tenant.code : undefined, error: tenant && tenant.status !== "active" ? "O workspace salvo não está mais disponível." : undefined }));
    } catch (error) {
      if (error instanceof OAuthIssue) return oauthError(error.code, error.message);
      return oauthError("invalid_request", error instanceof Error ? error.message : "Invalid authorization request");
    }
  }

  async function authorizePost(request: Request): Promise<Response> {
    let form: URLSearchParams;
    try { form = await readForm(request); } catch { return oauthError("invalid_request", "Form body required"); }
    const id = form.get("request") ?? "";
    const tenantCode = (form.get("tenant") ?? "").trim().toLowerCase();
    const authorization = await store.getAuthorizationRequest(id);
    if (!authorization || authorization.status !== "pending" || authorization.expiresAt <= new Date()) return oauthError("invalid_request", "Authorization request expired");
    const tenant = await store.getTenantByCode(tenantCode);
    if (!tenant || tenant.status !== "active") return html(connectPage({ requestId: id, tenantCode, error: "Workspace não encontrado ou desativado." }), 400);
    if (!authorization.scopes.every((scope) => tenant.allowedScopes.includes(scope))) return html(connectPage({ requestId: id, tenantCode, error: "O workspace não permite todos os escopos solicitados." }), 400);
    return beginTenant(tenant, id, authorization.scopes);
  }

  async function beginTenant(tenant: TenantRecord, requestId: string, scopes: readonly AssistantScope[]): Promise<Response> {
    const state = randomToken(24);
    const verifier = randomToken(32);
    const tenantState = state;
    await store.setRequestTenant(requestId, tenant.id, tenantState, encryptValue(verifier, config.storageKey));
    const url = tenantAuthorizationUrl({ tenant, redirectUri: callbackUri, scopes, resource: tenant.mcpUrl, state: tenantState, codeChallenge: pkceChallenge(verifier) });
    return redirect(url, { "set-cookie": cookie("gateway_tenant", tenant.code, config.allowLocalHttp) });
  }

  async function tenantCallback(request: Request, url: URL): Promise<Response> {
    const state = url.searchParams.get("state") ?? "";
    const error = url.searchParams.get("error");
    const authorization = await store.getAuthorizationRequestByTenantState(state);
    if (!authorization || authorization.status !== "tenant" || authorization.expiresAt <= new Date()) return oauthError("invalid_request", "Authorization request expired");
    if (error) return redirect(withQuery(authorization.redirectUri, { error, error_description: "Authorization was not completed", state: authorization.centralState }));
    const code = url.searchParams.get("code");
    if (!code) return redirect(withQuery(authorization.redirectUri, { error: "invalid_request", error_description: "Tenant code missing", state: authorization.centralState }));
    try {
      if (!authorization.tenantId || !authorization.tenantPkceVerifierEncrypted) throw new Error("missing_tenant_context");
      const tenant = await store.getTenantById(authorization.tenantId);
      if (!tenant || tenant.status !== "active") throw new Error("tenant_unavailable");
      const verifier = decryptValue(authorization.tenantPkceVerifierEncrypted, config.storageKey);
      const clientSecret = decryptValue(tenant.clientSecretEncrypted, config.storageKey);
      const token = await exchangeTenantCode({ tenant, clientSecret, code, redirectUri: callbackUri, codeVerifier: verifier, resource: tenant.mcpUrl, fetchImpl });
      const connection = await store.createConnection({
        id: randomUUID(),
        tenantId: tenant.id,
        scopes: authorization.scopes,
        tenantAccessTokenEncrypted: encryptValue(token.accessToken, config.storageKey),
        tenantRefreshTokenEncrypted: token.refreshToken ? encryptValue(token.refreshToken, config.storageKey) : null,
        tenantTokenExpiresAt: token.expiresAt,
      });
      const gatewayCode = randomToken(32);
      await store.authorizeRequest(authorization.id, hashToken(gatewayCode), connection.id);
      return redirect(withQuery(authorization.redirectUri, { code: gatewayCode, state: authorization.centralState }));
    } catch (cause) {
      logger.error("gateway.tenant_callback_failed", { requestId: authorization.id, tenantId: authorization.tenantId, error: cause instanceof Error ? cause.message : "unknown" });
      return redirect(withQuery(authorization.redirectUri, { error: "server_error", error_description: "Could not complete tenant authorization", state: authorization.centralState }));
    }
  }

  async function token(request: Request): Promise<Response> {
    let form: URLSearchParams;
    try { form = await readForm(request); } catch { return oauthError("invalid_request", "Form body required"); }
    const clientId = form.get("client_id") ?? "";
    if (clientId !== config.chatgptClientId) return oauthError("invalid_client", "Unknown client", 401);
    if (form.get("resource") !== config.resourceUrl) return oauthError("invalid_target", "Resource must match the Scalyns MCP resource");
    const grantType = form.get("grant_type");
    if (grantType === "authorization_code") {
      const code = form.get("code") ?? "";
      const redirectUri = form.get("redirect_uri") ?? "";
      const verifier = form.get("code_verifier") ?? "";
      if (!code || !redirectUri || !verifier) return oauthError("invalid_request", "code, redirect_uri and code_verifier are required");
      const authorization = await store.consumeAuthorizationCode(hashToken(code), clientId, redirectUri);
      if (!authorization || !authorization.connectionId) return oauthError("invalid_grant", "Authorization code is invalid or already used");
      if (pkceChallenge(verifier) !== authorization.codeChallenge) return oauthError("invalid_grant", "PKCE verifier does not match");
      const connection = await store.getConnection(authorization.connectionId);
      if (!connection || connection.revokedAt) return oauthError("invalid_grant", "Connection is no longer active");
      return issueTokens(connection, authorization.scopes);
    }
    if (grantType === "refresh_token") {
      const refreshToken = form.get("refresh_token") ?? "";
      if (!refreshToken) return oauthError("invalid_request", "refresh_token is required");
      const record = await store.getTokenByHash(hashToken(refreshToken));
      if (!record || record.kind !== "refresh" || record.revokedAt || record.expiresAt <= new Date()) return oauthError("invalid_grant", "Refresh token is invalid");
      const connection = await store.getConnection(record.connectionId);
      if (!connection || connection.revokedAt) return oauthError("invalid_grant", "Connection is no longer active");
      const tenant = await store.getTenantById(connection.tenantId);
      if (!tenant || tenant.status !== "active") return oauthError("invalid_grant", "Tenant is disabled");
      await store.revokeToken(record.tokenHash);
      return issueTokens(connection, record.scopes);
    }
    return oauthError("unsupported_grant_type", "Only authorization_code and refresh_token are supported");
  }

  async function issueTokens(connection: ConnectionRecord, scopes: readonly AssistantScope[]): Promise<Response> {
    const accessToken = randomToken(32);
    const refreshToken = randomToken(32);
    const accessExpiresAt = new Date(Date.now() + config.accessTokenTtlSeconds * 1000);
    const refreshExpiresAt = new Date(Date.now() + config.refreshTokenTtlSeconds * 1000);
    await store.createToken({ tokenHash: hashToken(accessToken), kind: "access", connectionId: connection.id, scopes: [...scopes], expiresAt: accessExpiresAt });
    await store.createToken({ tokenHash: hashToken(refreshToken), kind: "refresh", connectionId: connection.id, scopes: [...scopes], expiresAt: refreshExpiresAt });
    return json({ access_token: accessToken, token_type: "Bearer", expires_in: config.accessTokenTtlSeconds, refresh_token: refreshToken, scope: scopes.join(" ") });
  }

  async function revoke(request: Request): Promise<Response> {
    let form: URLSearchParams;
    try { form = await readForm(request); } catch { return oauthError("invalid_request", "Form body required"); }
    const value = form.get("token");
    if (!value) return oauthError("invalid_request", "token is required");
    await store.revokeToken(hashToken(value));
    return new Response(null, { status: 200, headers: { "cache-control": "no-store" } });
  }

  async function proxyMcp(request: Request): Promise<Response> {
    const header = request.headers.get("authorization") ?? "";
    if (!header.startsWith("Bearer ")) return unauthorized();
    const rawToken = header.slice(7).trim();
    if (rawToken.length < 20 || rawToken.length > 4096) return unauthorized();
    const record = await store.getTokenByHash(hashToken(rawToken));
    if (!record || record.kind !== "access" || record.revokedAt || record.expiresAt <= new Date()) return unauthorized();
    const connection = await store.getConnection(record.connectionId);
    if (!connection || connection.revokedAt) return unauthorized();
    const tenant = await store.getTenantById(connection.tenantId);
    if (!tenant || tenant.status !== "active") return unauthorized();
    let accessToken: string;
    try {
      accessToken = await tenantAccessToken(tenant, connection);
    } catch (cause) {
      logger.error("gateway.tenant_token_failed", { tenantId: tenant.id, connectionId: connection.id, error: cause instanceof Error ? cause.message : "unknown" });
      return unauthorized();
    }
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 65_536) return json({ error: "request_too_large" }, 413);
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : Buffer.from(await request.arrayBuffer());
    if (body && body.byteLength > 65_536) return json({ error: "request_too_large" }, 413);
    const headers = new Headers();
    for (const name of ["content-type", "accept", "mcp-session-id", "mcp-protocol-version", "mcp-method", "mcp-name", "last-event-id", "x-request-id"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("authorization", `Bearer ${accessToken}`);
    let upstream: Response;
    try {
      upstream = tenant.executionMode === "direct"
        ? await directExecutor.execute(tenant, record.scopes, accessToken, decryptValue(tenant.executorClientSecretEncrypted ?? "", config.storageKey), request.method, headers, body)
        : await fetchImpl(tenant.mcpUrl, { method: request.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(config.requestTimeoutMs) });
    } catch (cause) {
      logger.error("gateway.mcp_execution_failed", { tenantId: tenant.id, connectionId: connection.id, mode: tenant.executionMode, error: cause instanceof Error ? cause.message : "unknown" });
      return json({ error: "mcp_unavailable" }, 503);
    }
    const responseHeaders = new Headers();
    for (const [name, value] of upstream.headers) if (!["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "content-length", "content-encoding"].includes(name.toLowerCase())) responseHeaders.set(name, value);
    if (upstream.status === 401) responseHeaders.set("www-authenticate", challenge());
    responseHeaders.set("cache-control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }

  async function tenantAccessToken(tenant: TenantRecord, connection: ConnectionRecord): Promise<string> {
    if (connection.tenantTokenExpiresAt > new Date(Date.now() + 30_000)) return decryptValue(connection.tenantAccessTokenEncrypted, config.storageKey);
    if (!connection.tenantRefreshTokenEncrypted) throw new Error("tenant_refresh_token_missing");
    const clientSecret = decryptValue(tenant.clientSecretEncrypted, config.storageKey);
    const refreshed = await refreshTenantToken({ tenant, clientSecret, refreshToken: decryptValue(connection.tenantRefreshTokenEncrypted, config.storageKey), resource: tenant.mcpUrl, fetchImpl });
    await store.updateConnectionTenantTokens(connection.id, encryptValue(refreshed.accessToken, config.storageKey), refreshed.refreshToken ? encryptValue(refreshed.refreshToken, config.storageKey) : null, refreshed.expiresAt);
    return refreshed.accessToken;
  }

  async function tenantFromCookie(request: Request): Promise<TenantRecord | undefined> {
    const value = readCookie(request.headers.get("cookie"), "gateway_tenant");
    return value ? store.getTenantByCode(value) : undefined;
  }

  function unauthorized(): Response {
    return json({ error: "invalid_token" }, 401, { "www-authenticate": challenge() });
  }

  return { fetch: fetchHandler, close: () => directExecutor.close() };
}

class OAuthIssue extends Error { constructor(readonly code: string, message: string) { super(message); } }

function requireValue(value: string | null, name: string): string {
  if (!value) throw new OAuthIssue("invalid_request", `${name} is required`);
  return value;
}

function requestedScopes(value: string | null): AssistantScope[] {
  const scopes = [...new Set((value ?? "").split(" ").filter(Boolean))];
  if (!scopes.length) throw new OAuthIssue("invalid_scope", "At least one scope is required");
  return scopes as AssistantScope[];
}

function authMetadata(config: GatewayConfig) {
  return {
    issuer: config.issuer,
    authorization_endpoint: `${config.issuer.replace(/\/$/, "")}/authorize`,
    token_endpoint: `${config.issuer.replace(/\/$/, "")}/token`,
    revocation_endpoint: `${config.issuer.replace(/\/$/, "")}/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: config.allowedScopes,
    client_id_metadata_document_supported: false,
  };
}

function cookie(name: string, value: string, allowLocalHttp: boolean): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${allowLocalHttp ? "" : "; Secure"}`;
}

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return undefined;
}
