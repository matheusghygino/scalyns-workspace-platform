import { assistantRequest, assistantStream, consumeDemoEntryLocale, fetchJson, getLocale, getPublicConfig, getStoredWorkspaceId, hasDemoMarker, loadAccountPreferences, saveAccountPreferences, setLocale, setStoredWorkspaceId, t, type DemoInfo } from "@scalyns/sdk";
import { AccountConnections, Alert, AppearanceControls, AppShell, AppearanceFooterControls, AssistantLauncher, Button, DemoBanner, DemoEntryScreen, EmptyState, Field, Input, LoadingState, OAuthConsent, setTheme, useTheme, type AppShellNavGroup } from "@scalyns/ui";
import { Component, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { canOpenErpPage, isErpOAuthConsent, platformReturnUrl, readErpLocation, resolveErpWorkspace, type ErpPage } from "./erp-location";
import { erpText as text } from "./erp-text";
import { ErpDemoContext } from "./erp-demo";

const CustomersPage = lazy(() => import("./pages/customers-page").then((module) => ({ default: module.CustomersPage })));
const AdministrationPage = lazy(() => import("./pages/administration-page").then((module) => ({ default: module.AdministrationPage })));
const IntegrationsPage = lazy(() => import("./pages/integrations-page").then((module) => ({ default: module.IntegrationsPage })));
const DashboardPage = lazy(() => import("./pages/dashboard-page").then((module) => ({ default: module.DashboardPage })));
const ExpensesPage = lazy(() => import("./pages/expenses-page").then((module) => ({ default: module.ExpensesPage })));
const InventoryPage = lazy(() => import("./pages/inventory-page").then((module) => ({ default: module.InventoryPage })));
const InvoicesPage = lazy(() => import("./pages/invoices-page").then((module) => ({ default: module.InvoicesPage })));
const ItemsPage = lazy(() => import("./pages/items-page").then((module) => ({ default: module.ItemsPage })));
const OrdersPage = lazy(() => import("./pages/orders-page").then((module) => ({ default: module.OrdersPage })));
const QuotesPage = lazy(() => import("./pages/quotes-page").then((module) => ({ default: module.QuotesPage })));
const ReportsPage = lazy(() => import("./pages/reports-page").then((module) => ({ default: module.ReportsPage })));
const SettingsPage = lazy(() => import("./pages/settings-page").then((module) => ({ default: module.SettingsPage })));
const VendorsPage = lazy(() => import("./pages/vendors-page").then((module) => ({ default: module.VendorsPage })));

interface Workspace { id: string; name: string; }
interface Access { workspaceId: string; membershipId?: string; appKeys?: string[]; isAdmin?: boolean; roleKey?: string; features?: { integrationHub?: boolean }; permissions: string[]; demo?: DemoInfo | null; }
interface ErpContext { workspace: Workspace; access: Access; userName: string; userId: string; availableApps: Array<{ key: "crm" | "erp"; label: string }>; }
type Status = "loading" | "ready" | "anonymous" | "denied" | "error";

export function App() {
  const locale = useSyncExternalStore(getLocale.subscribe, getLocale, getLocale);
  const oauthConsent = isErpOAuthConsent(window.location.href);
  useTheme();
  const [location, setLocation] = useState(() => readErpLocation(window.location.href));
  const [context, setContext] = useState<ErpContext | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [demoInstallation, setDemoInstallation] = useState({ enabled: false, sessionMinutes: 60 });
  const [invitationToken] = useState(() => new URLSearchParams(window.location.search).get("invitation"));
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get("reset"));
  const platformUrl = platformReturnUrl(getPublicConfig("platformUrl", import.meta.env.VITE_PLATFORM_URL), window.location.origin, import.meta.env.DEV, context?.workspace.id ?? location.workspaceId);

  useEffect(() => {
    consumeDemoEntryLocale();
    const onBack = () => setLocation(readErpLocation(window.location.href));
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStatus("loading");
    setContext(null);
    void (async () => {
      try {
        const [meResponse, demoResponse] = await Promise.all([fetchJson("/auth/me", { signal }), fetchJson("/demo/config", { signal }).catch(() => null)]);
        if (demoResponse?.ok) { const demo = await demoResponse.json() as { enabled: boolean; appKey: string; sessionMinutes: number }; if (!signal.aborted) setDemoInstallation({ enabled: demo.enabled && demo.appKey === "erp", sessionMinutes: demo.sessionMinutes || 60 }); }
        if (!meResponse.ok) { if (!signal.aborted) setStatus(meResponse.status === 401 ? "anonymous" : "error"); return; }
        const me = await meResponse.json() as { currentWorkspaceId?: string | null; user: { id: string; name: string } };
        const companiesResponse = await fetchJson("/workspaces", { signal });
        if (!companiesResponse.ok) { if (!signal.aborted) setStatus(companiesResponse.status === 401 ? "anonymous" : "error"); return; }
        const companies = await companiesResponse.json() as { workspaces: Array<{ workspace: Workspace }> };
        const workspaceId = resolveErpWorkspace({ availableIds: companies.workspaces.map((entry) => entry.workspace.id), requestedId: location.workspaceId, storedId: getStoredWorkspaceId(), currentId: me.currentWorkspaceId });
        signal.throwIfAborted();
        if (!workspaceId) { setStatus("denied"); return; }
        if (workspaceId !== me.currentWorkspaceId) {
          const switched = await fetchJson("/workspaces/switch", { body: { workspaceId }, csrf: true, method: "POST", workspaceId, signal });
          if (!switched.ok) { if (!signal.aborted) setStatus(switched.status === 401 ? "anonymous" : switched.status === 403 ? "denied" : "error"); return; }
        }
        const appsResponse = await fetchJson(`/workspaces/${encodeURIComponent(workspaceId)}/apps`, { workspaceId, signal });
        if (!appsResponse.ok) { if (!signal.aborted) setStatus(appsResponse.status === 401 ? "anonymous" : appsResponse.status === 403 ? "denied" : "error"); return; }
        const apps = await appsResponse.json() as { apps: Array<{ appKey: string; status: string }>; context?: Access };
        signal.throwIfAborted();
        if (apps.context?.workspaceId !== workspaceId || !Array.isArray(apps.context.permissions)) throw new Error("invalid_context");
        if (typeof apps.context.isAdmin !== "boolean" || typeof apps.context.membershipId !== "string" || !Array.isArray(apps.context.appKeys)) throw new Error("invalid_context");
        if (!apps.apps.some((app) => app.appKey === "erp" && app.status === "enabled") || !apps.context.permissions.includes("app.access.erp.workspace")) { setStatus("denied"); return; }
        const workspace = companies.workspaces.find((entry) => entry.workspace.id === workspaceId)!.workspace;
        const availableApps = apps.apps.filter((app) => app.status === "enabled" && (app.appKey === "crm" || app.appKey === "erp")).map((app) => ({ key: app.appKey as "crm" | "erp", label: app.appKey.toUpperCase() }));
        const next = { workspace, access: apps.context, availableApps, userName: me.user.name, userId: me.user.id };
        setContext(next);
        setStoredWorkspaceId(workspaceId);
        const url = new URL(window.location.href);
        url.searchParams.set("workspaceId", workspaceId);
        window.history.replaceState(null, "", url);
        setStatus("ready");
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    })();
    return () => controller.abort();
  }, [attempt, location.workspaceId]);

  useEffect(() => {
    if (status !== "ready") return;
    const controller = new AbortController();
    void loadAccountPreferences(controller.signal).then((preferences) => {
      if (controller.signal.aborted) return;
      if (preferences.theme) setTheme(preferences.theme);
      if (preferences.locale) setLocale(preferences.locale);
    }).catch(() => {});
    return () => controller.abort();
  }, [status]);

  function navigate(page: ErpPage) {
    const url = new URL(window.location.href);
    url.searchParams.set("page", page);
    if (context) url.searchParams.set("workspaceId", context.workspace.id);
    window.history.pushState(null, "", url);
    setLocation(readErpLocation(url.href));
  }

  async function logout() {
    if (busy) return;
    setBusy(true);
    setActionError(false);
    try {
      const response = await fetchJson("/auth/logout", { csrf: true, method: "POST" });
      if (!response.ok && response.status !== 401) throw new Error("logout_failed");
      setContext(null);
      setStoredWorkspaceId("");
      setStatus("anonymous");
    } catch {
      const response = await fetchJson("/auth/me").catch(() => null);
      if (response?.status === 401) { setContext(null); setStoredWorkspaceId(""); setStatus("anonymous"); }
      else setActionError(true);
    } finally { setBusy(false); }
  }

  const preferences = (compact = false, inline = false) => <AppearanceControls compact={compact} inline={inline} locale={locale} onLocaleChange={setLocale} labels={{ appearance: text("Appearance", "Aparência"), language: t("common.language"), light: text("Light", "Claro"), dark: text("Dark", "Escuro"), system: text("System", "Sistema") }} />;

  if (resetToken) return <ErpResetPassword preferences={preferences(false, true)} token={resetToken} onDone={() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("reset");
    window.history.replaceState(null, "", url);
    setResetToken(null);
    setContext(null);
    setStoredWorkspaceId("");
    setAttempt((value) => value + 1);
  }} />;

  if (status === "anonymous") return invitationToken
    ? <ErpInvitationAccept preferences={preferences(false, true)} token={invitationToken} onAccepted={(workspaceId) => {
      if (workspaceId) {
        setStoredWorkspaceId(workspaceId);
        const url = new URL(window.location.href);
        url.searchParams.set("workspaceId", workspaceId);
        url.searchParams.delete("invitation");
        window.history.replaceState(null, "", url);
      }
      setAttempt((value) => value + 1);
    }} />
    : demoInstallation.enabled || hasDemoMarker() ? <DemoEntryScreen app="erp" expired={hasDemoMarker()} locale={locale} sessionMinutes={demoInstallation.sessionMinutes} /> : <ErpLogin preferences={preferences(false, true)} platformUrl={platformUrl} onAuthenticated={() => setAttempt((value) => value + 1)} />;

  if (oauthConsent && status !== "loading") return <OAuthConsent locale={locale} request={fetchJson} />;
  const resolvingCompany = status === "loading" || status === "ready" && Boolean(location.workspaceId) && location.workspaceId !== context?.workspace.id;
  if (status !== "ready" || !context || resolvingCompany) return <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-surface-canvas p-6 text-center text-text-primary">
    <div className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns ERP</div>
    {resolvingCompany ? <div role="status"><LoadingState label={t("common.loading")} /></div> : <>
      <EmptyState title={status === "denied" ? text("ERP access unavailable", "Acesso ao ERP indisponível") : text("Could not open the ERP", "Não foi possível abrir o ERP")} description={status === "denied" ? text("Check the company in this link and ask the administrator to confirm your access to the ERP.", "Confira a empresa deste link e solicite ao administrador a confirmação do seu acesso ao ERP.") : text("Check your connection and the installation's API, then try again.", "Verifique sua conexão e a API da instalação e tente novamente.")} />
      <div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setAttempt((value) => value + 1)} variant="primary">{text("Try again", "Tentar novamente")}</Button><Button disabled={busy} onClick={() => void logout()}>{t("common.sign_out")}</Button></div>
      {platformUrl ? <a className="text-sm text-brand underline underline-offset-4" href={platformUrl}>{text("Back to Workspace", "Voltar ao Workspace")}</a> : null}
    </>}
    {actionError ? <Alert tone="danger">{text("Could not sign out. Try again.", "Não foi possível sair. Tente novamente.")}</Alert> : null}
    {preferences(false, true)}
  </main>;

  const canAdmin = Boolean(context.access.isAdmin && context.access.permissions.includes("memberships.read.workspace"));
  const canReadIntegrations = Boolean(context.access.isAdmin && context.access.features?.integrationHub && context.access.permissions.includes("integrations.read.workspace"));
  const canManageIntegrations = Boolean(context.access.isAdmin && context.access.permissions.includes("integrations.manage.workspace"));
  const groups = navigationGroups({ canAdmin, canIntegrations: canReadIntegrations, isDemo: Boolean(context.access.demo) }).map((group) => ({ ...group, items: group.items.filter((item) => canOpenErpPage(item.page, context.access.permissions)) })).filter((group) => group.items.length > 0);
  const pageAllowed = canOpenErpPage(location.page, context.access.permissions);
  const mobilePages = (["dashboard", "customers", "quotes", "invoices"] as ErpPage[]).filter((page) => groups.some((group) => group.items.some((item) => item.page === page)));

  return <ErpDemoContext.Provider value={context.access.demo ?? null}><AppShell activePage={location.page} appName="ERP" assistant={context.access.demo ? undefined : <AssistantLauncher enabled={location.page !== "dashboard"} locale={locale} request={assistantRequest} stream={assistantStream} workspaceId={context.workspace.id} workspaceName={context.workspace.name} />} banner={context.access.demo ? <DemoBanner expiresAt={context.access.demo.expiresAt} locale={locale} onEnd={() => void logout()} busy={busy} /> : null} groups={groups} labels={{ close: t("common.close"), collapse: t("nav.collapse_sidebar"), expand: t("nav.expand_sidebar"), menu: t("common.menu"), navigation: text("Main navigation", "Navegação principal"), quickNavigation: text("Quick navigation", "Navegação rápida"), skipToContent: text("Skip to content", "Ir para o conteúdo") }} logoSrc="/logo_scalyns.png" mobilePages={mobilePages} onNavigate={navigate} sidebarStorageKey="scalyns.erp.sidebar.collapsed" workspaceId={context.workspace.id} workspaceName={context.workspace.name}
    footer={(collapsed) => <>
      {!collapsed ? <div className="truncate rounded-lg bg-surface-canvas px-3 py-2 text-xs font-semibold text-text-muted">{context.userName}</div> : null}
      <AppearanceFooterControls compact={collapsed} labels={{ dark: text("Dark theme", "Tema escuro"), language: t("common.language"), light: text("Light theme", "Tema claro"), switchToDark: text("Switch to dark theme", "Mudar para tema escuro"), switchToLight: text("Switch to light theme", "Mudar para tema claro") }} locale={locale} onLocaleChange={(next) => { setLocale(next); void saveAccountPreferences({ locale: next }).catch(() => {}); }} onThemeChange={(theme) => { void saveAccountPreferences({ theme }).catch(() => {}); }} />
      {platformUrl && !collapsed && !context.access.demo ? <a className="block rounded-lg border border-surface-border px-3 py-2 text-center text-xs font-medium text-text-muted hover:bg-surface-panel-muted" href={platformUrl}>{text("Workspace", "Workspace")}</a> : null}
      <Button className="w-full" disabled={busy} onClick={() => void logout()} size="sm">{t("common.sign_out")}</Button>
    </>}
  >
    {actionError ? <Alert className="mb-4" tone="danger">{text("Could not sign out. Try again.", "Não foi possível sair. Tente novamente.")}</Alert> : null}
    {!pageAllowed ? <EmptyState title={text("Permission required", "Permissão necessária")} description={text("Your role does not allow this ERP area. Select an available destination or contact the workspace administrator.", "Seu perfil não permite acessar esta área do ERP. Selecione um destino disponível ou fale com o administrador do workspace.")} />
      : <PageBoundary key={context.workspace.id + location.page}><Suspense fallback={<LoadingState label={t("common.loading")} />}><div className={`mx-auto max-w-7xl ${["dashboard", "customers", "vendors", "items", "quotes", "expenses"].includes(location.page) ? "" : "erp-legacy-content"}`}><ErpContent access={context.access} availableApps={context.availableApps} canManageIntegrations={canManageIntegrations} page={location.page} permissions={context.access.permissions} userId={context.userId} workspaceId={context.workspace.id} /></div></Suspense></PageBoundary>}
  </AppShell></ErpDemoContext.Provider>;
}

