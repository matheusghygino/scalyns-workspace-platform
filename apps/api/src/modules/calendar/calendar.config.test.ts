import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/scalyns_test";

const { deriveCalendarRedirectUri, resolveCalendarEnv } = await import("./calendar.config.js");
const { readGoogleCalendarCredentials } = await import("../connectors/connector.service.js");
const { encryptSecret } = await import("../../shared/crypto/secrets.js");

test("derives the redirect uri from the public URL with the /api prefix", () => {
  assert.equal(deriveCalendarRedirectUri("https://crm.example.com/", "https://fallback"), "https://crm.example.com/api/calendar/oauth/callback");
  assert.equal(deriveCalendarRedirectUri("https://crm.example.com", undefined), "https://crm.example.com/api/calendar/oauth/callback");
  assert.equal(deriveCalendarRedirectUri(undefined, "https://env-fallback"), "https://env-fallback");
  assert.equal(deriveCalendarRedirectUri(undefined, undefined), undefined);
});

test("workspace connector credentials override environment values and decrypt secrets", () => {
  const key = "test-encryption-key";
  const secret = encryptSecret("workspace-secret", key);
  const credentials = readGoogleCalendarCredentials(
    { googleCalendarApp: { clientId: "workspace-client", clientSecret: secret, publicUrl: "https://crm.example.com" } },
    { googleCalendarClientId: "env-client", googleCalendarClientSecret: "env-secret", secretsEncryptionKey: key },
  );
  assert.equal(credentials.clientId, "workspace-client");
  assert.equal(credentials.clientSecret, "workspace-secret");
  assert.equal(credentials.publicUrl, "https://crm.example.com");
});

test("falls back to environment credentials when the workspace config is empty", () => {
  const credentials = readGoogleCalendarCredentials({}, { googleCalendarClientId: "env-client", googleCalendarClientSecret: "env-secret" });
  assert.equal(credentials.clientId, "env-client");
  assert.equal(credentials.clientSecret, "env-secret");
  assert.equal(credentials.publicUrl, undefined);
  assert.equal(credentials.webhookUrl, undefined);
});

test("resolveCalendarEnv merges workspace config with env fallbacks", async () => {
  const database = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ config: { googleCalendarApp: { clientId: "c", clientSecret: "s", publicUrl: "https://crm.example.com" } } }] }) }) }),
  } as never;
  const env = await resolveCalendarEnv(database, "workspace-1", { googleCalendarPollMinutes: 5, publicAppUrl: "https://platform.example.com" });
  assert.equal(env.googleCalendarClientId, "c");
  assert.equal(env.googleCalendarClientSecret, "s");
  assert.equal(env.googleCalendarRedirectUri, "https://crm.example.com/api/calendar/oauth/callback");
  assert.equal(env.crmPublicUrl, "https://crm.example.com");
});

test("resolveCalendarEnv keeps environment credentials when the workspace has none", async () => {
  const database = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) } as never;
  const env = await resolveCalendarEnv(database, "workspace-1", {
    googleCalendarClientId: "env-client", googleCalendarClientSecret: "env-secret", googleCalendarRedirectUri: "https://env.example.com/api/calendar/oauth/callback", publicAppUrl: "https://platform.example.com",
  });
  assert.equal(env.googleCalendarClientId, "env-client");
  assert.equal(env.googleCalendarClientSecret, "env-secret");
  assert.equal(env.googleCalendarRedirectUri, "https://env.example.com/api/calendar/oauth/callback");
  assert.equal(env.crmPublicUrl, "https://platform.example.com");
});
