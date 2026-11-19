import assert from "node:assert/strict";
import test from "node:test";
import { createScalynsMcpHandler } from "./server.js";
import type { McpLogEvent } from "./observability/logger.js";

const config = { resourceUrl: "https://mcp.example.test/mcp", issuer: "https://auth.example.test/oauth", apiResourceUrl: "https://api.example.test/assistant-query", apiBaseUrl: "https://api.example.test", adapterClientId: "synthetic-adapter", adapterClientSecret: "synthetic-adapter-secret-only-for-tests" };
test("MCP metadata and unauthenticated challenges expose no CRM data", async () => {
  const handler = createScalynsMcpHandler(config);
  try {
    const response = await handler.fetch(new Request(config.resourceUrl, { method: "POST" }));
    assert.equal(response.status, 401);
    assert.ok(response.headers.get("www-authenticate")?.includes("/.well-known/oauth-protected-resource/mcp"));
    const metadata = await handler.fetch(new Request("https://mcp.example.test/.well-known/oauth-protected-resource/mcp"));
    assert.equal(metadata.status, 200);
    const body = await metadata.json() as Record<string, unknown>; assert.equal(body.resource, config.resourceUrl); assert.deepEqual(body.authorization_servers, [config.issuer]); assert.ok((body.scopes_supported as string[]).includes("crm.leads.write"));
    const denied = await handler.fetch(new Request(config.resourceUrl, { headers: { origin: "https://malicious.example.test" } })); assert.equal(denied.status, 403);
    assert.equal((await handler.fetch(new Request("https://mcp.example.test/health"))).status, 200);
  } finally { await handler.close(); }
});

test("MCP publishes explicit confirmed CRM tools without a union input schema", async () => {
  const handler = createScalynsMcpHandler(config, {
    fetch: (async (input) => {
      if (String(input) === `${config.issuer}/introspect`) return Response.json({ active: true, iss: config.issuer, aud: config.resourceUrl, exp: Math.floor(Date.now() / 1000) + 300, client_id: "synthetic-client", sub: "synthetic-user", scope: "crm.actions.write" });
      throw new Error("unexpected fetch");
    }) as typeof fetch,
  });
  try {
    const response = await handler.fetch(new Request(config.resourceUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${"a".repeat(32)}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-03-26" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }));
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.text();
    const eventData = /^data: (.+)$/m.exec(body)?.[1];
    assert.ok(eventData, body);
    const payload = JSON.parse(eventData) as { result: { tools: Array<{ name: string; inputSchema: Record<string, unknown> }> } };
    const explicit = payload.result.tools.find((tool) => tool.name === "crm_prepare_lead_create");
    assert.ok(explicit);
    assert.equal(explicit.inputSchema.type, "object");
    assert.ok(!("anyOf" in explicit.inputSchema));
    assert.deepEqual(Object.keys(explicit.inputSchema.properties as Record<string, unknown>).sort(), ["idempotencyKey", "input"]);
    const legacy = payload.result.tools.find((tool) => tool.name === "crm_prepare_confirmed_action");
    assert.ok(legacy);
    assert.ok("oneOf" in legacy.inputSchema);
    assert.ok(!("anyOf" in legacy.inputSchema));
  } finally {
    await handler.close();
  }
});
test("MCP readiness probes the issuer and the API", async () => {
  const ready = createScalynsMcpHandler({ ...config, requestTimeoutMs: 2_000 }, { fetch: (async () => new Response("ok")) as typeof fetch });
  const notReady = createScalynsMcpHandler({ ...config, requestTimeoutMs: 2_000 }, { fetch: (async () => { throw new Error("unavailable"); }) as typeof fetch });
  try {
    assert.equal((await ready.fetch(new Request("https://mcp.example.test/ready"))).status, 200);
    assert.equal((await notReady.fetch(new Request("https://mcp.example.test/ready"))).status, 503);
  } finally { await ready.close(); await notReady.close(); }
});
test("MCP rejects insecure production endpoints and shared resource audiences", () => {
  assert.throws(() => createScalynsMcpHandler({ ...config, apiBaseUrl: "http://public.example.test" }));
  assert.throws(() => createScalynsMcpHandler({ ...config, apiResourceUrl: config.resourceUrl }));
});

test("MCP logs a sanitized diagnostic when an authenticated protocol request fails", async () => {
  const events: McpLogEvent[] = [];
  const handler = createScalynsMcpHandler(config, {
    fetch: (async (input) => {
      if (String(input).endsWith("/introspect")) return Response.json({ active: true, iss: config.issuer, aud: config.resourceUrl, exp: Math.floor(Date.now() / 1000) + 300, client_id: "synthetic-client", sub: "synthetic-user", scope: "workspace.memberships.read" });
      throw new Error("unexpected fetch");
    }) as typeof fetch,
    logger: { info: () => {}, error: (event) => events.push(event) },
  });
  try {
    const response = await handler.fetch(new Request(config.resourceUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${"a".repeat(32)}`, "content-type": "text/plain", "mcp-protocol-version": "2025-03-26" },
      body: "secret protocol body",
    }));
    assert.equal(response.status, 415);
    const event = events.find((value) => value.event === "mcp.protocol_error");
    assert.deepEqual(event, {
      event: "mcp.protocol_error", outcome: "error", status: "http_415", httpStatus: 415,
      rpcMethod: "not_applicable", protocolVersion: "2025-03-26", contentType: "other",
      acceptsJson: false, acceptsSse: false, hasSessionId: false, errorCode: -32000,
    });
    assert.doesNotMatch(JSON.stringify(events), /secret|synthetic-user|synthetic-client/i);
  } finally {
    await handler.close();
  }
});
