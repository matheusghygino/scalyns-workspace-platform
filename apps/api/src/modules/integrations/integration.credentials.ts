import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest } from "../../shared/http/errors.js";

const mask = "********";
const secretName = /(?:secret|password|token|apikey|webhookkey|signingkey|connectionstring)$/i;
const sensitive = (key: string) => secretName.test(key.replace(/[_-]/g, ""));
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

/** Walk all fields, including webhook keys and unknown future provider secrets. Never trust client ciphertext. */
export function protectIntegrationConfig(next: Record<string, unknown>, current: Record<string, unknown> = {}, key?: string): Record<string, unknown> {
  if (hasUnencryptedIntegrationSecrets(next) && !key && !process.env.SECRETS_ENCRYPTION_KEY) throw badRequest("secrets_encryption_key_required");
  const result: Record<string, unknown> = { ...current };
  for (const [name, value] of Object.entries(next)) {
    if (sensitive(name)) {
      if (value === mask || value === "" || value === undefined) continue;
      if (typeof value !== "string") throw badRequest("integration_secret_invalid");
      if (value.startsWith("enc:")) {
        if (value !== current[name]) throw badRequest("integration_ciphertext_not_accepted");
        result[name] = value;
      } else result[name] = encryptSecret(value, key);
    } else if (object(value)) result[name] = protectIntegrationConfig(value, object(current[name]) ? current[name] : {}, key);
    else if (Array.isArray(value)) result[name] = value.map((entry) => object(entry) ? protectIntegrationConfig(entry, {}, key) : entry);
    else result[name] = value;
  }
  if (hasUnencryptedIntegrationSecrets(result)) {
    const encryptionKey = key ?? process.env.SECRETS_ENCRYPTION_KEY;
    if (!encryptionKey) throw badRequest("secrets_encryption_key_required");
    return encryptStoredIntegrationConfig(result, encryptionKey);
  }
  return result;
}

export function redactIntegrationConfig(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).map(([name, value]) => [name,
    sensitive(name) ? (value ? mask : "") : object(value) ? redactIntegrationConfig(value) : Array.isArray(value) ? value.map((entry) => object(entry) ? redactIntegrationConfig(entry) : entry) : value,
  ]));
}

export function removeIntegrationSecrets(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).filter(([name]) => !sensitive(name)).map(([name, value]) => [name,
    object(value) ? removeIntegrationSecrets(value) : Array.isArray(value) ? value.map((entry) => object(entry) ? removeIntegrationSecrets(entry) : entry) : value,
  ]));
}

/** Explicit backfill path: accepts only stored values, not browser-supplied ciphertext. */
export function encryptStoredIntegrationConfig(config: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).map(([name, value]) => [name,
    sensitive(name) && typeof value === "string" && value ? encryptSecret(value, key)
      : object(value) ? encryptStoredIntegrationConfig(value, key)
        : Array.isArray(value) ? value.map((entry) => object(entry) ? encryptStoredIntegrationConfig(entry, key) : entry) : value,
  ]));
}

export function hasUnencryptedIntegrationSecrets(config: Record<string, unknown>): boolean {
  return Object.entries(config).some(([name, value]) => sensitive(name) && typeof value === "string" && Boolean(value) && !value.startsWith("enc:v1:")
    || object(value) && hasUnencryptedIntegrationSecrets(value)
    || Array.isArray(value) && value.some((entry) => object(entry) && hasUnencryptedIntegrationSecrets(entry)));
}

export function readIntegrationToken(value: string, key?: string): string {
  const token = decryptSecret(value, key);
  if (!token) throw badRequest("integration_token_missing");
  return token;
}
