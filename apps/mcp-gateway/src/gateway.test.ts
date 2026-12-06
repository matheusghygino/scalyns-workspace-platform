import assert from "node:assert/strict";
import test from "node:test";
import { readScopes, type GatewayConfig } from "./config.js";
import { createGatewayHandler } from "./gateway.js";
import { encryptValue, hashToken, pkceChallenge } from "./security/crypto.js";
import { createGatewayServer } from "./server.js";
import { MemoryGatewayStore } from "./store/memory.js";

const storageKey = "synthetic-gateway-storage-key-only-for-tests";

function config(overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  return {
    resourceUrl: "http://127.0.0.1:4020/mcp",
    issuer: "http://127.0.0.1:4020/oauth",
    port: 4020,
    bindHost: "127.0.0.1",
    databaseUrl: "postgresql://synthetic:synthetic@127.0.0.1:5432/gateway",
    storageKey,
    chatgptClientId: "scalyns-chatgpt-private",
    chatgptClientName: "ChatGPT",
    chatgptRedirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
    clients: [
      { clientId: "scalyns-chatgpt-private", clientName: "ChatGPT", redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"], tokenEndpointAuthMethod: "none" },
      { clientId: "n8n-workflows", clientName: "n8n Workflows", redirectUris: ["https://n8n.scalyns.com/rest/oauth2-credential/callback"], tokenEndpointAuthMethod: "client_secret_basic", clientSecret: "synthetic-n8n-client-secret-32-characters" },
      { clientId: "n8n-body", clientName: "n8n Body", redirectUris: ["https://n8n.scalyns.com/rest/oauth2-credential/callback"], tokenEndpointAuthMethod: "client_secret_post", clientSecret: "synthetic-n8n-body-secret-32-characters" },
    ],
    allowedScopes: readScopes,
    tenants: [],
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 2_592_000,
    requestTimeoutMs: 10_000,
    allowLocalHttp: true,
    ...overrides,
  };
}

async function fixture() {
  const store = new MemoryGatewayStore();
  await store.seedTenants([
    { code: "jsm", displayName: "JSM", mcpUrl: "http://127.0.0.1:5001/mcp", issuer: "http://127.0.0.1:5001/oauth", clientId: "gateway-jsm", clientSecretEncrypted: encryptValue("synthetic-tenant-secret-32-characters", storageKey), allowedScopes: ["workspace.memberships.read", "crm.contacts.read"] },
    { code: "fs", displayName: "FS", mcpUrl: "http://127.0.0.1:5002/mcp", issuer: "http://127.0.0.1:5002/oauth", clientId: "gateway-fs", clientSecretEncrypted: encryptValue("synthetic-tenant-secret-32-characters", storageKey), allowedScopes: ["workspace.memberships.read", "crm.contacts.read"] },
  ]);
  let upstreamUrl = "";
  let upstreamAuthorization = "";
  let upstreamHeaders = new Headers();
  let tenantTokenCalls = 0;
  let tenantTokenFailure: { status: number; body?: unknown; retryAfter?: string } | undefined;
  let tenantTokenDelayMs = 0;
  const errors: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "http://127.0.0.1:5001/oauth/token" || url === "http://127.0.0.1:5002/oauth/token") {
      tenantTokenCalls += 1;
      if (tenantTokenDelayMs) await new Promise((resolve) => setTimeout(resolve, tenantTokenDelayMs));
      if (tenantTokenFailure) return Response.json(tenantTokenFailure.body ?? { error: "temporarily_unavailable" }, { status: tenantTokenFailure.status, headers: tenantTokenFailure.retryAfter ? { "retry-after": tenantTokenFailure.retryAfter } : undefined });
      return Response.json({ access_token: "tenant-access-token-with-enough-length", refresh_token: "tenant-refresh-token-with-enough-length", expires_in: 3600, scope: "workspace.memberships.read crm.contacts.read" });
    }
    if (url === "http://127.0.0.1:5001/oauth/introspect" || url === "http://127.0.0.1:5002/oauth/introspect") {
      return Response.json({ active: true, iss: `${url.replace(/\/introspect$/, "")}`, aud: `${url.replace(/\/oauth\/introspect$/, "")}/mcp`, sub: "synthetic-user", client_id: "gateway-jsm", exp: Math.floor(Date.now() / 1000) + 3600, scope: "workspace.memberships.read crm.contacts.read" });
    }
    if (url === "http://127.0.0.1:5001/mcp" || url === "http://127.0.0.1:5002/mcp") {
      upstreamUrl = url;
      upstreamHeaders = new Headers(init?.headers);
      upstreamAuthorization = upstreamHeaders.get("authorization") ?? "";
      return Response.json({ jsonrpc: "2.0", id: 1, result: { tools: [] } });
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  const handler = createGatewayHandler(config(), store, { fetch: fetchImpl, logger: { info: () => undefined, error: (message, fields) => errors.push({ message, fields }) } });
  return {
    store,
    handler,
    upstream: () => ({ url: upstreamUrl, authorization: upstreamAuthorization, headers: upstreamHeaders }),
    tokenCalls: () => tenantTokenCalls,
    errors,
    failTenantToken: (failure: typeof tenantTokenFailure) => { tenantTokenFailure = failure; },
    delayTenantToken: (ms: number) => { tenantTokenDelayMs = ms; },
  };
}

const chatgptClient = { clientId: "scalyns-chatgpt-private", redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect" };
const n8nClient = { clientId: "n8n-workflows", redirectUri: "https://n8n.scalyns.com/rest/oauth2-credential/callback" };
const n8nSecret = "synthetic-n8n-client-secret-32-characters";
const n8nBodyClient = { clientId: "n8n-body", redirectUri: "https://n8n.scalyns.com/rest/oauth2-credential/callback" };
const n8nBodySecret = "synthetic-n8n-body-secret-32-characters";

async function authorizationCode(handler: ReturnType<typeof createGatewayHandler>, tenant = "jsm", verifier = "synthetic-pkce-verifier-with-43-characters-abc", client = chatgptClient) {
  const challenge = pkceChallenge(verifier);
  const authorize = await handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ client_id: client.clientId, redirect_uri: client.redirectUri, response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read crm.contacts.read", state: "synthetic-state", code_challenge_method: "S256", code_challenge: challenge })}`));
  assert.equal(authorize.status, 200);
  const page = await authorize.text();
  const requestId = /name="request" value="([^"]+)"/.exec(page)?.[1];
  assert.ok(requestId);
  const begin = await handler.fetch(new Request("http://127.0.0.1:4020/oauth/authorize", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ request: requestId, tenant }) }));
  assert.equal(begin.status, 303, await begin.clone().text());
  const tenantLocation = new URL(begin.headers.get("location")!);
  assert.equal(tenantLocation.searchParams.get("resource"), `http://127.0.0.1:${tenant === "fs" ? "5002" : "5001"}/mcp`);
  const state = tenantLocation.searchParams.get("state");
  assert.ok(state);
  const callback = await handler.fetch(new Request(`http://127.0.0.1:4020/oauth/tenant/callback?${new URLSearchParams({ state, code: "tenant-code" })}`));
  assert.equal(callback.status, 303, await callback.clone().text());
  const callbackLocation = new URL(callback.headers.get("location")!);
  const code = callbackLocation.searchParams.get("code");
  assert.ok(code);
  return { code, verifier, client };
}

