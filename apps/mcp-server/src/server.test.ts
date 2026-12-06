import assert from "node:assert/strict";
import test from "node:test";
import { assistantContractDescriptor } from "@scalyns/api-contracts";
import { createScalynsMcpHandler } from "./server.js";
import { mcpContractInfo } from "./contract.js";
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
test("MCP readiness probes the issuer and the API contract", async () => {
  const contractResponse = {
    version: "fixture-api",
    contractVersion: mcpContractInfo.contractVersion,
    catalogHash: mcpContractInfo.catalogHash,
    toolNames: assistantContractDescriptor.tools,
  };
  const ready = createScalynsMcpHandler({ ...config, requestTimeoutMs: 2_000 }, { fetch: (async (input) => String(input).endsWith("/assistant-contract") ? Response.json(contractResponse) : new Response("ok")) as typeof fetch });
  const notReady = createScalynsMcpHandler({ ...config, requestTimeoutMs: 2_000 }, { fetch: (async () => { throw new Error("unavailable"); }) as typeof fetch });
  try {
    assert.equal((await ready.fetch(new Request("https://mcp.example.test/ready"))).status, 200);
    assert.equal((await notReady.fetch(new Request("https://mcp.example.test/ready"))).status, 503);
  } finally { await ready.close(); await notReady.close(); }
});
test("MCP returns structured input and upstream compatibility errors", async () => {
  const toolName = "crm_prepare_reconciliation_contact_only_reclassify";
  const validArguments = { idempotencyKey: "b720e1d8-3a43-4bd7-9f08-9d9b6a63a111", input: { caseIds: ["43804ea3-a183-4522-a397-99204be13366"], limit: 1, createContacts: false, reason: "Historical case with no commercial evidence in recorded proposal." } };
  let upstreamStatus = 200;
  const handler = createScalynsMcpHandler(config, {
    fetch: (async (input) => {
      const url = String(input);
      if (url.endsWith("/introspect")) return Response.json({ active: true, iss: config.issuer, aud: config.resourceUrl, exp: Math.floor(Date.now() / 1000) + 300, client_id: "synthetic-client", sub: "synthetic-user", scope: "crm.actions.write" });
      if (url.endsWith("/token")) return Response.json({ access_token: "delegated-fixture", token_type: "Bearer" });
      if (url.includes("/assistant-contract")) return Response.json({ version: "fixture-api", contractVersion: mcpContractInfo.contractVersion, catalogHash: mcpContractInfo.catalogHash, toolNames: assistantContractDescriptor.tools });
      if (url.includes(`/assistant-command/${toolName}`)) {
        return upstreamStatus === 400
          ? Response.json({ error: "bad_request", message: "unknown_tool" }, { status: 400 })
          : Response.json({ data: { action: { status: "pending" } }, truncated: false, sources: [] });
      }
      throw new Error(`unexpected_fetch:${url}`);
    }) as typeof fetch,
  });
  const call = async (args: unknown) => {
    const response = await handler.fetch(new Request(config.resourceUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${"a".repeat(32)}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-03-26" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: args } }),
    }));
    const body = await response.text();
    return JSON.parse(/^data: (.+)$/m.exec(body)?.[1] ?? body);
  };
  try {
    const invalid = await call({ ...validArguments, input: { ...validArguments.input, caseIds: "not-an-array" } });
    const invalidPayload = JSON.parse(invalid.result.content[0].text);
    assert.equal(invalidPayload.error, "invalid_tool_input");
    assert.equal(invalidPayload.tool, toolName);
    assert.ok(invalidPayload.requestId);
    assert.equal(invalidPayload.details[0].path, "input.caseIds");
    upstreamStatus = 400;
    const unsupported = await call(validArguments);
    const unsupportedPayload = JSON.parse(unsupported.result.content[0].text);
    assert.equal(unsupportedPayload.error, "unsupported_tool");
    assert.equal(unsupportedPayload.tool, toolName);
    assert.match(unsupportedPayload.hint, /compatible API version/);
  } finally {
    await handler.close();
  }
});
test("MCP accepts n8n-sized tool inputs above the previous 16 KB request limit", async () => {
  const toolName = "crm_prepare_email_campaign_draft";
  const id = "43804ea3-a183-4522-a397-99204be13366";
  const argumentsValue = {
    idempotencyKey: "b720e1d8-3a43-4bd7-9f08-9d9b6a63a111",
    input: {
      emailAccountId: id,
      templateId: id,
      name: "Synthetic campaign",
      subject: "Synthetic subject",
      segmentConfig: { contactIds: Array.from({ length: 500 }, () => id), leadIds: Array.from({ length: 500 }, () => id) },
    },
  };
  const requestBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: argumentsValue } });
  assert.ok(Buffer.byteLength(requestBody) > 16_384);
  const handler = createScalynsMcpHandler(config, {
    fetch: (async (input) => {
      const url = String(input);
      if (url.endsWith("/introspect")) return Response.json({ active: true, iss: config.issuer, aud: config.resourceUrl, exp: Math.floor(Date.now() / 1000) + 300, client_id: "synthetic-client", sub: "synthetic-user", scope: "crm.actions.write" });
      if (url.endsWith("/token")) return Response.json({ access_token: "delegated-fixture", token_type: "Bearer" });
      if (url.includes(`/assistant-command/${toolName}`)) return Response.json({ data: { action: { status: "pending" } }, truncated: false, sources: [] });
      throw new Error(`unexpected_fetch:${url}`);
    }) as typeof fetch,
  });
  try {
    const response = await handler.fetch(new Request(config.resourceUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${"a".repeat(32)}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
      body: requestBody,
    }));
    assert.notEqual(response.status, 413);
    assert.equal(response.status, 200, await response.clone().text());
  } finally {
    await handler.close();
  }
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
