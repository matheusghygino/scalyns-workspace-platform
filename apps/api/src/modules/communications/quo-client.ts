import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { QuoDiagnostic, QuoSyncWarning } from "@scalyns/api-contracts";
import { ApiError } from "../../shared/http/errors.js";
import { createLogger, type Logger } from "../../shared/logger.js";

export type QuoRequestContext = { logger?: Logger; correlationId?: string };
const defaultLogger = createLogger("quo");
const listEndpoints = new Set(["/v1/phone-numbers", "/v1/contacts", "/v1/conversations", "/v1/messages", "/v1/calls"]);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Provider validation messages can echo credentials, phone numbers and email addresses. */
function safeText(value: unknown, secrets: string[] = [], max = 600): string | undefined {
  if (typeof value !== "string") return undefined;
  let text = value;
  for (const secret of secrets) if (secret) text = text.split(secret).join("[redacted]");
  return text.replace(/\p{Cc}/gu, " ")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(\b(?:api[_ -]?key|authorization|password|secret|token)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]")
    .replace(/enc:v1:[a-z0-9_-]+/gi, "[redacted]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\+[1-9][\d ().-]{5,}\d/g, "[phone]")
    .trim().slice(0, max) || undefined;
}

function identifier(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_.:-]{1,160}$/i.test(value) ? value : undefined;
}

export function isQuoPageTokenPath(value: unknown): boolean {
  return typeof value === "string" && value.replace(/^\//, "").replace(/^query[./]/, "") === "pageToken";
}

/** Re-allowlist stored JSON as well as live responses before returning it to the UI. */
export function safeQuoDiagnostics(value: unknown): QuoDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((item) => {
    const row = record(item);
    if (row.provider !== "quo" || !listEndpoints.has(String(row.endpoint)) || !identifier(row.code) || !identifier(row.correlationId)) return [];
    const fields = Array.isArray(row.fields) ? row.fields.slice(0, 10).flatMap((item) => {
      const field = record(item);
      const path = typeof field.path === "string" && /^[\w.[\]/-]{1,120}$/.test(field.path) ? field.path : undefined;
      const message = isQuoPageTokenPath(path) ? "Invalid or expired pagination cursor." : safeText(field.message);
      return path && message ? [{ path, message }] : [];
    }) : [];
    const cursorRejected = row.endpoint === "/v1/contacts" && row.upstreamStatus === 400 && (fields.some((field) => isQuoPageTokenPath(field.path)) || /^\/?(?:query[./])?pageToken\s*:/i.test(String(row.providerMessage ?? "")));
    return [{ provider: "quo" as const, endpoint: String(row.endpoint), method: row.method === "POST" ? "POST" : "GET", code: String(row.code),
      upstreamStatus: typeof row.upstreamStatus === "number" && Number.isInteger(row.upstreamStatus) && row.upstreamStatus >= 100 && row.upstreamStatus <= 599 ? row.upstreamStatus : null,
      providerCode: identifier(row.providerCode), title: safeText(row.title, [], 160), providerMessage: cursorRejected ? "/pageToken: Invalid or expired pagination cursor." : safeText(row.providerMessage), trace: identifier(row.trace),
      correlationId: String(row.correlationId), retryable: row.retryable === true, ...(fields.length ? { fields } : {}),
    }];
  });
}

export function safeQuoWarnings(value: unknown): QuoSyncWarning[] {
  const codes = new Set(["quo_messages_unsupported_participant", "quo_messages_group_limit", "quo_calls_group_unsupported", "quo_names_unavailable", "quo_contacts_cursor_reset", "quo_timeline_cursor_reset"]);
  return Array.isArray(value) ? value.slice(0, 10).flatMap((item) => {
    const row = record(item);
    return codes.has(String(row.code)) && typeof row.count === "number" && Number.isInteger(row.count) && row.count > 0 ? [{ code: String(row.code), count: row.count }] : [];
  }) : [];
}

export class QuoRequestError extends ApiError {
  constructor(public readonly diagnostic: QuoDiagnostic, public readonly retryAfterMs = 0) {
    const status = diagnostic.upstreamStatus === 429 ? 429 : diagnostic.retryable ? 502 : 400;
    super(status, status === 429 ? "too_many_requests" : status === 502 ? "bad_gateway" : "bad_request", diagnostic.code, { diagnostics: [diagnostic] });
  }
}

