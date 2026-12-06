import { boundedJson } from "./http.js";

export type McpErrorDetail = { path: string; code: string; message: string };

export class RemoteApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: McpErrorDetail[] = [],
    readonly hint?: string,
  ) {
    super(code);
    this.name = "RemoteApiError";
  }
}

export class McpToolInputError extends RemoteApiError {
  constructor(details: McpErrorDetail[]) {
    super(400, "invalid_tool_input", details, "Use the input schema returned by tools/list.");
    this.name = "McpToolInputError";
  }
}

export function remoteErrorFromStatus(status: number, kind: "query" | "command", body?: unknown): RemoteApiError {
  const value = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const apiCode = safeCode(value.error);
  const message = safeCode(value.message);
  const details = safeIssues(value.issues);
  if (status === 400 && message === "unknown_tool") {
    return new RemoteApiError(400, "unsupported_tool", [], "The CRM API does not support this tool. Deploy a compatible API version and retry.");
  }
  if (status === 400) return new RemoteApiError(400, "invalid_tool_input", details, details.length ? "Correct the highlighted input fields." : undefined);
  if (status === 401) return new RemoteApiError(401, "authorization_required");
  if (status === 403) return new RemoteApiError(403, message === "workspace_access_denied" ? "workspace_mismatch" : "permission_denied");
  if (status === 404) return new RemoteApiError(404, "not_found");
  if (status === 408) return new RemoteApiError(408, "request_timeout");
  if (status === 409) {
    if (message === "assistant_action_expired") return new RemoteApiError(409, "confirmation_expired", [], "Prepare the action again before confirming.");
    if (message && /(version_changed|changed|version)/.test(message)) return new RemoteApiError(409, "version_conflict", [], "Reload the record and prepare a new preview.");
    return new RemoteApiError(409, "record_changed", [], "Reload the record and prepare a new preview.");
  }
  if (status === 413) return new RemoteApiError(413, "narrow_query_or_page");
  if (status === 429) return new RemoteApiError(429, "rate_limited");
  if (status === 503) return new RemoteApiError(503, "upstream_unavailable");
  if (status === 502 || status === 504) return new RemoteApiError(503, "upstream_unavailable");
  if (status >= 500) return new RemoteApiError(status, "internal_server_error");
  return new RemoteApiError(status, apiCode === "unknown_tool" ? "unsupported_tool" : kind === "command" ? "write_unavailable" : "query_unavailable");
}

export async function remoteErrorFromResponse(response: Response, kind: "query" | "command"): Promise<RemoteApiError> {
  let body: unknown;
  try { body = await boundedJson(response, 16_384); } catch { body = null; }
  return remoteErrorFromStatus(response.status, kind, body);
}

export function isRemoteApiError(error: unknown): error is RemoteApiError {
  return error instanceof RemoteApiError;
}

function safeCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_.:-]{1,120}$/i.test(value.trim()) ? value.trim() : undefined;
}

function safeIssues(value: unknown): McpErrorDetail[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const issue = item as Record<string, unknown>;
    const path = Array.isArray(issue.path)
      ? issue.path.map((part) => String(part)).join(".")
      : typeof issue.path === "string" ? issue.path : "";
    const code = safeCode(issue.code) ?? "invalid_input";
    const message = typeof issue.message === "string" ? issue.message.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 300) : "Invalid input";
    return [{ path: path.slice(0, 200) || "input", code, message }];
  });
}