async function completeAuthorization(handler: ReturnType<typeof createGatewayHandler>, tenant = "jsm", verifier = "synthetic-pkce-verifier-with-43-characters-abc") {
  const { code } = await authorizationCode(handler, tenant, verifier);
  const token = await handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: "scalyns-chatgpt-private", code, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", code_verifier: verifier, resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(token.status, 200, await token.clone().text());
  return await token.json() as { access_token: string; refresh_token: string };
}

async function n8nAuthorizationCode(handler: ReturnType<typeof createGatewayHandler>, tenant = "jsm", verifier = "synthetic-pkce-verifier-with-43-characters-abc") {
  return await authorizationCode(handler, tenant, verifier, n8nClient);
}

async function n8nToken(handler: ReturnType<typeof createGatewayHandler>, code: string, verifier: string, client = n8nClient, secret = n8nSecret, mode: "basic" | "body" = "basic") {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: client.redirectUri, code_verifier: verifier, resource: "http://127.0.0.1:4020/mcp" });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (mode === "basic") headers.authorization = `Basic ${Buffer.from(`${client.clientId}:${secret}`).toString("base64")}`;
  else { body.set("client_id", client.clientId); body.set("client_secret", secret); }
  return await handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers, body }));
}

test("gateway publishes protected-resource and authorization metadata", async () => {
  const f = await fixture();
  const protectedResource = await f.handler.fetch(new Request("http://127.0.0.1:4020/.well-known/oauth-protected-resource/mcp"));
  assert.equal(protectedResource.status, 200);
  const resource = await protectedResource.json() as { resource: string; authorization_servers: string[]; scopes_supported: string[] };
  assert.equal(resource.resource, "http://127.0.0.1:4020/mcp");
  assert.deepEqual(resource.authorization_servers, ["http://127.0.0.1:4020/oauth"]);
  assert.ok(resource.scopes_supported.includes("crm.contacts.read"));
  assert.ok(!resource.scopes_supported.includes("crm.leads.write"));
  const discovery = await f.handler.fetch(new Request("http://127.0.0.1:4020/.well-known/oauth-authorization-server/oauth"));
  assert.equal(discovery.status, 200);
  const metadata = await discovery.json() as { authorization_endpoint: string; token_endpoint: string; code_challenge_methods_supported: string[]; token_endpoint_auth_methods_supported: string[] };
  assert.equal(metadata.authorization_endpoint, "http://127.0.0.1:4020/oauth/authorize");
  assert.equal(metadata.token_endpoint, "http://127.0.0.1:4020/oauth/token");
  assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);
  assert.deepEqual(metadata.token_endpoint_auth_methods_supported, ["none", "client_secret_basic", "client_secret_post"]);
  assert.equal((await f.handler.fetch(new Request("http://127.0.0.1:4020/health"))).status, 200);
  assert.equal((await f.handler.fetch(new Request("http://127.0.0.1:4020/ready"))).status, 200);
});

