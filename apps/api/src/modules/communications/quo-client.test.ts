import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { quoRequest, QuoRequestError, safeQuoDiagnostics, verifyQuoWebhookSignature } from "./quo-client.js";

test("Quo diagnostics preserve actionable upstream fields and redact echoed credentials and personal data", async (context) => {
  const key = "synthetic-api-secret-for-quo";
  const logged: unknown[] = [];
  context.mock.method(globalThis, "fetch", async () => Response.json({ code: "0801400", title: "Invalid Custom Field Item", trace: "trace-test-123",
    message: `Invalid contact for +15005550007, client@example.test; apiKey=${key}`,
    errors: [{ path: "defaultFields.phoneNumbers.0.value", message: `Bad value +15005550007 ${key}`, value: "private-raw-value", schema: { private: true } }],
    private: "not-public-provider-data",
  }, { status: 400 }));
  await assert.rejects(quoRequest(key, "/v1/contacts?maxResults=50&pageToken=private-cursor", {}, { correlationId: "synthetic-correlation", logger: { info() {}, error: (message, details) => logged.push({ message, details }) } }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError);
    assert.equal(error.message, "quo_request_failed"); assert.equal(error.status, 400);
    assert.equal(error.diagnostic.endpoint, "/v1/contacts"); assert.equal(error.diagnostic.upstreamStatus, 400);
    assert.equal(error.diagnostic.providerCode, "0801400"); assert.equal(error.diagnostic.trace, "trace-test-123");
    assert.equal(error.diagnostic.fields?.[0]?.path, "defaultFields.phoneNumbers.0.value");
    const exposed = JSON.stringify({ details: error.details, logged });
    for (const secret of [key, "+15005550007", "client@example.test", "private-cursor", "private-raw-value", "not-public-provider-data"]) assert.ok(!exposed.includes(secret), secret);
    assert.ok(exposed.includes("Invalid Custom Field Item")); assert.ok(exposed.includes("synthetic-correlation"));
    return true;
  });
});

test("Quo nested errors, rate limits, malformed responses and network timeouts remain distinct", async (context) => {
  const logger = { info() {}, error() {} };
  context.mock.method(globalThis, "fetch", async () => Response.json({ error: { message: "This key cannot read contacts", key: "Unauthorized", trace: "trace-nested" } }, { status: 401 }));
  await assert.rejects(quoRequest("synthetic-key", "/v1/contacts", {}, { logger }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError); assert.equal(error.diagnostic.providerMessage, "This key cannot read contacts"); assert.equal(error.diagnostic.trace, "trace-nested"); assert.equal(error.message, "quo_authentication_failed"); return true;
  });
  context.mock.method(globalThis, "fetch", async () => Response.json({ message: "Too many requests" }, { status: 429, headers: { "retry-after": "120" } }));
  await assert.rejects(quoRequest("synthetic-key", "/v1/contacts", {}, { logger }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError); assert.equal(error.status, 429); assert.equal(error.retryAfterMs, 120_000); assert.equal(error.diagnostic.retryable, true); return true;
  });
  context.mock.method(globalThis, "fetch", async () => Response.json({ data: {} }));
  await assert.rejects(quoRequest("synthetic-key", "/v1/contacts", {}, { logger }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError); assert.equal(error.message, "quo_contacts_response_invalid"); assert.equal(error.diagnostic.upstreamStatus, 200); return true;
  });
  context.mock.method(globalThis, "fetch", async () => { throw new DOMException("private-network-error", "TimeoutError"); });
  await assert.rejects(quoRequest("synthetic-key", "/v1/messages", {}, { logger }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError); assert.equal(error.message, "quo_request_timeout"); assert.equal(error.diagnostic.upstreamStatus, null); assert.equal(error.diagnostic.retryable, true); assert.ok(!JSON.stringify(error.details).includes("private-network-error")); return true;
  });
});

test("persisted diagnostics are allowlisted before returning execution history", () => {
  const diagnostics = safeQuoDiagnostics([{ provider: "quo", endpoint: "/v1/contacts", method: "GET", code: "quo_request_failed", correlationId: "synthetic-correlation", upstreamStatus: 400,
    providerMessage: "Invalid field", rawPayload: "synthetic-secret", apiKey: "synthetic-secret", fields: [{ path: "pageToken", message: "Expired cursor", value: "synthetic-secret" }],
  }, { provider: "quo", endpoint: "/v1/contacts?apiKey=synthetic-secret", code: "quo_request_failed", correlationId: "synthetic-correlation" }]);
  assert.equal(diagnostics.length, 1); assert.ok(!JSON.stringify(diagnostics).includes("synthetic-secret")); assert.equal(diagnostics[0]!.fields![0]!.message, "Invalid or expired pagination cursor.");
});

test("cursor validation diagnostics identify pageToken without exposing raw or decoded cursor contents", async (context) => {
  const cursor = Buffer.from(JSON.stringify({ privateContactId: "synthetic-private-contact" })).toString("base64");
  const logged: unknown[] = [];
  context.mock.method(globalThis, "fetch", async () => Response.json({ code: "0800400", title: "Bad Request",
    message: `/pageToken: Unexpected token 'z', "decoded-private-cursor" is not valid JSON; ${cursor}`,
    errors: [{ path: "/pageToken", message: 'Unexpected token "decoded-private-cursor"', value: cursor }],
  }, { status: 400 }));
  await assert.rejects(quoRequest("synthetic-key", `/v1/contacts?maxResults=50&pageToken=${encodeURIComponent(cursor)}`, {}, { logger: { info() {}, error: (message, details) => logged.push({ message, details }) } }), (error: unknown) => {
    assert.ok(error instanceof QuoRequestError); assert.equal(error.diagnostic.providerCode, "0800400"); assert.equal(error.diagnostic.fields![0]!.path, "/pageToken");
    const exposed = JSON.stringify({ diagnostic: error.diagnostic, logged });
    for (const privateValue of [cursor, "decoded-private-cursor", "synthetic-private-contact"]) assert.ok(!exposed.includes(privateValue));
    assert.ok(exposed.includes("Invalid or expired pagination cursor."));
    return true;
  });
});

test("Quo webhook signatures require a fresh Standard Webhooks v1 signature", () => {
  const secret = "whsec_c3ludGhldGljLXdlYmhvb2sta2V5";
  const webhookId = "msg_synthetic";
  const timestamp = "1735689600";
  const rawBody = '{"type":"conversation.updated"}';
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${webhookId}.${timestamp}.${rawBody}`).digest("base64");
  const now = Number(timestamp) * 1000;
  assert.equal(verifyQuoWebhookSignature({ rawBody, webhookId, timestamp, signature: `v1,${signature}`, secret, now }), true);
  assert.equal(verifyQuoWebhookSignature({ rawBody: "{}", webhookId, timestamp, signature: `v1,${signature}`, secret, now }), false);
  assert.equal(verifyQuoWebhookSignature({ rawBody, webhookId, timestamp, signature: `v1,${signature}`, secret, now: now + 5 * 60_001 }), false);
});