function ErpContent({ access, availableApps, canManageIntegrations, page, permissions, workspaceId, userId }: { access: Access; availableApps: Array<{ key: "crm" | "erp"; label: string }>; canManageIntegrations: boolean; page: ErpPage; permissions: string[]; workspaceId: string; userId: string }) {
  switch (page) {
    case "connections": return <AccountConnections locale={getLocale()} request={fetchJson} />;
    case "administration": return <AdministrationPage actorMembershipId={access.membershipId ?? ""} apps={availableApps} canManage={Boolean(access.isAdmin)} isOwner={access.roleKey === "owner"} workspaceId={workspaceId} />;
    case "integrations": return <IntegrationsPage canManage={canManageIntegrations} canRead={Boolean(access.isAdmin && access.features?.integrationHub && permissions.includes("integrations.read.workspace"))} workspaceId={workspaceId} />;
    case "customers": return <CustomersPage permissions={permissions} workspaceId={workspaceId} />;
    case "vendors": return <VendorsPage permissions={permissions} workspaceId={workspaceId} />;
    case "items": return <ItemsPage permissions={permissions} workspaceId={workspaceId} />;
    case "inventory": return <InventoryPage workspaceId={workspaceId} />;
    case "quotes": return <QuotesPage permissions={permissions} workspaceId={workspaceId} />;
    case "orders": return <OrdersPage workspaceId={workspaceId} />;
    case "invoices": return <InvoicesPage workspaceId={workspaceId} />;
    case "expenses": return <ExpensesPage permissions={permissions} workspaceId={workspaceId} />;
    case "reports": return <ReportsPage workspaceId={workspaceId} />;
    case "settings": return <SettingsPage workspaceId={workspaceId} />;
    default: return <DashboardPage permissions={permissions} userId={userId} workspaceId={workspaceId} />;
  }
}

