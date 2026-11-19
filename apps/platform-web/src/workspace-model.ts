export interface Workspace {
  id: string;
  name: string;
  slug: string;
}

export interface WorkspaceEntry { workspace: Workspace; }
export interface WorkspaceApp { id: string; appKey: string; status: string; }
export interface WorkspaceAccess {
  workspaceId: string;
  membershipId?: string;
  appKeys?: string[];
  isAdmin: boolean;
  roleKey?: string;
  permissions: string[];
  features?: { integrationHub?: boolean };
}

/** An explicit link must never silently open a different company. */
export function resolveWorkspaceSelection(input: {
  workspaces: WorkspaceEntry[];
  requestedId?: string | null;
  storedId?: string | null;
  currentId?: string | null;
}): { id: string; denied: boolean } {
  const available = new Set(input.workspaces.map((entry) => entry.workspace.id));
  if (input.requestedId) return available.has(input.requestedId) ? { id: input.requestedId, denied: false } : { id: "", denied: true };
  for (const id of [input.storedId, input.currentId]) {
    if (id && available.has(id)) return { id, denied: false };
  }
  return { id: input.workspaces[0]?.workspace.id ?? "", denied: false };
}

/** Keep deployment URLs, paths, existing queries and hashes; fail closed on missing configuration. */
export function buildProductUrl(input: {
  configuredUrl?: string;
  appKey: "crm" | "erp";
  workspaceId: string;
  origin: string;
  development?: boolean;
}): string | null {
  if (!input.workspaceId) return null;
  const base = input.configuredUrl?.trim() || (input.development ? `http://localhost:${input.appKey === "crm" ? 3001 : 3002}` : "");
  if (!base) return null;
  try {
    const url = new URL(base, input.origin);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    if (url.origin === input.origin && url.pathname === "/") return null;
    url.searchParams.set("workspaceId", input.workspaceId);
    return url.href;
  } catch { return null; }
}

export function canManageWorkspace(access: WorkspaceAccess | null, action: "archive" | "rename"): boolean {
  if (!access?.isAdmin) return false;
  if (action === "archive" && access.roleKey !== "owner") return false;
  return access.permissions.includes(action === "archive" ? "workspace.delete.workspace" : "workspace.update.workspace");
}
