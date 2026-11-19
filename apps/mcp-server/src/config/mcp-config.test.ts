import assert from "node:assert/strict";
import test from "node:test";
import { loadMcpConfig, validateMcpConfig } from "./mcp-config.js";

const base = {
  MCP_RESOURCE_URL: "https://mcp.example.test/mcp",
  MCP_AUTH_ISSUER: "https://auth.example.test/oauth",
  MCP_API_RESOURCE_URL: "https://api.example.test/api",
  MCP_API_BASE_URL: "https://api.example.test/api",
  MCP_API_CLIENT_ID: "synthetic-adapter",
  MCP_API_CLIENT_SECRET: "synthetic-adapter-secret-32-characters",
  NODE_ENV: "production",
};

test("MCP config accepts the isolated installation shape and preserves optional origins", () => {
  const config = loadMcpConfig({ ...base, MCP_ALLOWED_ORIGINS: "https://chatgpt.com, https://chat.openai.com", MCP_REQUEST_TIMEOUT_MS: "8000", MCP_ALLOWED_SCOPES: "crm.contacts.read,crm.leads.read" });
  assert.equal(config.requestTimeoutMs, 8_000);
  assert.deepEqual(config.allowedOrigins, ["https://chatgpt.com", "https://chat.openai.com"]);
  assert.deepEqual(config.allowedScopes, ["crm.contacts.read", "crm.leads.read"]);
  assert.equal(config.allowLocalHttp, false);
  assert.equal(loadMcpConfig({ ...base, MCP_ALLOWED_SCOPES: "" }).allowedScopes, undefined);
});

test("MCP config rejects unsafe or inconsistent endpoints", () => {
  assert.throws(() => validateMcpConfig({ resourceUrl: base.MCP_RESOURCE_URL, issuer: base.MCP_AUTH_ISSUER, apiResourceUrl: base.MCP_API_RESOURCE_URL, apiBaseUrl: "http://api.example.test", adapterClientId: "synthetic-adapter", adapterClientSecret: base.MCP_API_CLIENT_SECRET }));
  assert.throws(() => validateMcpConfig({ resourceUrl: base.MCP_RESOURCE_URL, issuer: base.MCP_AUTH_ISSUER, apiResourceUrl: base.MCP_RESOURCE_URL, apiBaseUrl: base.MCP_API_BASE_URL, adapterClientId: "synthetic-adapter", adapterClientSecret: base.MCP_API_CLIENT_SECRET }));
  assert.throws(() => validateMcpConfig({ resourceUrl: base.MCP_RESOURCE_URL, issuer: "https://auth.example.test", apiResourceUrl: base.MCP_API_RESOURCE_URL, apiBaseUrl: base.MCP_API_BASE_URL, adapterClientId: "synthetic-adapter", adapterClientSecret: base.MCP_API_CLIENT_SECRET }));
  assert.throws(() => validateMcpConfig({ resourceUrl: base.MCP_RESOURCE_URL, issuer: base.MCP_AUTH_ISSUER, apiResourceUrl: base.MCP_API_RESOURCE_URL, apiBaseUrl: base.MCP_API_BASE_URL, adapterClientId: "synthetic-adapter", adapterClientSecret: "short" }));
});
