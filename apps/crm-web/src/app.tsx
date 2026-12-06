import {
  fetchJson,
  consumeDemoEntryLocale,
  hasDemoMarker,
  getLocale,
  getStoredWorkspaceId,
  setStoredWorkspaceId,
  t,
} from "@scalyns/sdk";
import { Component, FormEvent, lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Alert, Button, DemoEntryScreen, EmptyState, LoadingState, AccountConnections, OAuthConsent } from "@scalyns/ui";
import { CRMLayout } from "./crm-layout";
import { isAdminCrmPage, isDemoRestrictedCrmPage } from "./navigation";
import type { CrmPage } from "./navigation";
import { commitCrmLocation, getCrmLocationSnapshot, navigateCrmPage, readCrmLocation, subscribeCrmNavigation } from "./navigation-events";
import { crmText as text, useCrmLocale } from "./use-crm-locale";

const ActivitiesPage = lazy(() => import("./pages/activities-page").then((module) => ({ default: module.ActivitiesPage })));
const AutomationsPage = lazy(() => import("./pages/automations-page").then((module) => ({ default: module.AutomationsPage })));
const AiCommunicationPage = lazy(() => import("./pages/ai/ai-page").then((module) => ({ default: module.AiCommunicationPage })));
const ConnectorsPage = lazy(() => import("./pages/integrations-page").then((module) => ({ default: module.IntegrationsPage })));
const DashboardPage = lazy(() => import("./pages/dashboard").then((module) => ({ default: module.DashboardPage })));
const EmailAccountsPage = lazy(() => import("./pages/email-accounts-page").then((module) => ({ default: module.EmailAccountsPage })));
const EmailMarketingPage = lazy(() => import("./pages/email-marketing").then((module) => ({ default: module.EmailMarketingPage })));
const InboxPage = lazy(() => import("./pages/inbox-page").then((module) => ({ default: module.InboxPage })));
const JobberReconciliationPage = lazy(() => import("./pages/jobber-reconciliation-page").then((module) => ({ default: module.JobberReconciliationPage })));
const ReconciliationPage = lazy(() => import("./pages/reconciliation-page").then((module) => ({ default: module.ReconciliationPage })));
const PeoplePage = lazy(() => import("./pages/people-page").then((module) => ({ default: module.PeoplePage })));
const PipelinePage = lazy(() => import("./pages/pipeline-page").then((module) => ({ default: module.PipelinePage })));
const AcquisitionPage = lazy(() => import("./pages/acquisition-page").then((module) => ({ default: module.AcquisitionPage })));
const SettingsPage = lazy(() => import("./pages/settings-page").then((module) => ({ default: module.SettingsPage })));
const SmsMarketingPage = lazy(() => import("./pages/sms-marketing").then((module) => ({ default: module.SmsMarketingPage })));
const SocialOverviewPage = lazy(() => import("./pages/social").then((module) => ({ default: module.SocialOverviewPage })));
const SocialPostsPage = lazy(() => import("./pages/social").then((module) => ({ default: module.SocialPostsPage })));
const SocialInboxPage = lazy(() => import("./pages/social").then((module) => ({ default: module.SocialInboxPage })));
const SocialAccountsPage = lazy(() => import("./pages/social").then((module) => ({ default: module.SocialAccountsPage })));
const ContactsPage = lazy(() => import("./pages/contacts-page").then((module) => ({ default: module.ContactsPage })));
const WorkRequestsPage = lazy(() => import("./pages/work-requests-page").then((module) => ({ default: module.WorkRequestsPage })));
const PreferencesPage = lazy(() => import("./pages/preferences-page").then((module) => ({ default: module.PreferencesPage })));

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
}

interface CrmContext {
  membershipId: string;
  roleKey: string;
  isAdmin: boolean;
  teams: Array<{ id: string; name: string; isManager: boolean }>;
  permissions: string[];
  demo?: { expiresAt: string } | null;
}

interface WorkspaceState {
  workspace: WorkspaceSummary | null;
  context: CrmContext | null;
  status: "loading" | "ready" | "missing" | "error" | "unauthenticated";
}

