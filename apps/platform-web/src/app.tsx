import { assistantRequest, assistantStream, getLocale, getPublicConfig, integrationRequest, loadAccountPreferences, saveAccountPreferences, setLocale, workspaceAdminRequest } from "@scalyns/sdk";
import { Alert, AppIcon, AppShell, AppearanceFooterControls, AssistantLauncher, Badge, Button, EmptyState, Field, Input, IntegrationHub, LoadingState, Overlay, PageHeader, Select, setTheme, useTheme, WorkspaceAdminPanel } from "@scalyns/ui";
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { AuthPage } from "./auth-page";
import { DisplayPreferences } from "./display-preferences";
import { useWorkspaceSession } from "./use-workspace-session";
import { workspaceText as text } from "./workspace-copy";
import { buildProductUrl, canManageWorkspace } from "./workspace-model";
import { OAuthConsentPage } from "./oauth-consent-page";
import { AccountConnectionsPage } from "./account-connections-page";

type Page = "apps" | "workspaces" | "integrations" | "connections" | "administration" | "oauth-consent";
type Dialog = "create" | "rename" | "archive" | null;

function readPage(): Page { const value = new URLSearchParams(window.location.search).get("page"); return value === "workspaces" || value === "integrations" || value === "connections" || value === "administration" || value === "oauth-consent" ? value : "apps"; }

