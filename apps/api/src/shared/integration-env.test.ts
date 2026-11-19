import assert from "node:assert/strict";
import test from "node:test";
import { loadApiEnv } from "./env.js";
import { loadMcpOAuthConfig } from "./oauth-config.js";

const base = { DATABASE_URL: "postgresql://synthetic:synthetic@localhost/scalyns_test", NODE_ENV: "test" };
test("integration rollout flags and Workspace return URL are actually parsed from installation environment", () => {
  const enabled = loadApiEnv({ ...base, INTEGRATION_RUNTIME_ENABLED: "true", INTEGRATION_HUB_ENABLED: "false", WORKSPACE_PUBLIC_URL: "https://workspace.example.test" });
  assert.equal(enabled.integrationRuntimeEnabled, true); assert.equal(enabled.integrationHubEnabled, false); assert.equal(enabled.workspacePublicUrl, "https://workspace.example.test");
  assert.equal(loadApiEnv(base).integrationRuntimeEnabled, false); assert.equal(loadApiEnv(base).integrationHubEnabled, true);
  assert.throws(() => loadApiEnv({ ...base, INTEGRATION_RUNTIME_ENABLED: "yes" }));
});

const mcpBase = {
  ...base,
  MCP_ENABLED: "true",
  MCP_AUTH_ISSUER: "https://api.example.test/oauth",
  MCP_RESOURCE_URL: "https://mcp.example.test/mcp",
  MCP_API_RESOURCE_URL: "https://api.example.test/api",
  MCP_OAUTH_STORAGE_KEY: "synthetic-mcp-storage-key-32-characters",
  MCP_OAUTH_SIGNING_JWKS: JSON.stringify({ keys: [{ kty: "RSA", kid: "synthetic", alg: "RS256", use: "sig", n: "synthetic", e: "AQAB" }] }),
  MCP_OAUTH_CLIENTS_JSON: "[]",
  MCP_API_CLIENT_ID: "synthetic-adapter",
  MCP_API_CLIENT_SECRET: "synthetic-adapter-secret-32-characters",
};
test("MCP consent can point to an isolated CRM or ERP while Workspace remains the fallback", () => {
  const isolated = loadMcpOAuthConfig({ ...mcpBase, MCP_CONSENT_URL: "https://crm.example.test" });
  assert.equal(isolated?.consentUrl, "https://crm.example.test");
  const workspace = loadMcpOAuthConfig({ ...mcpBase, WORKSPACE_PUBLIC_URL: "https://workspace.example.test" });
  assert.equal(workspace?.consentUrl, "https://workspace.example.test");
  assert.throws(() => loadMcpOAuthConfig(mcpBase), /MCP_CONSENT_URL or WORKSPACE_PUBLIC_URL is required/);
});

test("MCP accepts separately scoped central executor clients", () => {
  const config = loadMcpOAuthConfig({ ...mcpBase, MCP_CONSENT_URL: "https://crm.example.test", MCP_EXECUTOR_CLIENTS_JSON: JSON.stringify([{ client_id: "scalyns-central-executor", client_secret: "synthetic-executor-secret-32-characters" }]) });
  assert.equal(config?.executorClients[0]?.client_id, "scalyns-central-executor");
  assert.throws(() => loadMcpOAuthConfig({ ...mcpBase, MCP_CONSENT_URL: "https://crm.example.test", MCP_EXECUTOR_CLIENTS_JSON: JSON.stringify([{ client_id: "synthetic-adapter", client_secret: "synthetic-executor-secret-32-characters" }]) }), /Invalid OAuth client configuration/);
});
