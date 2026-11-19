import { getStoredWorkspaceId, setStoredWorkspaceId } from "@scalyns/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, workspaceRequest } from "./workspace-api";
import type { WorkspaceMessage } from "./workspace-copy";
import { resolveWorkspaceSelection, type Workspace, type WorkspaceAccess, type WorkspaceApp, type WorkspaceEntry } from "./workspace-model";

interface User { id: string; name: string; email: string; }
interface SessionResponse { user: User; currentWorkspaceId?: string | null; }
interface AppsResponse { apps: WorkspaceApp[]; context?: WorkspaceAccess; }
interface WorkspaceSession {
  user: User;
  workspaces: WorkspaceEntry[];
  workspaceId: string;
  apps: WorkspaceApp[];
  access: WorkspaceAccess | null;
  appsError: WorkspaceMessage | null;
}

function rememberWorkspace(id: string) {
  setStoredWorkspaceId(id);
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("workspaceId", id);
  else url.searchParams.delete("workspaceId");
  window.history.replaceState(null, "", url);
}

async function loadApps(workspaceId: string, signal?: AbortSignal): Promise<Pick<WorkspaceSession, "apps" | "access" | "appsError">> {
  if (!workspaceId) return { apps: [], access: null, appsError: null };
  try {
    const payload = await workspaceRequest<AppsResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/apps`, { workspaceId, signal });
    if (payload.context?.workspaceId !== workspaceId) return { apps: [], access: null, appsError: "context_unavailable" };
    return { apps: payload.apps, access: payload.context, appsError: null };
  } catch (error) {
    if (signal?.aborted || errorMessage(error) === "session_expired") throw error;
    return { apps: [], access: null, appsError: errorMessage(error) };
  }
}

export function useWorkspaceSession() {
  const [status, setStatus] = useState<"loading" | "anonymous" | "ready" | "error">("loading");
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [error, setError] = useState<WorkspaceMessage | null>(null);
  const [notice, setNotice] = useState<WorkspaceMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const revision = useRef(0);

  const refresh = useCallback(async (preferredId?: string, signal?: AbortSignal) => {
    const request = ++revision.current;
    setStatus("loading");
    setError(null);
    try {
      const me = await workspaceRequest<SessionResponse>("/auth/me", { signal });
      const payload = await workspaceRequest<{ workspaces: WorkspaceEntry[] }>("/workspaces", { signal });
      const selection = resolveWorkspaceSelection({
        workspaces: payload.workspaces,
        requestedId: preferredId ?? new URLSearchParams(window.location.search).get("workspaceId"),
        storedId: getStoredWorkspaceId(), currentId: me.currentWorkspaceId,
      });
      if (selection.id && selection.id !== me.currentWorkspaceId) {
        await workspaceRequest("/workspaces/switch", { method: "POST", body: { workspaceId: selection.id }, csrf: true, workspaceId: selection.id, signal });
      }
      const apps = await loadApps(selection.id, signal);
      if (request !== revision.current || signal?.aborted) return;
      setSession({ user: me.user, workspaces: payload.workspaces, workspaceId: selection.id, ...apps });
      if (selection.denied) setError("workspace_unavailable");
      rememberWorkspace(selection.id);
      setStatus("ready");
    } catch (failure) {
      if (request !== revision.current || signal?.aborted) return;
      setSession(null);
      const key = errorMessage(failure);
      if (key === "session_expired") {
        setStoredWorkspaceId("");
        setStatus("anonymous");
      } else {
        setError(key);
        setStatus("error");
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(undefined, controller.signal);
    return () => { controller.abort(); revision.current += 1; };
  }, [refresh]);

  async function perform(operation: () => Promise<void>, success?: WorkspaceMessage): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await operation();
      if (success) setNotice(success);
      return true;
    } catch (failure) {
      const key = errorMessage(failure);
      setError(key);
      if (key === "session_expired") {
        revision.current += 1;
        setSession(null);
        setStoredWorkspaceId("");
        setStatus("anonymous");
      }
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function selectWorkspace(id: string) {
    if (!session || id === session.workspaceId || !session.workspaces.some((entry) => entry.workspace.id === id)) return false;
    return perform(async () => {
      await workspaceRequest("/workspaces/switch", { method: "POST", body: { workspaceId: id }, csrf: true, workspaceId: id });
      // Commit context as soon as switching succeeds. Old product links never survive a switch.
      setSession({ ...session, workspaceId: id, apps: [], access: null, appsError: null });
      rememberWorkspace(id);
      const apps = await loadApps(id);
      setSession((current) => current?.workspaceId === id ? { ...current, ...apps } : current);
    }, "selected_company");
  }

  async function createWorkspace(name: string) {
    return perform(async () => {
      const payload = await workspaceRequest<{ workspace: Workspace }>("/workspaces", { method: "POST", body: { name: name.trim() }, csrf: true });
      await refresh(payload.workspace.id);
    }, "created");
  }

  async function renameWorkspace(name: string) {
    if (!session?.workspaceId) return false;
    return perform(async () => {
      const id = session.workspaceId;
      const payload = await workspaceRequest<{ workspace: Workspace }>(`/workspaces/${encodeURIComponent(id)}`, { method: "PATCH", body: { name: name.trim() }, csrf: true, workspaceId: id });
      setSession((current) => current ? { ...current, workspaces: current.workspaces.map((entry) => entry.workspace.id === id ? { ...entry, workspace: payload.workspace } : entry) } : current);
    }, "renamed");
  }

  async function archiveWorkspace() {
    if (!session?.workspaceId) return false;
    return perform(async () => {
      await workspaceRequest(`/workspaces/${encodeURIComponent(session.workspaceId)}`, { method: "DELETE", csrf: true, workspaceId: session.workspaceId });
      rememberWorkspace("");
      await refresh("");
    }, "archived");
  }

  async function retryApps() {
    if (!session) return false;
    return perform(async () => {
      const id = session.workspaceId;
      const apps = await loadApps(id);
      setSession((current) => current?.workspaceId === id ? { ...current, ...apps } : current);
    });
  }

  async function logout() {
    return perform(async () => {
      try { await workspaceRequest("/auth/logout", { method: "POST", csrf: true }); }
      catch (failure) { if (errorMessage(failure) !== "session_expired") throw failure; }
      revision.current += 1;
      rememberWorkspace("");
      setSession(null);
      setStatus("anonymous");
    });
  }

  return { status, session, error, notice, busy, refresh, selectWorkspace, createWorkspace, renameWorkspace, archiveWorkspace, retryApps, logout, clearError: () => setError(null) };
}
