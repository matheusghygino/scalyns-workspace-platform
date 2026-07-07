export const apiBaseUrl: string = import.meta.env.VITE_API_URL ?? "/api";

export const workspaceIdStorageKey = "scalyns_current_workspace_id";

export function getStoredWorkspaceId(): string {
  return localStorage.getItem(workspaceIdStorageKey) ?? "";
}

export function setStoredWorkspaceId(workspaceId: string): void {
  if (workspaceId) {
    localStorage.setItem(workspaceIdStorageKey, workspaceId);
  } else {
    localStorage.removeItem(workspaceIdStorageKey);
  }
}

export async function getCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch(`${apiBaseUrl}/auth/csrf`, { credentials: "include" });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as { csrfToken?: string };

    return payload.csrfToken ?? null;
  } catch {
    return null;
  }
}

export async function fetchJson(path: string, options: { method?: string; body?: unknown; csrf?: boolean; workspaceId?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };

  if (options.csrf) {
    const token = await getCsrfToken();

    if (token) {
      headers["x-csrf-token"] = token;
    }
  }

  if (options.workspaceId) {
    headers["x-workspace-id"] = options.workspaceId;
  }

  return fetch(`${apiBaseUrl}${path}`, {
    body: options.body ? JSON.stringify(options.body) : undefined,
    credentials: "include",
    headers,
    method: options.method ?? "GET",
  });
}