test("gateway Node server serves health and MCP metadata", async () => {
  const store = new MemoryGatewayStore();
  const { server, close } = createGatewayServer(config(), store);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await close();
  }
});

test("gateway keeps a path-prefixed issuer form on the advertised authorization endpoint", async () => {
  const store = new MemoryGatewayStore();
  const handler = createGatewayHandler(config({ issuer: "http://127.0.0.1:4020/prefix/oauth" }), store, { fetch: async () => Response.json({}) });
  const challenge = pkceChallenge("synthetic-pkce-verifier-with-43-characters-abc");
  const response = await handler.fetch(new Request(`http://127.0.0.1:4020/prefix/oauth/authorize?${new URLSearchParams({ client_id: "scalyns-chatgpt-private", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read", state: "synthetic-state", code_challenge_method: "S256", code_challenge: challenge })}`));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /action="\/prefix\/oauth\/authorize"/);
});

test("gateway completes tenant consent and proxies MCP with the tenant token", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const response = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token.access_token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/list",
      "mcp-name": "Scalyns",
    },
    body: "{}",
  }));
  assert.equal(response.status, 200);
  assert.equal(f.upstream().url, "http://127.0.0.1:5001/mcp");
  assert.equal(f.upstream().authorization, "Bearer tenant-access-token-with-enough-length");
  assert.equal(f.upstream().headers.get("mcp-protocol-version"), "2026-07-28");
  assert.equal(f.upstream().headers.get("mcp-method"), "tools/list");
  assert.equal(f.upstream().headers.get("mcp-name"), "Scalyns");
});

test("gateway authorizes and refreshes a confidential n8n client with HTTP Basic", async () => {
  const f = await fixture();
  const { code, verifier } = await n8nAuthorizationCode(f.handler);
  const token = await n8nToken(f.handler, code, verifier);
  assert.equal(token.status, 200, await token.clone().text());
  const tokens = await token.json() as { access_token: string; refresh_token: string };
  const access = await f.store.getTokenByHash(hashToken(tokens.access_token));
  assert.ok(access);
  assert.equal((await f.store.getConnection(access.connectionId))?.clientId, "n8n-workflows");
  const mcp = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}` }, body: "{}" }));
  assert.equal(mcp.status, 200);
  const wrongClient = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: "scalyns-chatgpt-private", refresh_token: tokens.refresh_token, resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(wrongClient.status, 400);
  const refresh = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${n8nClient.clientId}:${n8nSecret}`).toString("base64")}` }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(refresh.status, 200, await refresh.clone().text());
});

test("gateway supports n8n body client credentials and rejects a mismatched auth method", async () => {
  const f = await fixture();
  const basicWithBody = await n8nAuthorizationCode(f.handler);
  const rejected = await n8nToken(f.handler, basicWithBody.code, basicWithBody.verifier, n8nClient, n8nSecret, "body");
  assert.equal(rejected.status, 401);
  assert.equal((await rejected.json() as { error: string }).error, "invalid_client");
  const bodyClient = await authorizationCode(f.handler, "jsm", "synthetic-pkce-verifier-with-43-characters-abc", n8nBodyClient);
  const wrongSecret = await n8nToken(f.handler, bodyClient.code, bodyClient.verifier, n8nBodyClient, "wrong-secret", "body");
  assert.equal(wrongSecret.status, 401);
  const bodyClientAgain = await authorizationCode(f.handler, "jsm", "synthetic-pkce-verifier-with-43-characters-abc", n8nBodyClient);
  const accepted = await n8nToken(f.handler, bodyClientAgain.code, bodyClientAgain.verifier, n8nBodyClient, n8nBodySecret, "body");
  assert.equal(accepted.status, 200, await accepted.clone().text());
});

test("gateway renders the requesting client name and rejects unregistered n8n redirects", async () => {
  const f = await fixture();
  const authorize = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ client_id: n8nClient.clientId, redirect_uri: n8nClient.redirectUri, response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read", code_challenge_method: "S256", code_challenge: pkceChallenge("synthetic-pkce-verifier-with-43-characters-abc") })}`));
  assert.equal(authorize.status, 200);
  assert.match(await authorize.text(), /n8n Workflows/);
  const wrongRedirect = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ client_id: n8nClient.clientId, redirect_uri: "https://n8n.scalyns.com/wrong", response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read", code_challenge_method: "S256", code_challenge: pkceChallenge("synthetic-pkce-verifier-with-43-characters-abc") })}`));
  assert.equal(wrongRedirect.status, 400);
});

