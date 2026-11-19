import assert from "node:assert/strict";
import test from "node:test";
import { loadApiEnv } from "../env.js";
import { clearSessionCookie, createSessionCookie } from "./cookies.js";

const base = { DATABASE_URL: "postgresql://test:test@localhost/test", NODE_ENV: "test" };
const expiresAt = new Date("2027-01-01T00:00:00Z");

test("existing Workspace sessions keep their cookie name, domain and attributes", () => {
  const env = loadApiEnv({ ...base, COOKIE_DOMAIN: ".scalyns.cloud", COOKIE_SECURE: "true" });
  const cookie = createSessionCookie("token", expiresAt, env);
  assert.match(cookie, /^scalyns\.sid=token;/);
  assert.match(cookie, /; Domain=\.scalyns\.cloud; Secure$/);
  assert.match(cookie, /; HttpOnly; SameSite=Lax;/);
  assert.match(clearSessionCookie(env), /^scalyns\.sid=;.*Max-Age=0; Domain=\.scalyns\.cloud; Secure$/);
});

test("standalone session creation and clearing use a separate host-only cookie", () => {
  const env = loadApiEnv({ ...base, SESSION_COOKIE_NAME: "scalyns.erp.sid", COOKIE_DOMAIN: "", COOKIE_SECURE: "true" });
  for (const cookie of [createSessionCookie("token", expiresAt, env), clearSessionCookie(env)]) {
    assert.match(cookie, /^scalyns\.erp\.sid=/);
    assert.doesNotMatch(cookie, /Domain=/);
    assert.match(cookie, /; Secure$/);
  }
  assert.throws(() => loadApiEnv({ ...base, SESSION_COOKIE_NAME: "bad; Domain=example.test" }));
});
