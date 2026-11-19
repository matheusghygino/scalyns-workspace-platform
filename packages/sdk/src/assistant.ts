import type { AssistantStreamEvent } from "@scalyns/api-contracts";
import { fetchJson } from "./api.js";

export async function assistantRequest<T>(workspaceId: string, path: string, options: { method?: "GET" | "POST" | "DELETE"; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetchJson(`/assistant${path}`, { ...options, workspaceId, csrf: Boolean(options.method && options.method !== "GET"), cache: "no-store" });
  if (!response.ok) throw await assistantError(response);
  return await response.json() as T;
}
async function assistantError(response: Response) {
  const payload = await response.json().catch(() => ({})) as { error?: unknown; message?: unknown };
  const code = typeof payload.message === "string" ? payload.message : payload.error;
  return new Error(typeof code === "string" && /^[a-z_]{1,80}$/.test(code) ? code : "assistant_unavailable");
}
export async function assistantStream(workspaceId: string, conversationId: string, body: unknown, signal: AbortSignal, onEvent: (event: AssistantStreamEvent) => void) {
  const response = await fetchJson(`/assistant/conversations/${encodeURIComponent(conversationId)}/messages`, { method: "POST", body, csrf: true, workspaceId, signal, cache: "no-store" });
  if (!response.ok) throw await assistantError(response);
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new Error("assistant_unavailable");
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let completed = false; let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.byteLength; if (bytes > 1_000_000) throw new Error("assistant_output_limit");
      buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "");
      for (let end; (end = buffer.indexOf("\n\n")) !== -1;) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const raw = frame.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!raw) continue;
        const event = JSON.parse(raw) as { type?: string; code?: unknown };
        if (event.type === "error") throw new Error(typeof event.code === "string" && /^[a-z_]{1,80}$/.test(event.code) ? event.code : "assistant_unavailable");
        if (["status", "delta", "reset", "done"].includes(event.type ?? "")) { onEvent(event as AssistantStreamEvent); if (event.type === "done") completed = true; }
      }
    }
    if (!completed) throw new Error("assistant_connection_interrupted");
  } finally { await reader.cancel().catch(() => {}); }
}
