import assert from "node:assert/strict";
import test from "node:test";
import { loadGatewayConfig, readScopes } from "./config.js";

const baseEnv = {
  NODE_ENV: "production",
  GATEWAY_DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:5432/gateway",
  GATEWAY_RESOURCE_URL: "https://mcp.scalyns.cloud/mcp",
  GATEWAY_AUTH_ISSUER: "https://auth.scalyns.cloud/oauth",
  GATEWAY_STORAGE_KEY: "synthetic-gateway-storage-key-32-characters",
  GATEWAY_CHATGPT_CLIENT_ID: "scalyns-chatgpt-private",
  GATEWAY_CHATGPT_REDIRECT_URIS: "https://chatgpt.com/connector_platform_oauth_redirect",
  GATEWAY_TENANTS_JSON: JSON.stringify([{ code: "jsm", display_name: "JSM", mcp_url: "https://mcp.jsm.example/mcp", issuer: "https://crm.jsm.example/oauth", client_id: "gateway-jsm", client_secret: "synthetic-tenant-client-secret-32-chars", allowed_scopes: ["workspace.memberships.read", "crm.contacts.read"] }]),
};

test("gateway config admits the public read-only app and one tenant", () => {
  const config = loadGatewayConfig(baseEnv);
  assert.equal(config.chatgptClientId, "scalyns-chatgpt-private");
  assert.deepEqual(config.chatgptRedirectUris, ["https://chatgpt.com/connector_platform_oauth_redirect"]);
  assert.deepEqual(config.allowedScopes, readScopes);
  assert.equal(config.tenants[0]!.code, "jsm");
  assert.equal(config.tenants[0]!.clientSecret, "synthetic-tenant-client-secret-32-chars");
});

test("gateway config rejects insecure or malformed tenant and client settings", () => {
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_AUTH_ISSUER: "https://auth.scalyns.cloud" }));
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_CHATGPT_REDIRECT_URIS: "" }));
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([{ code: "JSM", display_name: "JSM", mcp_url: "https://mcp.jsm.example/mcp", issuer: "https://crm.jsm.example/oauth", client_id: "gateway-jsm", client_secret: "synthetic-tenant-client-secret-32-chars" }]) }));
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_ALLOWED_SCOPES: "crm.leads.write" }));
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([{ code: "jsm", display_name: "JSM", mcp_url: "https://mcp.jsm.example/mcp", issuer: "https://crm.jsm.example/oauth", client_id: "gateway-jsm", client_secret: "synthetic-tenant-client-secret-32-chars", allowed_scopes: ["crm.leads.write"] }]) }));
});

test("gateway admits confirmed CRM actions only when enabled for both the gateway and tenant", () => {
  const scopes = "workspace.memberships.read,crm.actions.write";
  const tenant = { code: "jsm", display_name: "JSM", mcp_url: "https://mcp.jsm.example/mcp", issuer: "https://crm.jsm.example/oauth", client_id: "gateway-jsm", client_secret: "synthetic-tenant-client-secret-32-chars", allowed_scopes: ["workspace.memberships.read", "crm.actions.write"] };
  const config = loadGatewayConfig({ ...baseEnv, GATEWAY_ALLOWED_SCOPES: scopes, GATEWAY_TENANTS_JSON: JSON.stringify([tenant]) });
  assert.ok(config.allowedScopes.includes("crm.actions.write"));
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([tenant]) }));
});

test("gateway config validates local HTTP only outside production", () => {
  const local = { ...baseEnv, NODE_ENV: "test", GATEWAY_RESOURCE_URL: "http://127.0.0.1:4020/mcp", GATEWAY_AUTH_ISSUER: "http://127.0.0.1:4020/oauth" };
  assert.doesNotThrow(() => loadGatewayConfig(local));
  assert.throws(() => loadGatewayConfig({ ...local, NODE_ENV: "production" }));
  const config = loadGatewayConfig(local);
  assert.equal(config.allowLocalHttp, true);
});

test("gateway requires tenant API and executor settings for direct execution", () => {
  const direct = {
    code: "jsm",
    display_name: "JSM",
    mcp_url: "https://mcp.scalyns.cloud/mcp",
    issuer: "https://crm.jsm.example/oauth",
    client_id: "gateway-jsm",
    client_secret: "synthetic-tenant-client-secret-32-chars",
    execution_mode: "direct",
    api_base_url: "https://crm.jsm.example",
    api_resource_url: "https://crm.jsm.example/assistant-query",
    executor_client_id: "scalyns-central-executor",
    executor_client_secret: "synthetic-executor-client-secret-32-chars",
  };
  assert.equal(loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([direct]) }).tenants[0]!.executionMode, "direct");
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([{ ...direct, executor_client_secret: undefined }]) }), /direct execution configuration is incomplete/);
  assert.throws(() => loadGatewayConfig({ ...baseEnv, GATEWAY_TENANTS_JSON: JSON.stringify([{ ...direct, api_resource_url: "https://mcp.scalyns.cloud/mcp" }]) }), /MCP and API resources must differ/);
});
