import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const prefix = "enc:v1:";

export function encryptSecret(value: string | null | undefined, key: string | undefined): string | undefined {
  if (!value) return value ?? undefined;
  key = key ?? process.env.SECRETS_ENCRYPTION_KEY;
  if (!key) throw new Error("secrets_encryption_key_required");
  if (value.startsWith(prefix)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", normalizeKey(key), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${prefix}${Buffer.concat([iv, authTag, encrypted]).toString("base64url")}`;
}

export function decryptSecret(value: string | null | undefined, key: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith(prefix)) return value;
  key = key ?? process.env.SECRETS_ENCRYPTION_KEY;
  if (!key) throw new Error("secrets_encryption_key_required");
  const payload = Buffer.from(value.slice(prefix.length), "base64url");
  const iv = payload.subarray(0, 12);
  const authTag = payload.subarray(12, 28);
  const encrypted = payload.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", normalizeKey(key), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

function normalizeKey(key: string): Buffer {
  return createHash("sha256").update(key).digest();
}