function navigationGroups(options: { canAdmin: boolean; canIntegrations: boolean; isDemo: boolean }): AppShellNavGroup<ErpPage>[] {
  return [
    { id: "home", label: text("Home", "Início"), items: [{ page: "dashboard", label: t("nav.dashboard"), icon: "home" }] },
    { id: "records", label: text("Records", "Cadastros"), items: [{ page: "customers", label: t("erp.customers"), icon: "contacts" }, { page: "vendors", label: t("erp.vendors"), icon: "people" }, { page: "items", label: t("erp.products_services"), icon: "apps" }] },
    { id: "sales", label: text("Sales", "Vendas"), items: [{ page: "quotes", label: t("erp.quotes_list"), icon: "requests" }, { page: "orders", label: t("erp.orders_list"), icon: "inbox" }, { page: "invoices", label: t("erp.invoices_list"), icon: "erp" }] },
    { id: "operations", label: text("Operations", "Operações"), items: [{ page: "inventory", label: t("erp.inventory"), icon: "apps" }] },
    { id: "finance", label: text("Finance", "Financeiro"), items: [{ page: "expenses", label: t("erp.expenses"), icon: "activity" }, { page: "reports", label: t("erp.reports"), icon: "erp" }] },
    ...(!options.isDemo ? [{ id: "account", label: text("Account", "Conta"), items: [{ page: "connections" as const, label: text("Account connections", "Conexões da conta"), icon: "connectors" }] }] : []),
    { id: "admin", label: text("Administration", "Administração"), items: [
      { page: "settings", label: t("nav.settings"), icon: "settings" },
      ...(options.canAdmin ? [{ page: "administration" as const, label: text("Teams & access", "Times e acessos"), icon: "people" }] : []),
      ...(options.canIntegrations ? [{ page: "integrations" as const, label: text("Integrations", "Integrações"), icon: "connectors" }] : []),
    ] },
  ];
}

