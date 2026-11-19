import { decryptSecret } from "../../shared/crypto/secrets.js";
import { isQuoPageTokenPath, QuoRequestError } from "./quo-client.js";

/** Quo cursors are opaque. Support legacy plaintext and encrypted stored values. */
export function readQuoContactCursor(value: unknown, key?: string): { pageToken?: string; reset: boolean } {
  if (value === undefined || value === null || value === "") return { reset: false };
  if (typeof value !== "string" || value === "********") return { reset: true };
  try {
    const pageToken = decryptSecret(value, key);
    if (!pageToken?.trim() || pageToken === "********" || pageToken.startsWith("enc:")) return { reset: true };
    return { pageToken, reset: false };
  } catch {
    // The API key is validated/read separately. A broken cursor can be rebuilt.
    return { reset: true };
  }
}

export function isInvalidQuoContactCursorError(error: unknown): error is QuoRequestError {
  if (!(error instanceof QuoRequestError)) return false;
  const diagnostic = error.diagnostic;
  if (diagnostic.method !== "GET" || diagnostic.endpoint !== "/v1/contacts" || diagnostic.upstreamStatus !== 400) return false;
  if (diagnostic.fields?.length) return diagnostic.fields.some((field) => isQuoPageTokenPath(field.path));
  return /^\/?(?:query[./])?pageToken\s*:/i.test(diagnostic.providerMessage ?? "");
}