test("gateway asks for a tenant on every authorization even when a previous tenant cookie exists", async () => {
  const f = await fixture();
  const authorize = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ client_id: "scalyns-chatgpt-private", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read crm.contacts.read", state: "synthetic-state", code_challenge_method: "S256", code_challenge: pkceChallenge("synthetic-pkce-verifier-with-43-characters-abc") })}`, {
    headers: { cookie: "gateway_tenant=jsm" },
  }));
  assert.equal(authorize.status, 200);
  const page = await authorize.text();
  assert.match(page, /name="tenant"/);
  assert.match(page, /value="jsm"/);
});

test("gateway executes MCP locally for a direct tenant without calling a tenant MCP endpoint", async () => {
  const f = await fixture();
  await f.store.seedTenants([{
    code: "jsm",
    displayName: "JSM",
    mcpUrl: "http://127.0.0.1:5001/mcp",
    issuer: "http://127.0.0.1:5001/oauth",
    clientId: "gateway-jsm",
    clientSecretEncrypted: encryptValue("synthetic-tenant-secret-32-characters", storageKey),
    allowedScopes: ["workspace.memberships.read", "crm.contacts.read"],
    executionMode: "direct",
    apiBaseUrl: "http://127.0.0.1:5001",
    apiResourceUrl: "http://127.0.0.1:5001/assistant-query",
    executorClientId: "scalyns-central-executor",
    executorClientSecretEncrypted: encryptValue("synthetic-executor-secret-32-characters", storageKey),
  }]);
  const token = await completeAuthorization(f.handler);
  const response = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-03-26" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  }));
  assert.equal(response.status, 200, `${await response.clone().text()} ${JSON.stringify(f.errors)}`);
  const payload = await response.text();
  assert.match(payload, /"tools"/);
  assert.equal(f.upstream().url, "");
});

test("gateway rejects unknown clients, bad redirects, bad PKCE and bad resources", async () => {
  const f = await fixture();
  const valid = new URLSearchParams({ client_id: "scalyns-chatgpt-private", redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", response_type: "code", resource: "http://127.0.0.1:4020/mcp", scope: "workspace.memberships.read", code_challenge_method: "S256", code_challenge: "a".repeat(43) });
  const unknown = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(valid), client_id: "unknown" })}`));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json() as { error: string }).error, "invalid_client");
  const redirect = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(valid), redirect_uri: "https://chatgpt.com/wrong" })}`));
  assert.equal(redirect.status, 400);
  const pkce = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(valid), code_challenge_method: "plain" })}`));
  assert.equal(pkce.status, 400);
  const resource = await f.handler.fetch(new Request(`http://127.0.0.1:4020/oauth/authorize?${new URLSearchParams({ ...Object.fromEntries(valid), resource: "http://127.0.0.1:4020/other" })}`));
  assert.equal(resource.status, 400);
  assert.equal((await resource.json() as { error: string }).error, "invalid_target");
});

