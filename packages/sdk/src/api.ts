import { getPublicConfig } from "./public-config.js";

export const apiBaseUrl: string = getPublicConfig("apiUrl", import.meta.env?.VITE_API_URL) ?? "/api";

export const workspaceIdStorageKey = "scalyns_current_workspace_id";

export function getStoredWorkspaceId(): string {
  try { return localStorage.getItem(workspaceIdStorageKey) ?? ""; }
  catch { return ""; }
}

export function setStoredWorkspaceId(workspaceId: string): void {
  try {
    if (workspaceId) localStorage.setItem(workspaceIdStorageKey, workspaceId);
    else localStorage.removeItem(workspaceIdStorageKey);
  } catch { /* Storage may be unavailable in private browsing. */ }
}

// Only concurrent lookups share a token request. Never persist a session token,
// cache a failed lookup, or let one caller abort another caller's CSRF lookup.
let csrfInFlight: Promise<string | null> | null = null;

export async function getCsrfToken(signal?: AbortSignal): Promise<string | null> {
  signal?.throwIfAborted();
  if (!csrfInFlight) {
    const request = (async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/auth/csrf`, {
          cache: "no-store",
          credentials: "include",
          headers: { accept: "application/json" },
        });
        if (!response.ok) return null;
        const payload = (await response.json()) as { csrfToken?: unknown };
        return typeof payload.csrfToken === "string" && payload.csrfToken ? payload.csrfToken : null;
      } catch { return null; }
    })();
    csrfInFlight = request;
    void request.finally(() => { if (csrfInFlight === request) csrfInFlight = null; });
  }
  return abortable(csrfInFlight, signal);
}

export interface FetchJsonOptions {
  method?: string;
  body?: unknown;
  csrf?: boolean;
  workspaceId?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
}

export async function fetchJson(path: string, options: FetchJsonOptions = {}) {
  options.signal?.throwIfAborted();
  const headers: Record<string, string> = { "content-type": "application/json" };
  const changesSession = /^\/auth\/(login|logout|register-owner|reset-password)(?:\?|$)/.test(path)
    || /^\/invitations\/[^/]+\/accept(?:\?|$)/.test(path);
  if (changesSession) csrfInFlight = null;

  if (options.csrf) {
    const token = await getCsrfToken(options.signal);
    // Fail closed: a network/auth failure must not send an unprotected mutation.
    if (!token) throw new Error("csrf_token_unavailable");
    headers["x-csrf-token"] = token;
  }

  if (options.workspaceId) {
    headers["x-workspace-id"] = options.workspaceId;
  }

  options.signal?.throwIfAborted();
  try {
    return await fetch(`${apiBaseUrl}${path}`, {
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "include",
      headers,
      method: options.method ?? "GET",
      signal: options.signal,
      cache: options.cache,
    });
  } finally {
    if (changesSession) csrfInFlight = null;
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(signal.reason ?? new DOMException("Aborted", "AbortError")); };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) { onAbort(); return; }
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}
