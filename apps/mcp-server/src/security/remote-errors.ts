export class RemoteApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = "RemoteApiError";
  }
}

export function remoteErrorFromStatus(status: number, kind: "query" | "command"): RemoteApiError {
  const codes: Record<number, string> = {
    400: "invalid_tool_input",
    401: "authorization_required",
    403: "permission_denied",
    404: "not_found",
    408: "request_timeout",
    409: "record_changed",
    413: "narrow_query_or_page",
    429: "rate_limited",
    503: kind === "command" ? "write_unavailable" : "query_unavailable",
  };
  return new RemoteApiError(status, codes[status] ?? (kind === "command" ? "write_unavailable" : "query_unavailable"));
}

export function isRemoteApiError(error: unknown): error is RemoteApiError {
  return error instanceof RemoteApiError;
}