test("gateway rejects bad PKCE verifier and missing resource at token exchange", async () => {
  const f = await fixture();
  const wrongVerifier = await authorizationCode(f.handler);
  const wrong = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: "scalyns-chatgpt-private", code: wrongVerifier.code, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", code_verifier: "wrong-verifier", resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(wrong.status, 400);
  const missingResource = await authorizationCode(f.handler);
  const missing = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: "scalyns-chatgpt-private", code: missingResource.code, redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect", code_verifier: missingResource.verifier }) }));
  assert.equal(missing.status, 400);
  const token = await completeAuthorization(f.handler);
  const refresh = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: "scalyns-chatgpt-private", refresh_token: token.refresh_token, resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(refresh.status, 200);
  const rotated = await refresh.json() as { refresh_token: string };
  assert.notEqual(rotated.refresh_token, token.refresh_token);
  const replay = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: "scalyns-chatgpt-private", refresh_token: token.refresh_token, resource: "http://127.0.0.1:4020/mcp" }) }));
  assert.equal(replay.status, 400);
});

test("gateway refreshes an expired tenant token before proxying", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const access = await f.store.getTokenByHash(hashToken(token.access_token));
  assert.ok(access);
  const connection = await f.store.getConnection(access!.connectionId);
  assert.ok(connection);
  await f.store.updateConnectionTenantTokens(connection!.id, encryptValue("expired-tenant-access-token", storageKey), connection!.tenantRefreshTokenEncrypted, new Date(Date.now() - 1_000));
  const before = f.tokenCalls();
  const response = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(response.status, 200);
  assert.equal(f.tokenCalls(), before + 1);
  assert.equal(f.upstream().authorization, "Bearer tenant-access-token-with-enough-length");
});

test("gateway serializes tenant refresh and reuses the refreshed token", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const access = await f.store.getTokenByHash(hashToken(token.access_token));
  const connection = await f.store.getConnection(access!.connectionId);
  await f.store.updateConnectionTenantTokens(connection!.id, encryptValue("expired-tenant-access-token", storageKey), connection!.tenantRefreshTokenEncrypted, new Date(Date.now() - 1_000));
  f.delayTenantToken(50);
  const before = f.tokenCalls();
  const responses = await Promise.all([1, 2].map(() => f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }))));
  assert.deepEqual(responses.map((response) => response.status), [200, 200]);
  assert.equal(f.tokenCalls(), before + 1);
});

test("gateway separates transient tenant failure from a rejected refresh grant", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const access = await f.store.getTokenByHash(hashToken(token.access_token));
  const connection = await f.store.getConnection(access!.connectionId);
  await f.store.updateConnectionTenantTokens(connection!.id, encryptValue("expired-tenant-access-token", storageKey), connection!.tenantRefreshTokenEncrypted, new Date(Date.now() - 1_000));
  f.failTenantToken({ status: 503, body: { error: "temporarily_unavailable" }, retryAfter: "7" });
  const transient = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(transient.status, 503);
  assert.equal(transient.headers.get("retry-after"), "7");
  assert.equal(transient.headers.get("www-authenticate"), null);
  f.failTenantToken({ status: 400, body: { error: "invalid_grant" } });
  const expired = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(expired.status, 401);
  assert.match(expired.headers.get("www-authenticate") ?? "", /Reconnect/);
});

test("gateway rotates a refresh token only once under concurrent redemption", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const refresh = () => f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "refresh_token", client_id: "scalyns-chatgpt-private", refresh_token: token.refresh_token, resource: "http://127.0.0.1:4020/mcp" }) }));
  const responses = await Promise.all([refresh(), refresh()]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400]);
});

test("gateway maps a connection to one tenant and rejects a disabled tenant", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler, "fs");
  const response = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(response.status, 200);
  assert.equal(f.upstream().url, "http://127.0.0.1:5002/mcp");
  const tenants = await f.store.listTenants();
  const fs = tenants.find((tenant) => tenant.code === "fs")!;
  await f.store.disableTenant(fs.id);
  const denied = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(denied.status, 401);
});

test("gateway refuses access without a token and revokes access tokens", async () => {
  const f = await fixture();
  const token = await completeAuthorization(f.handler);
  const missing = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", body: "{}" }));
  assert.equal(missing.status, 401);
  const revoke = await f.handler.fetch(new Request("http://127.0.0.1:4020/oauth/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: token.access_token }) }));
  assert.equal(revoke.status, 200);
  const denied = await f.handler.fetch(new Request("http://127.0.0.1:4020/mcp", { method: "POST", headers: { authorization: `Bearer ${token.access_token}` }, body: "{}" }));
  assert.equal(denied.status, 401);
});
