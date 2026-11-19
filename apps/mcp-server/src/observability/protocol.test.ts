import assert from "node:assert/strict";
import test from "node:test";
import { logMcpProtocolFailure } from "./protocol.js";
import type { McpLogEvent } from "./logger.js";

test("protocol failure logs safe request metadata without credentials or payloads", async () => {
  const events: McpLogEvent[] = [];
  const request = new Request("https://mcp.example.test/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      authorization: "Bearer secret-access-token-must-never-be-logged",
      "content-type": "application/json; charset=utf-8",
      "mcp-protocol-version": "2025-03-26",
      "mcp-session-id": "secret-session-id-must-never-be-logged",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { privateValue: "must-not-be-logged" } }),
  });
  const response = Response.json({ jsonrpc: "2.0", error: { code: -32600, message: "must-not-be-logged" }, id: 1 }, { status: 400 });

  await logMcpProtocolFailure({ info: () => {}, error: (event) => events.push(event) }, request, response);

  assert.deepEqual(events, [{
    event: "mcp.protocol_error", outcome: "error", status: "http_400", httpStatus: 400,
    rpcMethod: "tools/list", protocolVersion: "2025-03-26", contentType: "application/json",
    acceptsJson: true, acceptsSse: true, hasSessionId: true, errorCode: -32600,
  }]);
  assert.doesNotMatch(JSON.stringify(events), /secret|privateValue|must-not-be-logged/i);
});

test("protocol failure normalizes untrusted metadata", async () => {
  const events: McpLogEvent[] = [];
  const request = new Request("https://mcp.example.test/mcp", {
    method: "POST",
    headers: { "content-type": "text/plain", "mcp-protocol-version": "Bearer should-not-appear" },
    body: "sensitive request body",
  });

  await logMcpProtocolFailure({ info: () => {}, error: (event) => events.push(event) }, request, new Response("sensitive error body", { status: 400 }));

  assert.deepEqual(events, [{
    event: "mcp.protocol_error", outcome: "error", status: "http_400", httpStatus: 400,
    rpcMethod: "not_applicable", protocolVersion: "invalid", contentType: "other",
    acceptsJson: false, acceptsSse: false, hasSessionId: false,
  }]);
  assert.doesNotMatch(JSON.stringify(events), /Bearer|sensitive/i);
});
