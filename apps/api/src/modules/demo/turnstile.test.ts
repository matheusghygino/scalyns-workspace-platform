import assert from "node:assert/strict";
import test from "node:test";
import { verifyTurnstile } from "./turnstile.js";

const secret = "test-only-private-secret";
const token = "test-only-captcha-token";
test("Turnstile accepts only explicit successful server verification", async () => {
  const fetcher: typeof fetch = async (url, init) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = init!.body as URLSearchParams;
    assert.equal(body.get("secret"), secret); assert.equal(body.get("response"), token); assert.equal(body.get("remoteip"), "203.0.113.1");
    assert.match(body.get("idempotency_key")!, /^[a-f0-9-]{36}$/);
    return Response.json({ success: true });
  };
  assert.deepEqual(await verifyTurnstile(secret, token, "203.0.113.1", fetcher), { success: true, attempts: 1 });
});
test("Turnstile separates configuration errors from rejected/expired tokens without retrying them", async () => {
  for (const [code, reason] of [["invalid-input-secret", "configuration"], ["missing-input-secret", "configuration"], ["bad-request", "configuration"], ["timeout-or-duplicate", "invalid_token"], ["invalid-input-response", "invalid_token"]] as const) {
    let calls = 0;
    const result = await verifyTurnstile(secret, token, undefined, async () => { calls++; return Response.json({ success: false, "error-codes": [code], secret, response: token }); });
    assert.deepEqual(result, { success: false, reason, errorCodes: [code], attempts: 1 }); assert.equal(calls, 1);
    assert.ok(!JSON.stringify(result).includes(secret)); assert.ok(!JSON.stringify(result).includes(token));
  }
});
test("network retries reuse the provider idempotency key and token", async () => {
  const bodies: string[] = [];
  const result = await verifyTurnstile(secret, token, undefined, async (_url, init) => { bodies.push(String(init!.body)); if (bodies.length === 1) throw new Error("timeout"); return Response.json({ success: true }); });
  assert.deepEqual(result, { success: true, attempts: 2 }); assert.equal(bodies[0], bodies[1]);
});
test("provider outages and malformed responses stay unavailable, not successful or invalid-captcha", async () => {
  for (const fetcher of [async () => new Response("Unavailable", { status: 503 }), async () => Response.json({ success: false, "error-codes": ["internal-error"] }), async () => Response.json({ success: "true", "error-codes": [secret, token] }), async () => { throw new Error(secret); }]) {
    const result = await verifyTurnstile(secret, token, undefined, fetcher);
    assert.equal(result.success, false);
    if (!result.success) { assert.equal(result.reason, "unavailable"); assert.equal(result.attempts, 2); }
    assert.ok(!JSON.stringify(result).includes(secret)); assert.ok(!JSON.stringify(result).includes(token));
  }
});
test("missing configuration and unusable tokens fail before calling Cloudflare", async () => {
  const fetcher: typeof fetch = async () => { throw new Error("must_not_call"); };
  assert.deepEqual(await verifyTurnstile(undefined, token, undefined, fetcher), { success: false, reason: "configuration", errorCodes: ["missing-input-secret"], attempts: 0 });
  for (const value of [" ", "a".repeat(2049)]) assert.deepEqual(await verifyTurnstile(secret, value, undefined, fetcher), { success: false, reason: "invalid_token", errorCodes: ["invalid-input-response"], attempts: 0 });
});
