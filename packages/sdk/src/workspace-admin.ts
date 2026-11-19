import { fetchJson } from "./api.js";

/** Workspace administration transport shared by Platform, CRM and ERP. */
export async function workspaceAdminRequest<T>(workspaceId: string, path: string, options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetchJson(path, { ...options, cache: "no-store", csrf: Boolean(options.method && options.method !== "GET"), workspaceId });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
    const code = payload.message ?? payload.error;
    throw new Error(typeof code === "string" && /^[a-z_]{1,100}$/.test(code) ? code : "request_failed");
  }
  return response.json() as Promise<T>;
}
