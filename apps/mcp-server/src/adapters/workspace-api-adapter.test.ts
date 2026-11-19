import assert from "node:assert/strict";
import test from "node:test";
import { assistantResultSchema } from "@scalyns/api-contracts";
import type { McpAuthInfo, McpExecutionContext } from "../context/mcp-context.js";
import { RemoteApiError } from "../security/remote-errors.js";
import { HttpWorkspaceApiAdapter } from "./workspace-api-adapter.js";

const config = {
  resourceUrl: "https://mcp.example.test/mcp",
  issuer: "https://auth.example.test/oauth",
  apiResourceUrl: "https://api.example.test/assistant-query",
  apiBaseUrl: "https://api.example.test",
  adapterClientId: "synthetic-adapter",
  adapterClientSecret: "synthetic-adapter-secret-32-characters",
  requestTimeoutMs: 2_000,
};
const auth: McpAuthInfo = {
  token: "external-access-token",
  clientId: "synthetic-client",
  scopes: ["crm.contacts.read", "crm.leads.write"],
  expiresAt: Math.floor(Date.now() / 1000) + 600,
  resource: new URL(config.resourceUrl),
  actorId: "synthetic-actor",
  workspaceId: "synthetic-workspace",
  membershipId: "synthetic-membership",
};
const context: McpExecutionContext = { actorId: auth.actorId, clientId: auth.clientId, scopes: auth.scopes, correlationId: "synthetic-correlation", workspaceId: auth.workspaceId, membershipId: auth.membershipId };
const result = assistantResultSchema.parse({ data: { ok: true }, truncated: false, sources: [] });

test("adapter exchanges the bearer and forwards the delegated token, correlation and query path", async () => {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init: init ?? {} });
    if (String(input).endsWith("/token")) return Response.json({ access_token: "delegated-token", token_type: "Bearer" });
    return Response.json(result);
  };
  const adapter = new HttpWorkspaceApiAdapter(config, fetchImpl as typeof fetch);
  const value = await adapter.query("crm_get_contact", { id: "11111111-1111-4111-8111-111111111111" }, auth, context);
  assert.deepEqual(value, result);
  assert.equal(requests.length, 2);
  assert.equal(requests[0]!.url, `${config.issuer}/token`);
  const exchange = new URLSearchParams(String(requests[0]!.init.body));
  assert.equal(exchange.get("scope"), "crm.contacts.read");
  assert.equal(exchange.get("resource"), config.apiResourceUrl);
  assert.match(requests[1]!.url, /\/assistant-query\/crm_get_contact$/);
  const headers = new Headers(requests[1]!.init.headers);
  assert.equal(headers.get("authorization"), "Bearer delegated-token");
  assert.equal(headers.get("x-request-id"), "synthetic-correlation");
});

test("adapter maps API failures and does not retry writes", async () => {
  let apiCalls = 0;
  const fetchImpl = async (input: string | URL) => {
    if (String(input).endsWith("/token")) return Response.json({ access_token: "delegated-token", token_type: "Bearer" });
    apiCalls += 1;
    return Response.json({ error: "permission_denied" }, { status: 503 });
  };
  const adapter = new HttpWorkspaceApiAdapter(config, fetchImpl as typeof fetch);
  await assert.rejects(() => adapter.command("crm_add_lead_note", { leadId: "11111111-1111-4111-8111-111111111111", body: "synthetic" }, auth, context), (error: unknown) => error instanceof RemoteApiError && error.status === 503);
  assert.equal(apiCalls, 1);
});

test("adapter retries one transient read but not a permission denial", async () => {
  let apiCalls = 0;
  const fetchImpl = async (input: string | URL) => {
    if (String(input).endsWith("/token")) return Response.json({ access_token: "delegated-token", token_type: "Bearer" });
    apiCalls += 1;
    return apiCalls === 1 ? Response.json({ error: "temporary" }, { status: 503 }) : Response.json(result);
  };
  const adapter = new HttpWorkspaceApiAdapter(config, fetchImpl as typeof fetch);
  assert.deepEqual(await adapter.query("crm_list_leads", {}, auth, context), result);
  assert.equal(apiCalls, 2);

  let deniedCalls = 0;
  const deniedFetch = async (input: string | URL) => {
    if (String(input).endsWith("/token")) return Response.json({ access_token: "delegated-token", token_type: "Bearer" });
    deniedCalls += 1;
    return Response.json({ error: "permission_denied" }, { status: 403 });
  };
  const denied = new HttpWorkspaceApiAdapter(config, deniedFetch as typeof fetch);
  await assert.rejects(() => denied.query("crm_list_leads", {}, auth, context), (error: unknown) => error instanceof RemoteApiError && error.code === "permission_denied");
  assert.equal(deniedCalls, 1);
});
