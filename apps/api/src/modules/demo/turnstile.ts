import { randomUUID } from "node:crypto";

const verifyUrl = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const knownCodes = new Set(["missing-input-secret", "invalid-input-secret", "missing-input-response", "invalid-input-response", "bad-request", "timeout-or-duplicate", "internal-error"]);
export type TurnstileResult = { success: true; attempts: number } | {
  success: false; reason: "configuration" | "invalid_token" | "unavailable"; errorCodes: string[]; attempts: number;
};

/** Never returns provider payloads, tokens or secrets to callers/logs. */
export async function verifyTurnstile(secret: string | undefined, token: string, remoteIp?: string, fetcher: typeof fetch = fetch): Promise<TurnstileResult> {
  if (!secret?.trim()) return { success: false, reason: "configuration", errorCodes: ["missing-input-secret"], attempts: 0 };
  if (!token?.trim() || token.length > 2048) return { success: false, reason: "invalid_token", errorCodes: ["invalid-input-response"], attempts: 0 };
  // A timed-out request may already have consumed the token. Retries must use the
  // SAME provider idempotency key, rather than attempting a second validation.
  const body = new URLSearchParams({ response: token, secret: secret.trim(), idempotency_key: randomUUID(), ...(remoteIp ? { remoteip: remoteIp } : {}) });
  let errorCodes = ["internal-error"];
  for (let attempts = 1; attempts <= 2; attempts++) {
    try {
      const response = await fetcher(verifyUrl, { body, method: "POST", signal: AbortSignal.timeout(5_000) });
      if (!response.ok) {
        errorCodes = [`http-${response.status}`];
        if (response.status < 500 && response.status !== 429) return { success: false, reason: "unavailable", errorCodes, attempts };
        continue;
      }
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== "object") { errorCodes = ["invalid-provider-response"]; continue; }
      const result = payload as { success?: unknown; "error-codes"?: unknown };
      if (result.success === true) return { success: true, attempts };
      const codes = Array.isArray(result["error-codes"]) ? result["error-codes"] : [];
      errorCodes = [...new Set(codes.filter((code): code is string => typeof code === "string" && knownCodes.has(code)))];
      if (!errorCodes.length) { errorCodes = ["invalid-provider-response"]; continue; }
      if (errorCodes.some((code) => code === "missing-input-secret" || code === "invalid-input-secret")) return { success: false, reason: "configuration", errorCodes, attempts };
      if (errorCodes.some((code) => ["missing-input-response", "invalid-input-response", "timeout-or-duplicate"].includes(code))) return { success: false, reason: "invalid_token", errorCodes, attempts };
      if (errorCodes.includes("bad-request")) return { success: false, reason: "configuration", errorCodes, attempts };
    } catch {
      errorCodes = ["network-or-timeout"];
    }
  }
  return { success: false, reason: "unavailable", errorCodes, attempts: 2 };
}