function ErpInvitationAccept(props: { preferences: ReactNode; token: string; onAccepted: (workspaceId?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const password = String(data.get("password") ?? "");
    setBusy(true); setError("");
    try {
      const response = await fetchJson(`/invitations/${encodeURIComponent(props.token)}/accept`, { body: { name: name || undefined, password: password || undefined }, method: "POST" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
        setError(payload.message ?? payload.error ?? "invalid_invitation");
        return;
      }
      const result = await response.json() as { currentWorkspaceId?: string };
      props.onAccepted(result.currentWorkspaceId);
    } catch { setError("network_error"); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface-canvas p-5 text-text-primary">
    <section className="w-full max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm sm:p-8">
      <div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns ERP</p><h1 className="text-2xl font-semibold tracking-tight">{text("Accept invitation", "Aceitar convite")}</h1></div></div>
      <p className="mt-4 text-sm leading-6 text-text-muted">{text("Confirm your name and password to join this workspace.", "Confirme seu nome e senha para entrar neste workspace.")}</p>
      <form className="mt-5 space-y-4" onSubmit={submit}>
        <Field label={text("Name", "Nome")}><Input autoComplete="name" disabled={busy} name="name" /></Field>
        <Field label={text("Password", "Senha")}><Input autoComplete="current-password" disabled={busy} minLength={8} name="password" required type="password" /></Field>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button className="w-full" disabled={busy} type="submit" variant="primary">{busy ? text("Accepting…", "Aceitando…") : text("Accept invitation", "Aceitar convite")}</Button>
      </form>
    </section>
    {props.preferences}
  </main>;
}

function ErpResetPassword({ onDone, preferences, token }: { onDone: () => void; preferences: ReactNode; token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const lock = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirmation = String(data.get("confirmPassword") ?? "");
    if (password !== confirmation) { setError(text("The passwords do not match.", "As senhas não coincidem.")); return; }
    lock.current = true; setBusy(true); setError("");
    try {
      const response = await fetchJson("/auth/reset-password", { method: "POST", body: { password, token } });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
        const code = payload.message ?? payload.error;
        setError(code === "invalid_reset_token"
          ? text("This reset link is invalid, expired or already used. Request a new link.", "Este link de redefinição é inválido, expirou ou já foi utilizado. Solicite um novo link.")
          : text("Could not reset the password. Try again later.", "Não foi possível redefinir a senha. Tente novamente mais tarde."));
        return;
      }
      setDone(true);
    } catch {
      setError(text("Could not reset the password. Try again later.", "Não foi possível redefinir a senha. Tente novamente mais tarde."));
    } finally { lock.current = false; setBusy(false); }
  }
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface-canvas p-5 text-text-primary">
    <section className="w-full max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns ERP</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{done ? text("Password reset", "Senha redefinida") : text("Choose a new password", "Escolha uma nova senha")}</h1>
      {done ? <>
        <p className="mt-3 text-sm leading-6 text-text-muted">{text("Your password has been reset. Sign in with the new password.", "Sua senha foi redefinida. Entre com a nova senha.")}</p>
        <Button className="mt-6 w-full" onClick={onDone} type="button" variant="primary">{text("Back to sign in", "Voltar para entrar")}</Button>
      </> : <>
        <p className="mt-3 text-sm leading-6 text-text-muted">{text("Enter a new password for your account. For security, all active sessions will be signed out.", "Informe uma nova senha para sua conta. Por segurança, todas as sessões ativas serão encerradas.")}</p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <Field label={text("New password", "Nova senha")}><Input autoComplete="new-password" disabled={busy} minLength={8} name="password" required type="password" /></Field>
          <Field label={text("Confirm new password", "Confirmar nova senha")}><Input autoComplete="new-password" disabled={busy} minLength={8} name="confirmPassword" required type="password" /></Field>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Button className="w-full" disabled={busy} type="submit" variant="primary">{busy ? t("common.loading") : text("Reset password", "Redefinir senha")}</Button>
        </form>
      </>}
    </section>
    {preferences}
  </main>;
}

function ErpLogin({ onAuthenticated, platformUrl, preferences }: { onAuthenticated: () => void; platformUrl: string | null; preferences: ReactNode }) {
  const [setup, setSetup] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"credentials" | "network" | "setup" | "validation" | null>(null);
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    if (forgot) {
      lock.current = true; setBusy(true); setError(null); setNotice("");
      try {
        const response = await fetchJson("/auth/forgot-password", { method: "POST", body: { email, sourceApp: "erp" } });
        setNotice(response.ok
          ? text("If an active account exists for this email, we sent a password reset link. Check your inbox and spam folder.", "Se existir uma conta ativa para este e-mail, enviamos um link de redefinição de senha. Verifique a caixa de entrada e o spam.")
          : text("Could not send the reset email. Try again later.", "Não foi possível enviar o e-mail de redefinição. Tente novamente mais tarde."));
      } catch {
        setNotice(text("Could not send the reset email. Try again later.", "Não foi possível enviar o e-mail de redefinição. Tente novamente mais tarde."));
      } finally { lock.current = false; setBusy(false); }
      return;
    }
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    const workspaceName = String(data.get("workspaceName") ?? "").trim();
    if (setup && (!name || !workspaceName)) { setError("validation"); return; }
    lock.current = true; setBusy(true); setError(null); setNotice("");
    try {
      const response = await fetchJson(setup ? "/auth/register-owner" : "/auth/login", { method: "POST", body: setup ? { email, password, name, workspaceName } : { email, password } });
      if (!response.ok) { setError(response.status === 409 && setup ? "setup" : response.status === 400 ? "validation" : response.status === 401 ? "credentials" : "network"); return; }
      if (setup) {
        const result = await response.json() as { currentWorkspace: { id: string } };
        setStoredWorkspaceId(result.currentWorkspace.id);
        const url = new URL(window.location.href);
        url.searchParams.delete("workspaceId");
        window.history.replaceState(null, "", url);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
      onAuthenticated();
    } catch { setError("network"); }
    finally { lock.current = false; setBusy(false); }
  }
  return <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-surface-canvas p-5 text-text-primary">
    <section className="w-full max-w-md rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-text-muted">Scalyns ERP</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{forgot ? text("Reset your password", "Redefinir sua senha") : setup ? text("Set up this ERP", "Configure este ERP") : text("Sign in to the ERP", "Entre no ERP")}</h1>
      <p className="mt-3 text-sm leading-6 text-text-muted">{forgot ? text("Enter the email of your active account. If it exists, we will send a link to choose a new password.", "Informe o e-mail da sua conta ativa. Se ela existir, enviaremos um link para escolher uma nova senha.") : setup ? text("Create the owner and company for a new installation. Setup is disabled once a company exists.", "Crie o proprietário e a empresa de uma instalação nova. A configuração é bloqueada quando já existe uma empresa.") : text("Use your Scalyns account to access this installation's ERP.", "Use sua conta Scalyns para acessar o ERP desta instalação.")}</p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        {setup && !forgot ? <Field label={text("Your name", "Seu nome")}><Input autoComplete="name" disabled={busy} name="name" required /></Field> : null}
        <Field label={text("Email", "E-mail")}><Input autoComplete="email" disabled={busy} name="email" required type="email" /></Field>
        {!forgot ? <Field label={text("Password", "Senha")}><Input autoComplete={setup ? "new-password" : "current-password"} disabled={busy} minLength={setup ? 8 : 1} name="password" required type="password" /></Field> : null}
        {setup && !forgot ? <Field label={text("Company name", "Nome da empresa")}><Input autoComplete="organization" disabled={busy} name="workspaceName" required /></Field> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {error ? <Alert tone="danger">{error === "credentials" ? text("The email or password is incorrect.", "O e-mail ou a senha estão incorretos.") : error === "setup" ? text("This installation is already configured. Sign in with an existing account.", "Esta instalação já foi configurada. Entre com uma conta existente.") : error === "validation" ? text("Check the information entered and try again.", "Confira as informações preenchidas e tente novamente.") : text("Could not reach the server. Try again.", "Não foi possível acessar o servidor. Tente novamente.")}</Alert> : null}
        <Button className="w-full" disabled={busy} type="submit" variant="primary">{busy ? t("common.loading") : forgot ? text("Send reset link", "Enviar link de redefinição") : setup ? text("Create owner and company", "Criar proprietário e empresa") : text("Sign in", "Entrar")}</Button>
      </form>
      {forgot ? <div className="mt-5 border-t border-surface-border pt-4 text-center"><Button disabled={busy} onClick={() => { setForgot(false); setError(null); setNotice(""); }} size="sm" variant="ghost">{text("Back to sign in", "Voltar para entrar")}</Button></div>
        : !platformUrl ? <div className="mt-5 border-t border-surface-border pt-4 text-center"><Button disabled={busy} onClick={() => { setSetup(!setup); setError(null); setNotice(""); }} size="sm" variant="ghost">{setup ? text("Back to sign in", "Voltar para entrar") : text("First installation setup", "Configurar primeira instalação")}</Button>{!setup ? <Button disabled={busy} onClick={() => { setForgot(true); setError(null); setNotice(""); }} size="sm" variant="ghost">{text("Forgot password?", "Esqueceu a senha?")}</Button> : null}</div>
          : <div className="mt-5 border-t border-surface-border pt-4 text-center">{setup ? <Button disabled={busy} onClick={() => { setSetup(false); setError(null); setNotice(""); }} size="sm" variant="ghost">{text("Back to sign in", "Voltar para entrar")}</Button> : <Button disabled={busy} onClick={() => { setForgot(true); setError(null); setNotice(""); }} size="sm" variant="ghost">{text("Forgot password?", "Esqueceu a senha?")}</Button>}</div>}
      {platformUrl ? <a className="mt-5 block text-center text-sm text-brand underline underline-offset-4" href={platformUrl}>{text("Back to Workspace", "Voltar ao Workspace")}</a> : null}
    </section>
    {preferences}
  </main>;
}

class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    return this.state.failed ? <Alert tone="danger"><p>{text("This page could not be loaded. Reload to try again.", "Não foi possível carregar esta página. Recarregue para tentar novamente.")}</p><Button className="mt-3" onClick={() => window.location.reload()}>{text("Reload", "Recarregar")}</Button></Alert> : this.props.children;
  }
}
