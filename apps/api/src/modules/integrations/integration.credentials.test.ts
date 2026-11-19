import assert from "node:assert/strict";
import test from "node:test";
import { protectIntegrationConfig, redactIntegrationConfig, removeIntegrationSecrets, encryptStoredIntegrationConfig, hasUnencryptedIntegrationSecrets } from "./integration.credentials.js";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";

const key = "synthetic-integration-test-key";

test("secrets require a key, round-trip with GCM and reject a wrong key", () => {
  const previous = process.env.SECRETS_ENCRYPTION_KEY;
  delete process.env.SECRETS_ENCRYPTION_KEY;
  try { assert.throws(() => encryptSecret("synthetic-secret", undefined), /secrets_encryption_key_required/); }
  finally { if (previous !== undefined) process.env.SECRETS_ENCRYPTION_KEY = previous; }
  const ciphertext = encryptSecret("synthetic-secret", key)!;
  assert.ok(ciphertext.startsWith("enc:v1:"));
  assert.equal(decryptSecret(ciphertext, key), "synthetic-secret");
  assert.throws(() => decryptSecret(ciphertext, "wrong-key"));
});

test("redaction and disconnect cover nested webhook keys and tokens, not only catalog credentials", () => {
  const protectedConfig = protectIntegrationConfig({ quo: { apiKey: "synthetic-key", webhookKey: "synthetic-hook", enabled: true }, extra: [{ access_token: "synthetic-token", label: "kept" }] }, {}, key);
  const response = JSON.stringify(redactIntegrationConfig(protectedConfig));
  for (const secret of ["synthetic-key", "synthetic-hook", "synthetic-token", "enc:v1:"]) assert.ok(!response.includes(secret));
  const removed = removeIntegrationSecrets(protectedConfig);
  assert.deepEqual(removed, { quo: { enabled: true }, extra: [{ label: "kept" }] });
});

test("masked/omitted secrets preserve saved values and client-supplied ciphertext cannot bypass encryption", () => {
  const stored = protectIntegrationConfig({ quo: { apiKey: "synthetic-key", createContact: true }, crm: { pipelineId: "synthetic-pipeline", enabled: false } }, {}, key);
  const updated = protectIntegrationConfig({ quo: { apiKey: "********", createContact: false }, crm: { enabled: true } }, stored, key);
  assert.equal((updated.quo as Record<string, unknown>).apiKey, (stored.quo as Record<string, unknown>).apiKey);
  assert.deepEqual(updated.crm, { pipelineId: "synthetic-pipeline", enabled: true });
  assert.throws(() => protectIntegrationConfig({ quo: { apiKey: "enc:v1:forged" } }, stored, key), /integration_ciphertext_not_accepted/);
});

test("backfill is idempotent and does not alter non-secret configuration", () => {
  const legacy = { jobberApp: { clientId: "public-id", clientSecret: "synthetic-old-secret" }, jobber: { account: { id: "external-account" } } };
  assert.equal(hasUnencryptedIntegrationSecrets(legacy), true);
  const migrated = encryptStoredIntegrationConfig(legacy, key);
  assert.equal(hasUnencryptedIntegrationSecrets(migrated), false);
  assert.deepEqual(encryptStoredIntegrationConfig(migrated, key), migrated);
  assert.deepEqual(migrated.jobber, legacy.jobber);
  assert.equal(decryptSecret((migrated.jobberApp as Record<string, string>).clientSecret, key), "synthetic-old-secret");
});