export function App() {
  useSyncExternalStore(getLocale.subscribe, getLocale, getLocale);
  useTheme();
  const state = useWorkspaceSession();
  const { selectWorkspace } = state;
  const [page, setPage] = useState<Page>(readPage);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [invitationToken, setInvitationToken] = useState(() => new URLSearchParams(window.location.search).get("invitation"));
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get("reset"));
  const session = state.session;
  const workspace = session?.workspaces.find((entry) => entry.workspace.id === session.workspaceId)?.workspace;

  useEffect(() => {
    const onBack = () => {
      setPage(readPage());
      const id = new URLSearchParams(window.location.search).get("workspaceId");
      if (id && session && id !== session.workspaceId) void selectWorkspace(id);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [session, selectWorkspace]);

  useEffect(() => {
    if (state.status !== "ready" || !session) return;
    const controller = new AbortController();
    void loadAccountPreferences(controller.signal).then((preferences) => {
      if (controller.signal.aborted) return;
      if (preferences.theme) setTheme(preferences.theme);
      if (preferences.locale) setLocale(preferences.locale);
    }).catch(() => {});
    return () => controller.abort();
  }, [state.status, session?.workspaceId]);

  function navigate(next: Page) {
    setPage(next);
    const url = new URL(window.location.href);
    url.searchParams.set("page", next);
    window.history.pushState(null, "", url);
  }

  function clearInvitation() {
    const url = new URL(window.location.href);
    url.searchParams.delete("invitation");
    window.history.replaceState(null, "", url);
    setInvitationToken(null);
  }

  function clearReset() {
    const url = new URL(window.location.href);
    url.searchParams.delete("reset");
    window.history.replaceState(null, "", url);
    setResetToken(null);
    void state.refresh();
  }

  function openDialog(next: Dialog) { state.clearError(); setDialog(next); }

  if (resetToken || invitationToken || state.status === "anonymous") {
    return <AuthPage error={state.error} invitationToken={invitationToken} resetToken={resetToken} onCancelInvitation={clearInvitation} onCancelReset={clearReset} onAuthenticated={async (id) => { clearInvitation(); await state.refresh(id); }} />;
  }

  if (state.status === "loading" || !session) {
    return <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-surface-canvas p-6 text-text-primary">
      <div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns Workspace</div>
      {state.status === "error" ? <><h1 className="text-xl font-semibold">{text("session_error_title")}</h1><Alert tone="danger">{text(state.error ?? "server_error")}</Alert><div className="flex gap-2"><Button onClick={() => void state.refresh()} variant="primary">{text("retry")}</Button><Button disabled={state.busy} onClick={() => void state.logout()}>{text("sign_out")}</Button></div></>
        : <div role="status"><LoadingState label={text("loading")} /></div>}
      <DisplayPreferences inline />
    </div>;
  }

  if (page === "oauth-consent") return <OAuthConsentPage />;
  const products = session.apps.filter((app) => app.status === "enabled" && (app.appKey === "crm" || app.appKey === "erp") && session.access?.permissions.includes(`app.access.${app.appKey}.workspace`));
  const createAction = <Button disabled={state.busy} onClick={() => openDialog("create")} variant="primary"><AppIcon name="plus" />{text("create_company")}</Button>;
  const canReadIntegrations = Boolean(session.access?.isAdmin && session.access.features?.integrationHub && session.access.permissions.includes("integrations.read.workspace"));
  const canManageIntegrations = Boolean(session.access?.isAdmin && session.access.permissions.includes("integrations.manage.workspace"));
  const canAdmin = Boolean(session.access?.isAdmin && session.access.permissions.includes("memberships.read.workspace"));
  const enabledApps = session.apps.filter((app) => app.status === "enabled" && (app.appKey === "crm" || app.appKey === "erp")).map((app) => ({ key: app.appKey as "crm" | "erp", label: app.appKey.toUpperCase() }));
  const availableApps = session.access?.roleKey === "owner" ? enabledApps : enabledApps.filter((app) => session.access?.appKeys?.includes(app.key));
  const crmUrl = buildProductUrl({ appKey: "crm", configuredUrl: getPublicConfig("crmUrl", import.meta.env.VITE_CRM_URL), workspaceId: session.workspaceId, origin: window.location.origin, development: import.meta.env.DEV });

  return (
    <AppShell activePage={page} appName="Workspace" assistant={<AssistantLauncher locale={getLocale()} request={assistantRequest} stream={assistantStream} workspaceId={session.workspaceId} workspaceName={workspace?.name} />} description="Scalyns Workspace" groups={[{ id: "workspace", label: text("home"), items: [
      { page: "apps", label: text("apps"), icon: "apps" }, { page: "workspaces", label: text("companies"), icon: "workspace" },
      { page: "connections", label: getLocale() === "pt-BR" ? "Conexões da conta" : "Account connections", icon: "connectors" },
      ...(canAdmin ? [{ page: "administration" as const, label: getLocale() === "pt-BR" ? "Administração" : "Administration", icon: "settings" }] : []),
      ...(canReadIntegrations ? [{ page: "integrations" as const, label: text("integrations"), icon: "connectors" }] : []),
    ] }]} labels={{ close: text("close"), collapse: text("collapse"), expand: text("expand"), menu: text("menu"), navigation: text("navigation"), quickNavigation: text("quick_navigation"), skipToContent: text("skip") }}
      mobilePages={["apps", "workspaces"]} onNavigate={navigate} sidebarStorageKey="scalyns.workspace.sidebar.collapsed" workspaceId={session.workspaceId} workspaceName={workspace?.name} logoSrc="/logo_scalyns.png"
      footer={(collapsed) => <>
        {!collapsed ? <div className="mb-3 min-w-0 rounded-lg bg-surface-canvas px-3 py-2"><div className="truncate text-xs font-semibold text-text-primary" title={session.user.name}>{session.user.name}</div><div className="mt-0.5 truncate text-xs text-text-muted" title={session.user.email}>{session.user.email}</div></div> : null}
        <AppearanceFooterControls compact={collapsed} labels={{ dark: getLocale() === "pt-BR" ? "Tema escuro" : "Dark theme", language: text("language"), light: getLocale() === "pt-BR" ? "Tema claro" : "Light theme", switchToDark: getLocale() === "pt-BR" ? "Mudar para tema escuro" : "Switch to dark theme", switchToLight: getLocale() === "pt-BR" ? "Mudar para tema claro" : "Switch to light theme" }} locale={getLocale()} onLocaleChange={(locale) => { setLocale(locale); void saveAccountPreferences({ locale }).catch(() => {}); }} onThemeChange={(theme) => { void saveAccountPreferences({ theme }).catch(() => {}); }} />
        <Button className="w-full" disabled={state.busy} onClick={() => void state.logout()} size="sm" title={text("sign_out")}>{text("sign_out")}</Button>
      </>}
    >
      <div className="mx-auto max-w-6xl space-y-5">
        {page === "administration" ? (canAdmin && session.access ? <div className="space-y-5"><PageHeader description={text("members_and_access_description")} eyebrow="Scalyns Workspace" title={text("administration")} /><WorkspaceAdminPanel actorMembershipId={session.access.membershipId ?? ""} availableApps={availableApps} canManage={canAdmin} isOwner={session.access.roleKey === "owner"} locale={getLocale()} onAccessChanged={() => void state.refresh(session.workspaceId)} request={workspaceAdminRequest} sourceApp="workspace" workspaceId={session.workspaceId} /></div> : <Alert tone="danger">{text("permission_denied")}</Alert>) : page === "connections" ? <AccountConnectionsPage /> : <>
        <PageHeader actions={page === "integrations" ? undefined : createAction} description={text(page === "integrations" ? "integrations_description" : page === "apps" ? "apps_description" : "companies_description")} eyebrow="Scalyns Workspace" title={text(page === "integrations" ? "integrations" : page === "apps" ? "apps_title" : "companies_title")} />
        {state.error && !dialog ? <Alert tone="danger">{text(state.error)}</Alert> : null}
        {state.notice ? <Alert tone="success">{text(state.notice)}</Alert> : null}
        {session.workspaces.length === 0 ? <EmptyState action={createAction} description={text("no_companies_description")} title={text("no_companies")} /> : <>
          <section className="flex flex-wrap items-end justify-between gap-4 rounded-panel border border-surface-border bg-surface-panel p-5">
            <Field className="w-full sm:max-w-sm" label={text("current_company")}>
              <Select aria-label={text("current_company")} disabled={state.busy} onChange={(event) => void state.selectWorkspace(event.target.value)} value={session.workspaceId}>
                {!session.workspaceId ? <option value="" disabled>{text("choose_company")}</option> : null}
                {session.workspaces.map((entry) => <option key={entry.workspace.id} value={entry.workspace.id}>{entry.workspace.name}</option>)}
              </Select>
            </Field>
            {page !== "workspaces" ? <Button disabled={state.busy} onClick={() => navigate("workspaces")} size="sm">{text("manage_companies")}</Button> : <div className="flex flex-wrap gap-2">
              {canManageWorkspace(session.access, "rename") ? <Button disabled={state.busy} onClick={() => openDialog("rename")} size="sm">{text("rename")}</Button> : null}
              {canManageWorkspace(session.access, "archive") ? <Button disabled={state.busy} onClick={() => openDialog("archive")} size="sm" variant="dangerSecondary">{text("archive")}</Button> : null}
            </div>}
          </section>
          {page === "workspaces" ? <div className="grid gap-4 md:grid-cols-2">
            {session.workspaces.map((entry) => {
              const selected = entry.workspace.id === session.workspaceId;
              return <section className={`flex min-w-0 flex-col rounded-panel border bg-surface-panel p-5 ${selected ? "border-brand" : "border-surface-border"}`} key={entry.workspace.id}>
                <div className="flex items-start justify-between gap-3"><span className="rounded-xl bg-surface-canvas p-3 text-text-muted"><AppIcon className="h-5 w-5" name="workspace" /></span>{selected ? <Badge tone="info">{text("active")}</Badge> : null}</div>
                <h2 className="mt-4 break-words text-lg font-semibold tracking-tight">{entry.workspace.name}</h2>
                <p className="mt-1 break-all text-xs text-text-muted" title={text("workspace_slug")}>{entry.workspace.slug}</p>
                <Button className="mt-5 w-full" disabled={state.busy || selected} onClick={() => void state.selectWorkspace(entry.workspace.id)} size="sm" variant={selected ? "secondary" : "primary"}>{selected ? <AppIcon name="check" /> : null}{text(selected ? "active" : "select")}</Button>
              </section>;
            })}
          </div> : state.busy ? <div role="status"><LoadingState label={text("switching")} /></div>
            : !session.workspaceId ? <EmptyState action={<Button onClick={() => navigate("workspaces")}>{text("choose_company")}</Button>} description={text("select_first_description")} title={text("select_first")} />
              : session.appsError ? <Alert tone="danger" title={text("apps_error")}><p>{text(session.appsError)}</p><Button className="mt-3" onClick={() => void state.retryApps()} size="sm">{text("retry")}</Button></Alert>
                : page === "integrations" ? canReadIntegrations ? <IntegrationHub key={session.workspaceId} workspaceId={session.workspaceId} locale={getLocale()} canManage={canManageIntegrations} request={integrationRequest} crmUrl={crmUrl} /> : <Alert tone="danger">{text("permission_denied")}</Alert>
                : products.length === 0 ? <EmptyState description={text("no_apps_description")} title={text("no_apps")} />
                  : <>
                    <div className="grid gap-4 md:grid-cols-2">
                      {products.map((app) => {
                        const key = app.appKey as "crm" | "erp";
                        const url = buildProductUrl({ appKey: key, configuredUrl: key === "crm" ? getPublicConfig("crmUrl", import.meta.env.VITE_CRM_URL) : getPublicConfig("erpUrl", import.meta.env.VITE_ERP_URL), workspaceId: session.workspaceId, origin: window.location.origin, development: import.meta.env.DEV });
                        return <section className="flex min-w-0 flex-col rounded-panel border border-surface-border bg-surface-panel p-5 sm:p-6" key={app.id}>
                          <div className="flex items-start justify-between gap-3"><span className="rounded-xl bg-surface-canvas p-3 text-text-primary"><AppIcon className="h-6 w-6" name={key === "crm" ? "pipeline" : "erp"} /></span><Badge tone="success">{text("enabled")}</Badge></div>
                          <h2 className="mt-5 text-xl font-semibold tracking-tight">Scalyns {key.toUpperCase()}</h2>
                          <p className="mt-2 flex-1 text-sm leading-6 text-text-muted">{text(key === "crm" ? "crm_description" : "erp_description")}</p>
                          {url ? <a aria-label={`${text("open")} Scalyns ${key.toUpperCase()} — ${text("new_tab")}`} className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg border border-transparent bg-action px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href={url} rel="noopener noreferrer" target="_blank">{text("open")}<AppIcon name="external" /></a>
                            : <Alert className="mt-5" title={text("app_url_missing")} tone="warning">{text("app_url_help")}</Alert>}
                        </section>;
                      })}
                    </div>
                    <p className="flex items-center gap-2 text-xs leading-5 text-text-muted"><AppIcon name="workspace" />{text("company_context")}</p>
                  </>}
        </>}
        </>}
      </div>
      <WorkspaceDialog busy={state.busy} companyName={workspace?.name ?? ""} error={state.error} mode={dialog} onClose={() => setDialog(null)} onSubmit={async (name) => {
        const ok = dialog === "create" ? await state.createWorkspace(name) : dialog === "rename" ? await state.renameWorkspace(name) : await state.archiveWorkspace();
        if (ok) setDialog(null);
      }} />
    </AppShell>
  );
}

function WorkspaceDialog({ busy, companyName, error, mode, onClose, onSubmit }: {
  busy: boolean; companyName: string; error: Parameters<typeof text>[0] | null; mode: Dialog; onClose: () => void; onSubmit: (name: string) => Promise<void>;
}) {
  const formId = useId();
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setName(mode === "rename" ? companyName : ""); setInvalid(false); }, [mode, companyName]);
  const archive = mode === "archive";
  const title = archive ? "archive_title" : mode === "rename" ? "rename_title" : "create_title";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!archive && !name.trim()) { setInvalid(true); return; }
    void onSubmit(name.trim());
  }

  return <Overlay closeLabel={text("close")} description={text(archive ? "archive_description" : mode === "rename" ? "rename_description" : "create_description")} footer={<div className="flex flex-wrap justify-end gap-2"><Button disabled={busy} onClick={onClose}>{text("cancel")}</Button><Button disabled={busy || !archive && !name.trim()} form={formId} type="submit" variant={archive ? "danger" : "primary"}>{text(busy ? "working" : archive ? "archive" : mode === "rename" ? "save" : "create")}</Button></div>} onClose={() => { if (!busy) onClose(); }} open={mode !== null} size="sm" title={text(title)}>
    <form className="space-y-4" id={formId} onSubmit={submit}>
      {archive ? <p className="break-words rounded-lg bg-surface-canvas p-4 font-semibold">{companyName}</p> : <Field label={text("company_name")}><Input aria-invalid={invalid || undefined} autoComplete="organization" disabled={busy} onChange={(event) => { setName(event.target.value); setInvalid(false); }} required value={name} /></Field>}
      {error || invalid ? <Alert tone="danger">{text(error ?? "validation_error")}</Alert> : null}
    </form>
  </Overlay>;
}
