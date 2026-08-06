import { AppShell } from "@scalyns/ui";
import { fetchJson } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

type Page = "auth" | "workspaces" | "debug" | "denied";

const workspaceIdStorageKey = "scalyns_current_workspace_id";
const crmUrl = import.meta.env.VITE_CRM_URL ?? "http://localhost:3001";
const erpUrl = import.meta.env.VITE_ERP_URL ?? "http://localhost:3002";

function useWorkspaceId() {
  const [id, setId] = useState(() => localStorage.getItem(workspaceIdStorageKey) ?? "");

  const update = (newId: string) => {
    setId(newId);
    localStorage.setItem(workspaceIdStorageKey, newId);
  };

  return [id, update] as const;
}

export function App() {
  const [page, setPage] = useState<Page>("auth");
  const [workspaceId, setWorkspaceId] = useWorkspaceId();
  const [user, setUser] = useState<{ email: string; id: string; name: string } | null>(null);

  async function handleLogin(email: string, password: string): Promise<boolean> {
    const response = await fetchJson("/auth/login", { body: { email, password }, method: "POST" });
    const payload = await response.json();

    if (response.ok) {
      setUser(payload.user);
      if (payload.workspaces?.[0]?.id) {
        setWorkspaceId(payload.workspaces[0].id);
      }
      setPage("workspaces");
      return true;
    }

    return false;
  }

  async function handleRegister(input: { email: string; name: string; password: string; workspaceName: string }): Promise<boolean> {
    const response = await fetchJson("/auth/register-owner", { body: input, method: "POST" });
    const payload = await response.json();

    if (response.ok) {
      setUser(payload.user);
      if (payload.currentWorkspace?.id) {
        setWorkspaceId(payload.currentWorkspace.id);
      }
      setPage("workspaces");
      return true;
    }

    return false;
  }

  async function handleLogout(): Promise<void> {
    await fetchJson("/auth/logout", { csrf: true, method: "POST" });
    setUser(null);
    setWorkspaceId("");
    setPage("auth");
  }

  useEffect(() => {
    fetchJson("/auth/me")
      .then(async (response) => {
        if (response.ok) {
          const payload = (await response.json()) as { user: { email: string; id: string; name: string }; workspaces: Array<{ id: string }> };

          setUser(payload.user);
          if (!workspaceId && payload.workspaces?.[0]?.id) {
            setWorkspaceId(payload.workspaces[0].id);
          }
          setPage("workspaces");
        }
      })
      .catch(() => {});
  }, []);

  return (
    <AppShell appName="Scalyns Workspace Platform" description="Platform Portal">
      <nav className="mb-4 flex flex-wrap items-center gap-2 border-b pb-3">
        {user ? (
          <>
            <span className="mr-4 text-sm text-slate-500">{user.name ?? user.email}</span>
            <button className="rounded border px-3 py-2 text-sm" type="button" onClick={() => setPage("workspaces")}>
              Workspaces
            </button>
            <button className="rounded border px-3 py-2 text-sm" type="button" onClick={() => setPage("debug")}>
              Debug
            </button>
            <button className="ml-auto rounded border px-3 py-2 text-sm text-red-600" type="button" onClick={() => void handleLogout()}>
              Logout
            </button>
          </>
        ) : (
          <button className="rounded border px-3 py-2 text-sm" type="button" onClick={() => setPage("auth")}>
            Login / Register
          </button>
        )}
      </nav>

      {page === "auth" ? <AuthPage onLogin={handleLogin} onRegister={handleRegister} /> : null}
      {page === "workspaces" ? <WorkspacePage workspaceId={workspaceId} onSwitch={setWorkspaceId} /> : null}
      {page === "debug" ? <DebugPage workspaceId={workspaceId} /> : null}
      {page === "denied" ? <AccessDeniedPage /> : null}
    </AppShell>
  );
}