export function App() {
  useCrmLocale();
  const href = useSyncExternalStore(subscribeCrmNavigation, getCrmLocationSnapshot);
  const { page, workspaceId: requestedWorkspaceId, invitation: invitationToken, reset: resetToken } = readCrmLocation(href);
  const oauthConsent = new URL(href).searchParams.get("page") === "oauth-consent";
  const [state, setState] = useState<WorkspaceState>({ workspace: null, context: null, status: "loading" });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loginError, setLoginError] = useState("");
  const [demoInstallation, setDemoInstallation] = useState({ enabled: false, sessionMinutes: 60 });
  const [demoConfigResolved, setDemoConfigResolved] = useState(false);
  const workspace = state.workspace;
  const workspaceId = workspace?.id ?? "";
  const contextResolved = state.status === "ready" && Boolean(state.context) && (!requestedWorkspaceId || requestedWorkspaceId === workspaceId);
  const isAdmin = contextResolved && state.context?.isAdmin === true;
  const permissions = contextResolved ? state.context?.permissions ?? [] : [];
  const isDemo = Boolean(state.context?.demo);

  useEffect(() => { consumeDemoEntryLocale(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ workspace: null, context: null, status: "loading" });
    void (async () => {
      try {
        const [response, demoResponse] = await Promise.all([fetchJson("/auth/me", { signal }), fetchJson("/demo/config", { signal }).catch(() => null)]);
        if (demoResponse?.ok) { const demo = await demoResponse.json() as { enabled: boolean; appKey: string; sessionMinutes: number }; if (!signal.aborted) setDemoInstallation({ enabled: demo.enabled && demo.appKey === "crm", sessionMinutes: demo.sessionMinutes || 60 }); }
        if (!signal.aborted) setDemoConfigResolved(true);
        if (!response.ok) {
          if (!signal.aborted) setState({ workspace: null, context: null, status: response.status === 401 ? "unauthenticated" : "error" });
          return;
        }
        const me = await response.json() as { currentWorkspaceId?: string | null; workspaces?: WorkspaceSummary[] };
        signal.throwIfAborted();
        const workspaces = me.workspaces ?? [];
        const targetId = requestedWorkspaceId || me.currentWorkspaceId || getStoredWorkspaceId();
        const current = workspaces.find((item) => item.id === targetId) ?? (requestedWorkspaceId ? null : workspaces[0]) ?? null;
        if (!current) {
          setState({ workspace: null, context: null, status: requestedWorkspaceId ? "error" : "missing" });
          return;
        }
        if (current.id !== me.currentWorkspaceId) {
          const switched = await fetchJson("/workspaces/switch", { body: { workspaceId: current.id }, csrf: true, method: "POST", signal, workspaceId: current.id });
          if (!switched.ok) throw new Error("workspace_switch_failed");
        }
        const contextResponse = await fetchJson("/crm/context", { signal, workspaceId: current.id });
        if (!contextResponse.ok) {
          if (!signal.aborted) setState({ workspace: null, context: null, status: contextResponse.status === 401 ? "unauthenticated" : "error" });
          return;
        }
        const context = await contextResponse.json() as CrmContext;
        signal.throwIfAborted();
        if (!context.membershipId || typeof context.isAdmin !== "boolean" || !Array.isArray(context.permissions)) throw new Error("invalid_crm_context");
        setStoredWorkspaceId(current.id);
        setState({ workspace: current, context, status: "ready" });
      } catch {
        if (!signal.aborted) setState({ workspace: null, context: null, status: "error" });
      }
    })();
    return () => controller.abort();
  }, [invitationToken, refreshVersion, requestedWorkspaceId]);

  function loadWorkspaceContext() { setRefreshVersion((value) => value + 1); }

  function navigate(page: CrmPage) { navigateCrmPage(page, { workspaceId }); }

  async function handleLogin(input: { email: string; password: string }) {
    setLoginError("");
    try {
      const response = await fetchJson("/auth/login", { body: input, method: "POST" });
      if (!response.ok) { setLoginError("invalid_credentials"); return; }
      loadWorkspaceContext();
    } catch { setLoginError("network_error"); }
  }

  async function handleLogout() {
    await fetchJson("/auth/logout", { csrf: true, method: "POST" }).catch(() => null);
    setState({ workspace: null, context: null, status: "unauthenticated" });
    setStoredWorkspaceId("");
  }

  if (resetToken) {
    return <ResetPasswordScreen token={resetToken} onDone={() => { const url = new URL(window.location.href); url.searchParams.delete("reset"); commitCrmLocation(url, true); loadWorkspaceContext(); }} />;
  }

  if (invitationToken) {
    if (!demoConfigResolved) return <LoadingState label={t("common.loading")} />;
    if (demoInstallation.enabled) return <DemoEntryScreen app="crm" expired={hasDemoMarker()} locale={getLocale()} sessionMinutes={demoInstallation.sessionMinutes} />;
    return <InvitationAcceptScreen token={invitationToken} onAccepted={() => { const url = new URL(window.location.href); url.searchParams.delete("invitation"); commitCrmLocation(url, true); loadWorkspaceContext(); }} />;
  }

  if (state.status === "unauthenticated") {
    if (demoInstallation.enabled || hasDemoMarker()) return <DemoEntryScreen app="crm" expired={hasDemoMarker()} locale={getLocale()} sessionMinutes={demoInstallation.sessionMinutes} />;
    return <LoginScreen error={loginError} onLogin={handleLogin} />;
  }

  if (oauthConsent) {
    if (state.status === "loading") return <LoadingState label={t("common.loading")} />;
    return <OAuthConsent locale={getLocale()} request={fetchJson} />;
  }

  return (
    <div className="scalyns-crm-shell flex h-dvh min-h-0 w-full overflow-hidden bg-surface-canvas text-text-primary">
      <CRMLayout activePage={page} contextResolved={contextResolved} demoExpiresAt={state.context?.demo?.expiresAt ?? null} isAdmin={isAdmin} onLogout={handleLogout} onNavigate={navigate} workspace={workspace} workspaceId={workspaceId}>
        {state.status === "loading" || (state.status === "ready" && !contextResolved) ? (
          <CenteredState
            title={t("state.loading_crm")}
            description={t("state.loading_crm_description")}
          />
        ) : null}
        {state.status === "error" ? (
          <div className="space-y-4">
          <CenteredState
            title={t("state.workspace_error")}
            description={t("state.workspace_error_description")}
            tone="danger"
          />
          <div className="flex justify-center"><Button onClick={loadWorkspaceContext}>{t("common.refresh")}</Button></div>
          </div>
        ) : null}
        {state.status === "missing" ? (
          <CenteredState
            title={t("state.workspace_missing")}
            description={t("state.workspace_missing_description")}
          />
        ) : null}
        {contextResolved && isDemo && isDemoRestrictedCrmPage(page) ? <EmptyState title={text("Unavailable in the demo", "Indisponível na demonstração")} description={text("Administration, invitations and external connections are disabled in this temporary sandbox.", "Administração, convites e conexões externas estão desabilitados neste ambiente temporário.")} action={<Button onClick={() => navigate("dashboard")}>{t("nav.dashboard")}</Button>} /> : null}
        {contextResolved && isAdminCrmPage(page) && !isAdmin && !isDemo ? (
          <EmptyState title={text("Administrator access required", "Acesso administrativo necessário")} description={text("Workspace administration is available only to owners and administrators. Your personal preferences are available below.", "A administração do workspace é exclusiva de proprietários e administradores. Suas preferências pessoais estão disponíveis abaixo.")} action={<Button onClick={() => navigate("preferences")}>{t("nav.preferences")}</Button>} />
        ) : null}
        <PageBoundary key={workspaceId + page}>
        <Suspense fallback={<LoadingState label={t("common.loading")} />}>
        {contextResolved && page === "dashboard" ? (
          <DashboardPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "contacts" ? (
          <ContactsPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "people" ? (
          <PeoplePage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "pipeline" ? (
          <PipelinePage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "acquisition" ? (
          <AcquisitionPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "work-requests" ? (
          <WorkRequestsPage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "activities" ? (
          <ActivitiesPage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "inbox" ? (
          <InboxPage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "email-accounts" && !isDemo ? (
          <EmailAccountsPage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "email-marketing" ? (
          <EmailMarketingPage demo={isDemo} permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "sms-marketing" ? (
          <SmsMarketingPage demo={isDemo} permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && !isDemo && page === "social" ? (
          <SocialOverviewPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && !isDemo && page === "social-posts" ? (
          <SocialPostsPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && !isDemo && page === "social-inbox" ? (
          <SocialInboxPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && !isDemo && page === "social-accounts" ? (
          <SocialAccountsPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "jobber" && !isDemo ? (
          <JobberReconciliationPage workspaceId={workspaceId} onOpenConnectors={() => navigate("connectors")} />
        ) : null}
        {contextResolved && page === "reconciliation" && isAdmin && !isDemo ? (
          <ReconciliationPage workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "automations" ? (
          <AutomationsPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "ai" ? (
          <AiCommunicationPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && isAdmin && page === "settings" && workspace ? (
          <SettingsPage
            isAdmin={isAdmin}
            membershipId={state.context!.membershipId}
            roleKey={state.context!.roleKey}
            onWorkspaceUpdated={loadWorkspaceContext}
            workspace={workspace}
            workspaceId={workspaceId}
          />
        ) : null}
        {contextResolved && isAdmin && page === "connectors" ? (
          <ConnectorsPage isAdmin={isAdmin} workspaceId={workspaceId} />
        ) : null}
        {contextResolved && page === "preferences" ? <PreferencesPage demo={isDemo} workspaceId={workspaceId} /> : null}
        {contextResolved && page === "connections" ? <AccountConnections locale={getLocale()} request={fetchJson} /> : null}
        </Suspense>
        </PageBoundary>
      </CRMLayout>
    </div>
  );
}

class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <Alert tone="danger" title={text("This page could not be loaded", "Não foi possível carregar esta página")}><p>{text("Reload the page to try again.", "Recarregue a página para tentar novamente.")}</p><Button className="mt-3" onClick={() => window.location.reload()}>{t("common.refresh")}</Button></Alert>;
  }
}

function InvitationAcceptScreen(props: { onAccepted: () => void; token: string }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetchJson(`/invitations/${encodeURIComponent(props.token)}/accept`, { body: { name: name.trim() || undefined, password: password || undefined }, method: "POST" });
      if (!response.ok) {
        setError(getApiErrorMessage(await response.json()));
        return;
      }
      const result = await response.json() as { currentWorkspaceId?: string };
      if (result.currentWorkspaceId) {
        setStoredWorkspaceId(result.currentWorkspaceId);
        const url = new URL(window.location.href);
        url.searchParams.set("workspaceId", result.currentWorkspaceId);
        window.history.replaceState(null, "", url);
      }
      props.onAccepted();
    } finally {
      setLoading(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-text-primary"><section className="w-full max-w-md rounded-[28px] bg-surface-panel p-8 shadow-2xl"><div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns</div><h1 className="text-2xl font-semibold tracking-tight">Accept invitation</h1></div></div><p className="mt-5 text-sm leading-6 text-text-muted">Create your user access to join this workspace.</p><form className="mt-6 space-y-4" onSubmit={submit}><label className="block text-sm"><span className="font-medium text-text-primary">Name</span><input autoComplete="name" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" required value={name} onChange={(event) => setName(event.target.value)} /></label><label className="block text-sm"><span className="font-medium text-text-primary">Password</span><input autoComplete="new-password" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}<button className="w-full rounded-xl bg-action px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={loading} type="submit">{loading ? "Accepting..." : "Accept invitation"}</button></form></section></main>;
}

function LoginScreen(props: { error: string; onLogin: (input: { email: string; password: string }) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotNotice, setForgotNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    try {
      await props.onLogin({ email, password });
    } finally {
      setLoading(false);
    }
  }

  async function submitForgot(event: FormEvent) {
    event.preventDefault();
    if (forgotBusy) return;
    setForgotBusy(true);
    setForgotNotice("");
    try {
      const response = await fetchJson("/auth/forgot-password", { body: { email: forgotEmail, sourceApp: "crm" }, method: "POST" });
      setForgotNotice(response.ok
        ? "If an active account exists for this email, we sent a password reset link. Check your inbox and spam folder."
        : "Could not send the reset email. Try again later.");
    } catch {
      setForgotNotice("Could not send the reset email. Try again later.");
    } finally {
      setForgotBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-text-primary">
    <section className="w-full max-w-md rounded-[28px] bg-surface-panel p-8 shadow-2xl">
      <div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns</div><h1 className="text-2xl font-semibold tracking-tight">{forgot ? "Reset password" : "CRM Login"}</h1></div></div>
      <p className="mt-5 text-sm leading-6 text-text-muted">{forgot ? "Enter the email of your active account. If it exists, we will send a link to choose a new password." : "Sign in to access the JSM Cleaning Solutions CRM."}</p>
      {forgot ? <form className="mt-6 space-y-4" onSubmit={submitForgot}>
        <label className="block text-sm"><span className="font-medium text-text-primary">Email</span><input autoComplete="email" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" required type="email" value={forgotEmail} onChange={(event) => setForgotEmail(event.target.value)} /></label>
        {forgotNotice ? <div className={`rounded-xl border px-3 py-2 text-sm ${forgotNotice.startsWith("If an active") ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>{forgotNotice}</div> : null}
        <button className="w-full rounded-xl bg-action px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={forgotBusy} type="submit">{forgotBusy ? "Sending..." : "Send reset link"}</button>
        <button className="w-full text-center text-xs font-medium text-text-muted underline underline-offset-4" disabled={forgotBusy} onClick={() => { setForgot(false); setForgotNotice(""); }} type="button">Back to sign in</button>
      </form> : <form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block text-sm"><span className="font-medium text-text-primary">Email</span><input autoComplete="email" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="block text-sm"><span className="font-medium text-text-primary">Password</span><input autoComplete="current-password" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {props.error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{props.error}</div> : null}
        <button className="w-full rounded-xl bg-action px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={loading} type="submit">{loading ? "Signing in..." : "Sign in"}</button>
        <button className="w-full text-center text-xs font-medium text-text-muted underline underline-offset-4" onClick={() => setForgot(true)} type="button">Forgot password?</button>
      </form>}
    </section>
  </main>;
}

function ResetPasswordScreen(props: { onDone: () => void; token: string }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (password !== confirmation) { setError("The passwords do not match."); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetchJson("/auth/reset-password", { body: { password, token: props.token }, method: "POST" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
        const code = payload.message ?? payload.error;
        setError(code === "invalid_reset_token"
          ? "This reset link is invalid, expired or already used. Request a new link."
          : "Could not reset the password. Try again later.");
        return;
      }
      setDone(true);
    } catch {
      setError("Could not reset the password. Try again later.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-text-primary">
    <section className="w-full max-w-md rounded-[28px] bg-surface-panel p-8 shadow-2xl">
      <div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns</div><h1 className="text-2xl font-semibold tracking-tight">{done ? "Password reset" : "Choose a new password"}</h1></div></div>
      {done ? <>
        <p className="mt-5 text-sm leading-6 text-text-muted">Your password has been reset. Sign in with the new password.</p>
        <button className="mt-6 w-full rounded-xl bg-action px-4 py-3 text-sm font-semibold text-white" onClick={props.onDone} type="button">Back to sign in</button>
      </> : <>
        <p className="mt-5 text-sm leading-6 text-text-muted">Enter a new password for your account. For security, all active sessions will be signed out.</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="block text-sm"><span className="font-medium text-text-primary">New password</span><input autoComplete="new-password" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label className="block text-sm"><span className="font-medium text-text-primary">Confirm new password</span><input autoComplete="new-password" className="mt-1 w-full rounded-xl border border-surface-border px-3 py-2 outline-none focus:border-slate-400" minLength={8} required type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
          {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
          <button className="w-full rounded-xl bg-action px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} type="submit">{busy ? "Resetting..." : "Reset password"}</button>
        </form>
      </>}
    </section>
  </main>;
}

function CenteredState(props: {
  actionHref?: string;
  actionLabel?: string;
  description: string;
  title: string;
  tone?: "danger";
}) {
  return (
    <section
      className={`mx-auto max-w-xl rounded-panel border p-8 text-center shadow-sm ${props.tone === "danger" ? "border-red-200 bg-red-50" : "border-surface-border bg-surface-panel"}`}
    >
      <h2 className="text-xl font-semibold">{props.title}</h2>
      <p className="mt-2 text-sm text-text-muted">{props.description}</p>
      {props.actionHref ? (
        <a
          className="mt-4 inline-block rounded-lg bg-action px-4 py-2 text-sm text-white"
          href={props.actionHref}
        >
          {props.actionLabel}
        </a>
      ) : null}
    </section>
  );
}

function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "error" in payload)
    return String((payload as { error?: unknown }).error);
  if (payload && typeof payload === "object" && "message" in payload)
    return String((payload as { message?: unknown }).message);
  return t("error.request_failed");
}
