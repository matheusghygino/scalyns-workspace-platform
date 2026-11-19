import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { assistantScopes } from "@scalyns/api-contracts";
import { assistantFixture } from "./assistant.test-support.js";

export async function oauthFixture() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const f = await assistantFixture({ mcpOAuth: {
    issuer: "http://127.0.0.1:1/oauth", resource: "http://127.0.0.1:1/mcp", apiResource: "http://127.0.0.1:1/assistant-query", consentUrl: "http://localhost:3000",
    storageKey: "synthetic-oauth-storage-key-only-for-tests", jwks: { keys: [{ ...privateKey.export({ format: "jwk" }), kid: "synthetic-local-key", alg: "RS256", use: "sig" }] },
    clients: [{ client_id: "synthetic-public-client", client_name: "Synthetic MCP host", redirect_uris: ["http://127.0.0.1:1/client-callback"], token_endpoint_auth_method: "none" }],
    executorClients: [],
    adapterClientId: "synthetic-mcp-adapter", adapterClientSecret: "synthetic-adapter-client-secret-only-for-tests", accessTtl: 600, refreshTtl: 3600,
  } });
  const config = f.env.mcpOAuth!;
  config.issuer = `${f.base}/oauth`; config.resource = `${f.base}/mcp`; config.apiResource = `${f.base}/assistant-query`;
  config.clients[0]!.redirect_uris = [`${f.base}/client-callback`];
  type Client = Awaited<ReturnType<typeof f.login>>;
  async function browser(client: Client, path: string, method = "GET", body?: unknown) {
    const response = await f.request(client, path, method, body);
    const jar = new Map(client.cookie.split("; ").map((value) => { const index = value.indexOf("="); return [value.slice(0, index), value.slice(index + 1)]; }));
    for (const cookie of response.headers.getSetCookie()) { const value = cookie.split(";")[0]!; const index = value.indexOf("="); jar.set(value.slice(0, index), value.slice(index + 1)); }
    client.cookie = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
    return response;
  }
  async function authorization(client: Client, scopes: readonly string[] = ["crm.contacts.read"], workspaceId = client.workspaceId) {
    const verifier = randomBytes(32).toString("base64url");
    const params = new URLSearchParams({ client_id: config.clients[0]!.client_id, redirect_uri: config.clients[0]!.redirect_uris[0]!, response_type: "code", resource: config.resource, scope: scopes.join(" "), state: "synthetic-correlation-state", code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") });
    const response = await browser(client, `/oauth/authorize?${params}`);
    assert.equal(response.status, 303, await response.clone().text());
    const location = new URL(response.headers.get("location")!);
    const uid = location.searchParams.get("request")!; assert.ok(uid);
    const details = await browser(client, `/oauth/interaction/${uid}`); assert.equal(details.status, 200, await details.clone().text());
    const consent = await browser(client, `/oauth/interaction/${uid}/consent`, "POST", { workspaceId, approve: true });
    assert.equal(consent.status, 200, await consent.clone().text());
    const resume = new URL((await consent.json() as { redirectUrl: string }).redirectUrl);
    const complete = await browser(client, `${resume.pathname}${resume.search}`);
    assert.ok([302, 303].includes(complete.status), `${resume.pathname}: ${await complete.clone().text()}`);
    const callback = new URL(complete.headers.get("location")!);
    assert.equal(callback.searchParams.get("state"), "synthetic-correlation-state");
    assert.equal(callback.searchParams.get("iss"), config.issuer);
    assert.ok(callback.searchParams.get("code"), callback.toString());
    return { code: callback.searchParams.get("code")!, verifier, clientId: config.clients[0]!.client_id, redirectUri: config.clients[0]!.redirect_uris[0]! };
  }
  async function token(values: Record<string, string>, adapter = false) {
    return fetch(`${f.base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(adapter ? { authorization: `Basic ${Buffer.from(`${config.adapterClientId}:${config.adapterClientSecret}`).toString("base64")}` } : {}) }, body: new URLSearchParams(values), redirect: "manual", signal: AbortSignal.timeout(20_000) });
  }
  async function connect(client: Client, scopes: readonly string[] = assistantScopes.filter((scope) => scope === "workspace.memberships.read" || (scope.startsWith("crm.") && scope.endsWith(".read")))) {
    const code = await authorization(client, scopes);
    const response = await token({ grant_type: "authorization_code", code: code.code, code_verifier: code.verifier, client_id: code.clientId, redirect_uri: code.redirectUri, resource: config.resource });
    assert.equal(response.status, 200, await response.clone().text());
    return await response.json() as { access_token: string; refresh_token: string; expires_in: number; scope: string };
  }
  async function introspect(value: string) {
    return fetch(`${f.base}/oauth/introspect`, { method: "POST", headers: { authorization: `Basic ${Buffer.from(`${config.adapterClientId}:${config.adapterClientSecret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: value }) });
  }
  return { ...f, config, browser, authorization, token, connect, introspect };
}