export function quoFailure(code: string, endpoint: string, context: QuoRequestContext, upstreamStatus: number | null = null): QuoRequestError {
  const error = new QuoRequestError({ provider: "quo", endpoint, method: "GET", code, upstreamStatus, correlationId: context.correlationId ?? randomUUID(), retryable: code === "quo_request_timeout" || code === "quo_network_error" });
  (context.logger ?? defaultLogger).error("Quo request failed", error.diagnostic);
  return error;
}

export function isQuoGlobalFailure(error: QuoRequestError): boolean {
  return error.diagnostic.retryable || error.diagnostic.upstreamStatus === 401 || error.diagnostic.upstreamStatus === 403;
}

export function isQuoE164(value: string): boolean { return /^\+[1-9]\d{1,14}$/.test(value); }

/** Verify Standard Webhooks v1 deliveries before their payload is parsed or queued. */
export function verifyQuoWebhookSignature(input: { rawBody: string; webhookId?: string; timestamp?: string; signature?: string; secret?: string; now?: number }): boolean {
  if (!input.webhookId || !input.timestamp || !input.signature || !input.secret) return false;
  const timestamp = Number(input.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs((input.now ?? Date.now()) - timestamp * 1000) > 5 * 60_000) return false;
  const signed = `${input.webhookId}.${input.timestamp}.${input.rawBody}`;
  const configured = input.secret.replace(/^whsec_/, "");
  const keys = [Buffer.from(input.secret), Buffer.from(configured, "base64")].filter((key, index, all) => key.length > 0 && all.findIndex((candidate) => candidate.equals(key)) === index);
  const signatures = input.signature.split(/\s+/).flatMap((entry) => {
    const [version, value] = entry.split(",", 2);
    return version === "v1" && value ? [value] : [];
  });
  return keys.some((key) => signatures.some((signature) => {
    const expected = createHmac("sha256", key).update(signed).digest("base64");
    const actual = Buffer.from(signature);
    const wanted = Buffer.from(expected);
    return actual.length === wanted.length && timingSafeEqual(actual, wanted);
  }));
}

export async function quoRequest<T>(apiKey: string, path: string, init: RequestInit = {}, context: QuoRequestContext = {}): Promise<T> {
  const endpoint = path.split("?")[0]!;
  const method = init.method ?? "GET";
  const pageToken = new URL(path, "https://api.quo.com").searchParams.get("pageToken");
  const secrets = [apiKey, ...(pageToken ? [pageToken] : [])];
  const correlationId = context.correlationId ?? randomUUID();
  const logger = context.logger ?? defaultLogger;
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`https://api.quo.com${path}`, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: apiKey, "content-type": "application/json", ...(init.headers ?? {}) } });
    payload = await response.json().catch(() => null);
  } catch (error) {
    throw quoFailure(error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "quo_request_timeout" : "quo_network_error", endpoint, { logger, correlationId });
  }
  if (!response.ok) {
    const row = record(payload); const nested = record(row.error);
    const fields = Array.isArray(row.errors) ? row.errors.slice(0, 10).map((item) => {
      const field = record(item);
      return { path: safeText(field.path, secrets, 120), message: safeText(field.message, secrets) };
    }) : [];
    const code = response.status === 401 || response.status === 403 ? "quo_authentication_failed" : response.status === 429 ? "quo_rate_limited" : "quo_request_failed";
    const [diagnostic] = safeQuoDiagnostics([{ provider: "quo", endpoint, method, code, upstreamStatus: response.status,
      providerCode: safeText(row.code ?? nested.key, secrets, 160), title: safeText(row.title, secrets, 160), providerMessage: safeText(row.message ?? row.description ?? nested.message, secrets),
      trace: safeText(row.trace ?? nested.trace, secrets, 160), correlationId, retryable: response.status === 429 || response.status >= 500, fields }]);
    const retry = response.headers.get("retry-after");
    const retryAfterMs = retry ? Math.min(86_400_000, Math.max(0, /^\d+(\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) || 0) : 0;
    const error = new QuoRequestError(diagnostic!, retryAfterMs);
    logger.error("Quo request failed", error.diagnostic);
    throw error;
  }
  if (payload === null || method === "GET" && listEndpoints.has(endpoint) && !Array.isArray(record(payload).data)) {
    throw quoFailure(endpoint === "/v1/contacts" ? "quo_contacts_response_invalid" : "quo_response_invalid", endpoint, { logger, correlationId }, response.status);
  }
  return payload as T;
}
