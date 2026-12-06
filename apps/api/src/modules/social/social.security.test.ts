import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

process.env.DATABASE_URL ??=
  "postgresql://postgres:postgres@localhost:5432/scalyns_workspace_platform";

const { verifyMetaSignature } = await import("./providers/meta.provider.js");
const { parseMetaSignedRequest } = await import("./social.webhooks.service.js");
const { isAllowedSocialMedia } = await import("./social.media.service.js");

test("Meta webhook signatures are bound to the app secret and raw body", () => {
  const secret = "test-meta-app-secret";
  const body = JSON.stringify({ object: "page", entry: [] });
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(verifyMetaSignature(body, signature, secret), true);
  assert.equal(verifyMetaSignature(`${body} `, signature, secret), false);
  assert.equal(verifyMetaSignature(body, signature, "other-secret"), false);
  assert.equal(verifyMetaSignature(body, undefined, secret), false);
});

test("Meta signed requests require a valid HMAC and payload", () => {
  const secret = "test-meta-app-secret";
  const payload = Buffer.from(
    JSON.stringify({ user_id: "123", algorithm: "HMAC-SHA256" }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  assert.equal(parseMetaSignedRequest(`${signature}.${payload}`, secret)?.user_id, "123");
  assert.equal(parseMetaSignedRequest(`bad.${payload}`, secret), null);
});

test("Social media accepts only the supported image and video types", () => {
  assert.equal(isAllowedSocialMedia("image/jpeg"), true);
  assert.equal(isAllowedSocialMedia("image/png"), true);
  assert.equal(isAllowedSocialMedia("video/mp4"), true);
  assert.equal(isAllowedSocialMedia("application/pdf"), false);
  assert.equal(isAllowedSocialMedia("text/html"), false);
});