function AuthPage(props: { onLogin: (email: string, password: string) => Promise<boolean>; onRegister: (input: { email: string; name: string; password: string; workspaceName: string }) => Promise<boolean> }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [message, setMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");

    if (mode === "login") {
      const ok = await props.onLogin(email, password);

      setMessage(ok ? "" : "Invalid credentials");
    } else {
      const ok = await props.onRegister({
        email,
        name: String(form.get("name") ?? ""),
        password,
        workspaceName: String(form.get("workspaceName") ?? ""),
      });

      setMessage(ok ? "" : "Could not register owner");
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm">
      <h2 className="text-xl font-semibold">{mode === "login" ? "Login" : "Register Owner"}</h2>
      <div className="mt-2 flex gap-2 text-sm">
        <button className={`rounded px-3 py-1 ${mode === "login" ? "bg-slate-900 text-white" : "border"}`} type="button" onClick={() => setMode("login")}>
          Login
        </button>
        <button className={`rounded px-3 py-1 ${mode === "register" ? "bg-slate-900 text-white" : "border"}`} type="button" onClick={() => setMode("register")}>
          Register
        </button>
      </div>
      <form className="mt-4 grid gap-3" onSubmit={handleSubmit}>
        {mode === "register" ? <input className="rounded border px-3 py-2" name="name" placeholder="Full name" required /> : null}
        <input className="rounded border px-3 py-2" name="email" placeholder="Email" required type="email" />
        <input className="rounded border px-3 py-2" name="password" placeholder="Password" required type="password" />
        {mode === "register" ? <input className="rounded border px-3 py-2" name="workspaceName" placeholder="Workspace name" required /> : null}
        <button className="rounded bg-slate-900 px-4 py-2 text-sm text-white" type="submit">
          {mode === "login" ? "Login" : "Create workspace"}
        </button>
      </form>
      {message ? <p className="mt-4 text-sm text-red-600">{message}</p> : null}
    </section>
  );
}

function WorkspacePage(props: { workspaceId: string; onSwitch: (id: string) => void }) {
  const [workspaces, setWorkspaces] = useState<Array<{ workspace: { id: string; name: string; slug: string } }>>([]);
  const [apps, setApps] = useState<Array<{ appKey: string; id: string; status: string }>>([]);
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  async function loadWorkspaces() {
    const response = await fetchJson("/workspaces");
    const payload = await response.json();

    if (response.ok) {
      setWorkspaces(payload.workspaces ?? []);
      setMessage("");

      if (payload.workspaces?.length === 0) {
        setMessage("No workspaces found");
      }
    } else {
      setMessage(JSON.stringify(payload, null, 2));
    }
  }

  async function loadApps(workspaceId: string) {
    const response = await fetchJson(`/workspaces/${workspaceId}/apps`);
    const payload = await response.json();
    setApps(response.ok ? payload.apps ?? [] : []);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetchJson("/workspaces", { body: { name: form.get("name") }, csrf: true, method: "POST" });
    const payload = await response.json();

    if (response.ok) {
      props.onSwitch(payload.workspace.id);
      setMessage("Workspace created");
      await loadWorkspaces();
      await loadApps(payload.workspace.id);
    } else {
      setMessage(JSON.stringify(payload, null, 2));
    }
  }

  async function handleSwitch(workspaceId: string) {
    const response = await fetchJson("/workspaces/switch", { body: { workspaceId }, csrf: true, method: "POST", workspaceId });

    if (response.ok) {
      props.onSwitch(workspaceId);
      setMessage(`Switched to workspace ${workspaceId}`);
      await loadApps(workspaceId);
    } else {
      const payload = await response.json();
      setMessage(JSON.stringify(payload, null, 2));
    }
  }

  async function handleUpdate(id: string) {
    if (!editName.trim()) return;
    const response = await fetchJson(`/workspaces/${id}`, { body: { name: editName }, csrf: true, method: "PATCH", workspaceId: id });
    const payload = await response.json();
    if (!response.ok) { setMessage(JSON.stringify(payload, null, 2)); return; }
    setEditingId(null);
    setEditName("");
    setMessage("Workspace updated");
    await loadWorkspaces();
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this workspace? This action cannot be undone.")) return;
    const response = await fetchJson(`/workspaces/${id}`, { csrf: true, method: "DELETE", workspaceId: id });
    if (!response.ok) { setMessage(JSON.stringify(await response.json(), null, 2)); return; }
    const wasActive = id === props.workspaceId;
    await loadWorkspaces();
    if (wasActive) {
      const remaining = workspaces.filter((w) => w.workspace.id !== id);
      const nextId = remaining[0]?.workspace.id ?? "";
      if (nextId) {
        await handleSwitch(nextId);
      } else {
        props.onSwitch("");
        setApps([]);
      }
    }
    setMessage("Workspace deleted");
  }

  function startEdit(id: string, name: string) {
    setEditingId(id);
    setEditName(name);
  }

  useEffect(() => {
    void loadWorkspaces();
  }, []);

  useEffect(() => {
    if (props.workspaceId) {
      void loadApps(props.workspaceId);
    }
  }, [props.workspaceId]);

  return (
    <section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Workspaces</h2>
        {props.workspaceId ? <span className="text-xs text-slate-500">Current: {props.workspaceId.slice(0, 8)}...</span> : null}
      </div>

      <form className="mt-4 flex max-w-md gap-2" onSubmit={handleCreate}>
        <input className="min-w-0 flex-1 rounded border px-3 py-2" name="name" placeholder="New workspace name" required />
        <button className="rounded bg-slate-900 px-4 py-2 text-sm text-white" type="submit">
          Create
        </button>
      </form>

      {message ? <pre className="mt-4 overflow-auto rounded bg-slate-100 p-3 text-xs">{message}</pre> : null}

      {workspaces.length > 0 ? (
        <div className="mt-4 space-y-2">
          {workspaces.map((item) => (
            <div
              className={`rounded border p-3 text-sm ${item.workspace.id === props.workspaceId ? "border-blue-400 bg-blue-50" : ""}`}
              key={item.workspace.id}
            >
              {editingId === item.workspace.id ? (
                <div className="flex items-center gap-2">
                  <input
                    className="min-w-0 flex-1 rounded border px-2 py-1"
                    value={editName}
                    onChange={(e) => setEditName(e.currentTarget.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void handleUpdate(item.workspace.id); if (e.key === "Escape") setEditingId(null); }}
                    autoFocus
                  />
                  <button className="rounded bg-blue-600 px-2 py-1 text-xs text-white" type="button" onClick={() => void handleUpdate(item.workspace.id)}>Save</button>
                  <button className="rounded border px-2 py-1 text-xs" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div
                    className="flex-1 cursor-pointer"
                    onClick={() => { if (item.workspace.id !== props.workspaceId) void handleSwitch(item.workspace.id); }}
                  >
                    <strong>{item.workspace.name}</strong>
                    <span className="ml-2 text-slate-500">({item.workspace.slug})</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {item.workspace.id === props.workspaceId ? <span className="text-xs text-blue-600">Active</span> : null}
                    <button className="ml-2 rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" type="button" onClick={() => startEdit(item.workspace.id, item.workspace.name)}>Edit</button>
                    <button className="rounded border px-2 py-1 text-xs text-red-600 hover:bg-red-50" type="button" onClick={() => void handleDelete(item.workspace.id)}>Delete</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-6 rounded border border-blue-200 bg-blue-50 p-4">
        <h3 className="font-semibold text-blue-900">App Launcher</h3>
        {!props.workspaceId ? (
          <p className="mt-2 text-xs text-blue-600">Select or create a workspace first.</p>
        ) : apps.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">No apps enabled for this workspace.</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {apps.map((app) => (
              <a
                className="inline-block rounded bg-blue-600 px-4 py-2 text-sm text-white"
                href={app.appKey === "crm" ? `${crmUrl}?workspaceId=${props.workspaceId}` : app.appKey === "erp" ? `${erpUrl}?workspaceId=${props.workspaceId}` : "#"}
                key={app.id}
                rel="noreferrer"
                target="_blank"
              >
                {app.appKey === "crm" ? "CRM" : app.appKey === "erp" ? "ERP" : app.appKey}
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function DebugPage(props: { workspaceId: string }) {
  const [data, setData] = useState("Loading...");

  async function loadDebug() {
    setData("Loading...");
    const response = await fetchJson("/auth/debug", { workspaceId: props.workspaceId });
    const payload = await response.json();

    setData(JSON.stringify(payload, null, 2));
  }

  useEffect(() => {
    void loadDebug();
  }, [props.workspaceId]);

  return (
    <section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Debug — Session & Auth Context</h2>
        <button className="rounded border px-3 py-1 text-sm" type="button" onClick={() => void loadDebug()}>
          Refresh
        </button>
      </div>
      {props.workspaceId ? <p className="mt-2 text-xs text-slate-500">x-workspace-id: {props.workspaceId}</p> : <p className="mt-2 text-xs text-amber-600">No workspace selected — set a workspace first.</p>}
      <pre className="mt-4 max-h-[500px] overflow-auto rounded bg-slate-100 p-4 text-xs">{data}</pre>
    </section>
  );
}

function AccessDeniedPage() {
  return (
    <section className="rounded-panel border border-red-200 bg-red-50 p-6 shadow-sm">
      <h2 className="text-xl font-semibold text-red-900">Access denied</h2>
      <p className="mt-2 text-sm text-red-700">You do not have permission to access this workspace resource.</p>
    </section>
  );
}
