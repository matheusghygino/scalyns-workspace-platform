import { fetchJson } from "@scalyns/sdk";
import type { WorkspaceMessage } from "./workspace-copy";

export class WorkspaceRequestError extends Error {
  constructor(public readonly key: WorkspaceMessage) { super(key); }
}

export function errorMessage(error: unknown): WorkspaceMessage {
  return error instanceof WorkspaceRequestError ? error.key : "network_error";
}

export async function workspaceRequest<T>(path: string, options: Parameters<typeof fetchJson>[1] = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetchJson(path, options);
  } catch (failure) {
    if (failure instanceof Error && failure.message === "csrf_token_unavailable" && !options.signal?.aborted) {
      // A rejected CSRF lookup can mean the session expired, not a connection failure.
      const session = await fetchJson("/auth/me", { signal: options.signal });
      if (session.status === 401) throw new WorkspaceRequestError("session_expired");
    }
    throw failure;
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
    const code = payload.message ?? payload.error;
    const messages: Record<string, WorkspaceMessage> = {
      invalid_credentials: "invalid_credentials", owner_registration_disabled: "registration_disabled",
      email_already_registered: "email_registered", invalid_invitation: "invalid_invitation",
      invalid_reset_token: "invalid_reset_token",
      new_invited_user_requires_name_and_password: "validation_error", validation_error: "validation_error",
      workspace_access_denied: "workspace_unavailable", workspace_not_found: "workspace_unavailable",
    };
    throw new WorkspaceRequestError(
      code && messages[code] ? messages[code] : response.status === 401 ? "session_expired"
        : response.status === 403 ? "permission_denied" : response.status === 429 ? "rate_limited"
          : response.status === 400 ? "validation_error" : "server_error",
    );
  }
  return response.json() as Promise<T>;
}
