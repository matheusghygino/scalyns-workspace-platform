import { fetchJson } from "./api.js";
export type { IntegrationActivity, IntegrationConnection, IntegrationGrant, IntegrationHubResponse, IntegrationProvider } from "@scalyns/api-contracts";
export type { IntegrationRuntimeHistory, QuoDiagnostic, QuoSyncWarning, QuoSyncFreshness } from "@scalyns/api-contracts";

/** Short diagnostic for places that currently expose a string-only error banner. */
export function quoErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const details = (payload as { details?: { diagnostics?: unknown } }).details;
  if (!Array.isArray(details?.diagnostics)) return undefined;
  const item = details.diagnostics.find((value) => value?.provider === "quo" && typeof value.endpoint === "string");
  if (!item) return undefined;
  return ["Quo", item.endpoint, typeof item.upstreamStatus === "number" ? `HTTP ${item.upstreamStatus}` : item.code,
    item.title, item.providerMessage, item.providerCode ? `code: ${item.providerCode}` : undefined,
    item.trace ? `trace: ${item.trace}` : undefined, item.correlationId ? `ref: ${item.correlationId}` : undefined,
  ].filter((value) => typeof value === "string" && value.length).join(" · ");
}

export class IntegrationRequestError extends Error {
  constructor(public readonly code: string, public readonly status: number) { super(code); }
}

/** Workspace identity is explicit on every call; CSRF is preserved on all mutations. */
export async function integrationRequest<T>(workspaceId: string, path = "", options: { method?: "GET" | "POST" | "PATCH"; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetchJson(`/integrations${path}`, { workspaceId, ...options, csrf: Boolean(options.method && options.method !== "GET") });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string; error?: string };
    throw new IntegrationRequestError(body.message ?? body.error ?? "integration_request_failed", response.status);
  }
  return response.json() as Promise<T>;
}
