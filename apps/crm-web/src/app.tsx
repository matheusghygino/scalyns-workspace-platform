import {
  fetchJson,
  getStoredWorkspaceId,
  setStoredWorkspaceId,
  setLocale,
  getLocale,
  t,
} from "@scalyns/sdk";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { ActivitiesPage } from "./pages/activities-page";
import { AutomationsPage } from "./pages/automations-page";
import { ConnectorsPage } from "./pages/connectors-page";
import { DashboardPage } from "./pages/dashboard-page";
import { EmailPage } from "./pages/email-page";
import { JobberReconciliationPage } from "./pages/jobber-reconciliation-page";
import { PeoplePage } from "./pages/people-page";
import { PipelinePage } from "./pages/pipeline-page";
import { SettingsPage } from "./pages/settings-page";

type CrmPage =
  | "dashboard"
  | "contacts"
  | "people"
  | "pipeline"
  | "activities"
  | "email"
  | "jobber"
  | "automations"
  | "settings"
  | "connectors";
type ContactTab = "people" | "organizations";
type DrawerMode =
  | "view-contact"
  | "edit-contact"
  | "new-contact"
  | "view-organization"
  | "edit-organization"
  | "new-organization"
  | "manage-fields";
type FieldDataType = "text" | "number" | "date" | "boolean" | "select";

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
}
interface UserSummary {
  email?: string | null;
  id?: string | null;
  name?: string | null;
}
interface EmailRow {
  email: string;
  isPrimary?: boolean;
  label?: string | null;
}
interface PhoneRow {
  isPrimary?: boolean;
  label?: string | null;
  phone: string;
}
interface AddressRecord {
  city?: string | null;
  country?: string | null;
  isPrimary?: boolean;
  label?: string | null;
  postalCode?: string | null;
  state?: string | null;
  street?: string | null;
}
interface ContactRecord {
  createdAt?: string;
  customFields?: Record<string, unknown>;
  firstName?: string | null;
  fullName?: string | null;
  id: string;
  lastName?: string | null;
  organizationId?: string | null;
  ownerMembershipId?: string | null;
  primaryEmail?: string | null;
  primaryPhone?: string | null;
  type: "person" | "organization";
  updatedAt?: string;
}
interface OrganizationRecord {
  createdAt?: string;
  createdBy?: UserSummary | null;
  customFields?: Record<string, unknown>;
  domain?: string | null;
  emails?: EmailRow[];
  id: string;
  name: string;
  ownerMembershipId?: string | null;
  phones?: PhoneRow[];
  primaryEmail?: string | null;
  primaryPhone?: string | null;
  updatedAt?: string;
}
interface ContactListItem {
  contact: ContactRecord;
  createdBy?: UserSummary | null;
  organization?: OrganizationRecord | null;
  primaryAddress?: AddressRecord | null;
  tags?: string[];
}
interface ContactDetail extends ContactListItem {
  addresses?: AddressRecord[];
  emails?: EmailRow[];
  phones?: PhoneRow[];
  tags?: string[];
}
interface FieldDefinition {
  dataType: string;
  description?: string | null;
  id: string;
  isRequired?: boolean;
  isSystem?: boolean;
  key: string;
  label: string;
  options?: unknown;
  order?: number;
}
interface DuplicateWarning {
  duplicates: unknown[];
  mode: "contact" | "organization";
  payload: Record<string, unknown>;
}
interface OrganizationDraft {
  name: string;
}
interface CsvImportDraft {
  csv: string;
  headers: string[];
}

const fieldTypes: FieldDataType[] = ["text", "number", "date", "boolean", "select"];
const pageStorageKey = "scalyns_crm_page";
const crmPages: CrmPage[] = [
  "dashboard",
  "contacts",
  "people",
  "pipeline",
  "activities",
  "email",
  "jobber",
  "automations",
  "settings",
  "connectors",
];

export function App() {
  const invitationToken = new URLSearchParams(window.location.search).get("invitation");
  const [page, setPage] = useState<CrmPage>(() => {
    const urlPage = new URLSearchParams(window.location.search).get("page");
    if (isCrmPage(urlPage)) return urlPage;
    const storedPage = localStorage.getItem(pageStorageKey);
    return isCrmPage(storedPage) ? storedPage : "contacts";
  });
  const [pipelineOpenVersion, setPipelineOpenVersion] = useState(0);
  const setPageAndPersist = (p: CrmPage) => {
    if (p === "pipeline") {
      if (workspaceId) localStorage.removeItem(`scalyns.crm.pipeline.${workspaceId}`);
      setPipelineOpenVersion((value) => value + 1);
    }
    setPage(p);
    localStorage.setItem(pageStorageKey, p);
    const url = new URL(window.location.href);
    url.searchParams.set("page", p);
    window.history.replaceState(null, "", url.toString());
  };
  const [workspaceId, setWorkspaceId] = useState(() => {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get("workspaceId") ?? getStoredWorkspaceId();
  });
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [workspaceStatus, setWorkspaceStatus] = useState<"loading" | "ready" | "missing" | "error" | "unauthenticated">(
    "loading",
  );
  const [loginError, setLoginError] = useState("");

  useEffect(() => {
    void loadWorkspaceContext();
  }, []);

  async function loadWorkspaceContext() {
    setWorkspaceStatus("loading");
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlWsId = urlParams.get("workspaceId");
      if (urlWsId) {
        setStoredWorkspaceId(urlWsId);
        await fetchJson("/workspaces/switch", {
          body: { workspaceId: urlWsId },
          csrf: true,
          method: "POST",
          workspaceId: urlWsId,
        });
      }
    } catch {
      /* non-critical: session switch may already be correct */
    }
    try {
      const response = await fetchJson("/auth/me");
      const mePayload = (await response.json()) as {
        currentWorkspaceId?: string | null;
        permissions?: string[];
        workspaces?: Array<WorkspaceSummary>;
      };
      if (!response.ok) {
        if (response.status === 401) {
          setWorkspaceStatus("unauthenticated");
          return;
        }
        setWorkspaceStatus("error");
        return;
      }
      const workspaces = mePayload.workspaces ?? [];
      const urlParams = new URLSearchParams(window.location.search);
      const urlWsId = urlParams.get("workspaceId");
      const storedId = getStoredWorkspaceId();
      const sessionWsId = mePayload.currentWorkspaceId;
      const targetId = urlWsId ?? sessionWsId ?? storedId;
      const current = workspaces.find((item) => item.id === targetId) ?? workspaces[0] ?? null;
      if (!current) {
        setWorkspace(null);
        setWorkspaceId("");
        setStoredWorkspaceId("");
        setWorkspaceStatus("missing");
        return;
      }
      setWorkspace(current);
      setWorkspaceId(current.id);
      setStoredWorkspaceId(current.id);
      setPermissions(mePayload.permissions ?? []);
      setWorkspaceStatus("ready");
    } catch {
      setWorkspaceStatus("error");
    }
  }

  async function handleLogin(input: { email: string; password: string }) {
    setLoginError("");
    const response = await fetchJson("/auth/login", { body: input, method: "POST" });
    if (!response.ok) {
      setLoginError("Invalid email or password.");
      return;
    }
    await loadWorkspaceContext();
  }

  async function handleLogout() {
    await fetchJson("/auth/logout", { csrf: true, method: "POST" }).catch(() => null);
    setWorkspace(null);
    setPermissions([]);
    setWorkspaceId("");
    setStoredWorkspaceId("");
    setWorkspaceStatus("unauthenticated");
  }

  if (invitationToken) {
    return <InvitationAcceptScreen token={invitationToken} onAccepted={() => { const url = new URL(window.location.href); url.searchParams.delete("invitation"); window.history.replaceState(null, "", url.toString()); void loadWorkspaceContext(); }} />;
  }

  if (workspaceStatus === "unauthenticated") {
    return <LoginScreen error={loginError} onLogin={handleLogin} />;
  }

  return (
    <div className="flex min-h-screen bg-surface-canvas text-slate-950">
      <CRMLayout activePage={page} onLogout={handleLogout} onNavigate={setPageAndPersist} workspace={workspace} workspaceId={workspaceId}>
        {workspaceStatus === "loading" ? (
          <CenteredState
            title={t("state.loading_crm")}
            description={t("state.loading_crm_description")}
          />
        ) : null}
        {workspaceStatus === "error" ? (
          <CenteredState
            title={t("state.workspace_error")}
            description={t("state.workspace_error_description")}
            tone="danger"
          />
        ) : null}
        {workspaceStatus === "missing" ? (
          <CenteredState
            title={t("state.workspace_missing")}
            description={t("state.workspace_missing_description")}
          />
        ) : null}
        {workspaceStatus === "ready" && page === "dashboard" ? (
          <DashboardPage workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "contacts" ? (
          <ContactsPage permissions={permissions} workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "people" ? (
          <PeoplePage workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "pipeline" ? (
          <PipelinePage permissions={permissions} resetToken={pipelineOpenVersion} workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "activities" ? (
          <ActivitiesPage workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "email" ? (
          <EmailPage workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "jobber" ? (
          <JobberReconciliationPage workspaceId={workspaceId} onOpenConnectors={() => setPageAndPersist("connectors")} />
        ) : null}
        {workspaceStatus === "ready" && page === "automations" ? (
          <AutomationsPage workspaceId={workspaceId} />
        ) : null}
        {workspaceStatus === "ready" && page === "settings" && workspace ? (
          <SettingsPage
            onWorkspaceUpdated={loadWorkspaceContext}
            workspace={workspace}
            workspaceId={workspaceId}
          />
        ) : null}
        {workspaceStatus === "ready" && page === "connectors" ? (
          <ConnectorsPage workspaceId={workspaceId} />
        ) : null}
      </CRMLayout>
    </div>
  );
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
      props.onAccepted();
    } finally {
      setLoading(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-950"><section className="w-full max-w-md rounded-[28px] bg-white p-8 shadow-2xl"><div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Scalyns</div><h1 className="text-2xl font-semibold tracking-tight">Accept invitation</h1></div></div><p className="mt-5 text-sm leading-6 text-slate-600">Create your user access to join this workspace.</p><form className="mt-6 space-y-4" onSubmit={submit}><label className="block text-sm"><span className="font-medium text-slate-700">Name</span><input autoComplete="name" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-slate-400" required value={name} onChange={(event) => setName(event.target.value)} /></label><label className="block text-sm"><span className="font-medium text-slate-700">Password</span><input autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-slate-400" minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}<button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={loading} type="submit">{loading ? "Accepting..." : "Accept invitation"}</button></form></section></main>;
}

function isCrmPage(value: string | null): value is CrmPage {
  return crmPages.includes(value as CrmPage);
}

function CRMLayout(props: {
  activePage: CrmPage;
  children: ReactNode;
  onLogout: () => void;
  onNavigate: (page: CrmPage) => void;
  workspace: WorkspaceSummary | null;
  workspaceId: string;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [jobberConnected, setJobberConnected] = useState(false);
  useEffect(() => {
    if (!props.workspaceId) { setJobberConnected(false); return; }
    fetchJson("/connectors/configs", { workspaceId: props.workspaceId })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = await response.json() as { configs?: Array<{ connectorKey: string; status: string }> };
        setJobberConnected((payload.configs ?? []).some((config) => config.connectorKey === "jobber" && config.status === "connected"));
      })
      .catch(() => setJobberConnected(false));
  }, [props.workspaceId]);
  const sidebarItems: Array<{ label: string; page: CrmPage }> = [
    { label: t("nav.dashboard"), page: "dashboard" },
    { label: t("nav.contacts"), page: "contacts" },
    { label: t("nav.people"), page: "people" },
    { label: t("nav.pipeline"), page: "pipeline" },
    { label: t("nav.activities"), page: "activities" },
    { label: "Email", page: "email" },
    ...(jobberConnected ? [{ label: "Jobber Ops", page: "jobber" as CrmPage }] : []),
    { label: t("nav.automations"), page: "automations" },
    { label: t("nav.settings"), page: "settings" },
    { label: t("nav.connectors"), page: "connectors" },
  ];
  const primaryMobileItems = sidebarItems.filter((item) => ["dashboard", "pipeline", "contacts", "email"].includes(item.page));
  const activeLabel = sidebarItems.find((item) => item.page === props.activePage)?.label ?? "CRM";
  function navigate(page: CrmPage) {
    props.onNavigate(page);
    setMobileMenuOpen(false);
  }
  return (
    <>
      <aside className="hidden w-64 shrink-0 flex-col border-r border-surface-border bg-surface-panel p-4 lg:flex">
        <div>
          <div className="flex items-center gap-3">
            <img alt="Scalyns" className="h-10 w-10 rounded-xl object-contain" src="/logo_scalyns.png" />
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Scalyns</div>
              <div className="text-lg font-semibold">CRM</div>
            </div>
          </div>
          {props.workspace ? (
            <div className="mt-1 truncate text-xs text-slate-500">{props.workspace.name}</div>
          ) : null}
        </div>
        <nav className="mt-6 space-y-1">
          {sidebarItems.map((item) => (
            <button
              className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${props.activePage === item.page ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              key={item.page}
              type="button"
              onClick={() => navigate(item.page)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-2">
          <button className="block w-full rounded-lg border border-surface-border px-3 py-2 text-center text-xs text-slate-600 hover:bg-slate-50" type="button" onClick={props.onLogout}>Sign out</button>
        </div>
      </aside>
      <header className="fixed inset-x-0 top-0 z-40 flex h-16 items-center justify-between border-b border-surface-border bg-white/95 px-4 shadow-sm backdrop-blur lg:hidden">
        <button className="rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold text-slate-700" type="button" onClick={() => setMobileMenuOpen(true)}>
          Menu
        </button>
        <div className="min-w-0 text-center">
          <div className="truncate text-sm font-semibold text-slate-950">{activeLabel}</div>
          {props.workspace ? <div className="truncate text-xs text-slate-500">{props.workspace.name}</div> : null}
        </div>
        <img alt="Scalyns" className="h-9 w-9 rounded-xl object-contain" src="/logo_scalyns.png" />
      </header>
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-slate-950/40" type="button" aria-label="Close menu" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative flex h-full w-80 max-w-[86vw] flex-col bg-white p-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <img alt="Scalyns" className="h-10 w-10 rounded-xl object-contain" src="/logo_scalyns.png" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Scalyns</div>
                  <div className="truncate text-lg font-semibold">CRM</div>
                </div>
              </div>
              <button className="rounded-xl border border-surface-border px-3 py-2 text-sm text-slate-600" type="button" onClick={() => setMobileMenuOpen(false)}>Close</button>
            </div>
            {props.workspace ? <div className="mt-2 truncate text-xs text-slate-500">{props.workspace.name}</div> : null}
            <nav className="mt-6 space-y-1 overflow-y-auto">
              {sidebarItems.map((item) => (
                <button
                  className={`block w-full rounded-xl px-3 py-3 text-left text-sm ${props.activePage === item.page ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
                  key={item.page}
                  type="button"
                  onClick={() => navigate(item.page)}
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <button className="mt-auto block w-full rounded-xl border border-surface-border px-3 py-3 text-center text-sm text-slate-600 hover:bg-slate-50" type="button" onClick={props.onLogout}>Sign out</button>
          </aside>
        </div>
      ) : null}
      <LanguageSwitcher />
      <main className="min-w-0 flex-1 overflow-auto pb-20 pt-16 lg:pb-0 lg:pt-0">
        <section className="p-3 sm:p-5 lg:p-8">{props.children}</section>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-surface-border bg-white/95 px-2 py-2 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        {primaryMobileItems.map((item) => (
          <button
            className={`rounded-xl px-2 py-2 text-xs font-medium ${props.activePage === item.page ? "bg-slate-900 text-white" : "text-slate-600"}`}
            key={item.page}
            type="button"
            onClick={() => navigate(item.page)}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </>
  );
}

function LoginScreen(props: { error: string; onLogin: (input: { email: string; password: string }) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    try {
      await props.onLogin({ email, password });
    } finally {
      setLoading(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-950"><section className="w-full max-w-md rounded-[28px] bg-white p-8 shadow-2xl"><div className="flex items-center gap-3"><img alt="Scalyns" className="h-11 w-11 rounded-xl object-contain" src="/logo_scalyns.png" /><div><div className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Scalyns</div><h1 className="text-2xl font-semibold tracking-tight">CRM Login</h1></div></div><p className="mt-5 text-sm leading-6 text-slate-600">Sign in to access the JSM Cleaning Solutions CRM.</p><form className="mt-6 space-y-4" onSubmit={submit}><label className="block text-sm"><span className="font-medium text-slate-700">Email</span><input autoComplete="email" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-slate-400" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label className="block text-sm"><span className="font-medium text-slate-700">Password</span><input autoComplete="current-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-slate-400" required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{props.error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{props.error}</div> : null}<button className="w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={loading} type="submit">{loading ? "Signing in..." : "Sign in"}</button></form></section></main>;
}

function LanguageSwitcher() {
  return (
    <label className="fixed bottom-20 left-4 z-50 hidden w-56 rounded-2xl border border-surface-border bg-white/95 p-3 text-xs font-medium text-slate-500 shadow-xl backdrop-blur lg:bottom-4 lg:block">
      <span className="mb-1 block">{t("common.language")}</span>
      <select
        className="w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-xs text-slate-700"
        value={getLocale()}
        onChange={(event) => {
          setLocale(event.target.value as "en" | "pt-BR");
          window.location.reload();
        }}
      >
        <option value="en">English</option>
        <option value="pt-BR">Português (Brasil)</option>
      </select>
    </label>
  );
}

function ContactsPage(props: { permissions: string[]; workspaceId: string }) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<ContactTab>("people");
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<ContactListItem[]>([]);
  const [peoplePage, setPeoplePage] = useState(1);
  const [peoplePageSize, setPeoplePageSize] = useState(100);
  const [peopleTotal, setPeopleTotal] = useState(0);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [organizationsTotal, setOrganizationsTotal] = useState(0);
  const [contactFields, setContactFields] = useState<FieldDefinition[]>([]);
  const [organizationFields, setOrganizationFields] = useState<FieldDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [drawer, setDrawer] = useState<{
    mode: DrawerMode;
    contact?: ContactDetail;
    organization?: OrganizationRecord;
  } | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateWarning | null>(null);
  const [pendingOrganizationDraft, setPendingOrganizationDraft] =
    useState<OrganizationDraft | null>(null);
  const [organizationCreatedForContact, setOrganizationCreatedForContact] =
    useState<OrganizationRecord | null>(null);
  const [contactImport, setContactImport] = useState<CsvImportDraft | null>(null);
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [selectedOrganizations, setSelectedOrganizations] = useState<string[]>([]);

  useEffect(() => { void loadAll(); }, [peoplePage, peoplePageSize, props.workspaceId]);

  async function loadAll(searchValue = search, page = peoplePage) {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const query = searchValue.trim() ? `&search=${encodeURIComponent(searchValue.trim())}` : "";
      const [peopleResponse, organizationResponse] = await Promise.all([
        fetchJson(`/contacts?type=person&page=${page}&limit=${peoplePageSize}${query}`, { workspaceId: props.workspaceId }),
        fetchJson(`/organizations?limit=100${query}`, { workspaceId: props.workspaceId }),
      ]);
      const peoplePayload = await peopleResponse.json();
      const organizationPayload = await organizationResponse.json();
      if (!peopleResponse.ok) throw new Error(getApiErrorMessage(peoplePayload));
      if (!organizationResponse.ok) throw new Error(getApiErrorMessage(organizationPayload));
      setPeople(peoplePayload.contacts ?? []);
      setPeopleTotal(Number(peoplePayload.total ?? (peoplePayload.contacts ?? []).length));
      setOrganizations(organizationPayload.organizations ?? []);
      setOrganizationsTotal((organizationPayload.organizations ?? []).length);
      setSelectedContacts([]);
      setSelectedOrganizations([]);
      await loadCustomFields();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.load_contacts"));
    } finally {
      setLoading(false);
    }
  }

  async function loadCustomFields() {
    const [contactResponse, organizationResponse] = await Promise.all([
      fetchJson("/fields?entity=contact", { workspaceId: props.workspaceId }),
      fetchJson("/fields?entity=organization", { workspaceId: props.workspaceId }),
    ]);
    if (contactResponse.ok)
      setContactFields(((await contactResponse.json()).fields ?? []).filter(isSupportedField));
    if (organizationResponse.ok)
      setOrganizationFields(
        ((await organizationResponse.json()).fields ?? []).filter(isSupportedField),
      );
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPeoplePage(1);
    await loadAll(search, 1);
  }

  async function exportContacts() {
    const type = tab === "people" ? "person" : "organization";
    const response = await fetchJson(
      `/contacts/export.csv?type=${type}${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ""}`,
      { workspaceId: props.workspaceId },
    );
    if (!response.ok) {
      setError(t("error.export_contacts"));
      return;
    }
    downloadBlob(await response.blob(), `${type === "person" ? "people" : "organizations"}.csv`);
  }

  async function importContacts(file?: File) {
    if (!file) return;
    setError("");
    setSuccess("");
    const csv = await file.text();
    const headers = getCsvHeaders(csv);
    if (headers.length === 0) {
      setError(t("import.no_headers"));
      return;
    }
    setContactImport({ csv, headers });
  }

  async function submitContactImport(csv: string) {
    const response = await fetchJson("/contacts/import", {
      body: { csv },
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    const result = await response.json();
    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return;
    }
    setSuccess(
      `${t("import.finished")}: ${result.created ?? 0} ${t("common.created")}, ${result.skipped ?? 0} skipped, ${result.failed ?? 0} ${t("common.failed")}`,
    );
    setContactImport(null);
    await loadAll();
    if (importInputRef.current) importInputRef.current.value = "";
  }

  async function openContact(contactId: string, mode: "view-contact" | "edit-contact") {
    setError("");
    const response = await fetchJson(`/contacts/${contactId}`, { workspaceId: props.workspaceId });
    const payload = await response.json();
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setOrganizationCreatedForContact(null);
    setDrawer({ contact: payload.contact, mode });
  }

  async function openOrganization(
    organizationId: string,
    mode: "view-organization" | "edit-organization",
  ) {
    setError("");
    const response = await fetchJson(`/organizations/${organizationId}`, {
      workspaceId: props.workspaceId,
    });
    const payload = await response.json();
    if (!response.ok) {
      setError(getApiErrorMessage(payload));
      return;
    }
    setDrawer({ mode, organization: payload.organization });
  }

  async function archiveContact(contactId: string) {
    if (!confirm(t("contacts.confirm_delete"))) return;
    const response = await fetchJson(`/contacts/${contactId}`, {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    setPeople((current) => current.filter((item) => item.contact.id !== contactId));
    setSuccess(t("contacts.deleted"));
  }

  async function archiveOrganization(organizationId: string) {
    if (!confirm(t("organizations.confirm_delete"))) return;
    const response = await fetchJson(`/organizations/${organizationId}`, {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    setOrganizations((current) =>
      current.filter((organization) => organization.id !== organizationId),
    );
    setSuccess(t("organizations.deleted"));
  }

  async function deleteSelectedContacts() {
    const ids = tab === "people" ? selectedContacts : selectedOrganizations;
    if (ids.length === 0) return;
    if (!confirm(`${t("common.delete_selected")} (${ids.length})?`)) return;
    const endpoint = tab === "people" ? "contacts" : "organizations";
    const results = await Promise.all(
      ids.map(async (id) => ({
        id,
        response: await fetchJson(`/${endpoint}/${id}`, {
          csrf: true,
          method: "DELETE",
          workspaceId: props.workspaceId,
        }),
      })),
    );
    const deletedIds = results.filter((result) => result.response.ok).map((result) => result.id);
    const failed = results.length - deletedIds.length;
    if (tab === "people") {
      setPeople((current) => current.filter((item) => !deletedIds.includes(item.contact.id)));
      setSelectedContacts(failed ? ids.filter((id) => !deletedIds.includes(id)) : []);
    } else {
      setOrganizations((current) =>
        current.filter((organization) => !deletedIds.includes(organization.id)),
      );
      setSelectedOrganizations(failed ? ids.filter((id) => !deletedIds.includes(id)) : []);
    }
    setSuccess(
      failed ? `${ids.length - failed} deleted, ${failed} failed` : `${ids.length} deleted`,
    );
  }

  async function deleteAllContacts() {
    const confirmation = window.prompt(`Type DELETE to archive all people contacts in this workspace.`);
    if (confirmation !== "DELETE") return;
    const response = await fetchJson("/contacts", {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    const result = await response.json();
    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return;
    }
    setPeople([]);
    setSelectedContacts([]);
    setSuccess(`Archived ${result.deleted ?? 0} contacts`);
  }

  async function submitContact(payload: Record<string, unknown>, contactId?: string) {
    setError("");
    setSuccess("");
    const response = await fetchJson(contactId ? `/contacts/${contactId}` : "/contacts", {
      body: payload,
      csrf: true,
      method: contactId ? "PATCH" : "POST",
      workspaceId: props.workspaceId,
    });
    const result = await response.json();
    if (result.warning === "possible_duplicate") {
      setDuplicateWarning({ duplicates: result.duplicates ?? [], mode: "contact", payload });
      return;
    }
    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return;
    }
    setDrawer(null);
    setDuplicateWarning(null);
    setOrganizationCreatedForContact(null);
    setSuccess(contactId ? t("contacts.updated") : t("contacts.created"));
    await loadAll();
  }

  async function submitOrganization(
    payload: Record<string, unknown>,
    organizationId?: string,
  ): Promise<OrganizationRecord | null> {
    setError("");
    setSuccess("");
    const response = await fetchJson(
      organizationId ? `/organizations/${organizationId}` : "/organizations",
      {
        body: payload,
        csrf: true,
        method: organizationId ? "PATCH" : "POST",
        workspaceId: props.workspaceId,
      },
    );
    const result = await response.json();
    if (result.warning === "possible_duplicate") {
      setDuplicateWarning({ duplicates: result.duplicates ?? [], mode: "organization", payload });
      return null;
    }
    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return null;
    }
    setDrawer(null);
    setDuplicateWarning(null);
    setSuccess(organizationId ? t("organizations.updated") : t("organizations.created"));
    await loadAll();
    return result.organization ?? null;
  }

  async function createOrganizationForContact(
    payload: Record<string, unknown>,
  ): Promise<OrganizationRecord | null> {
    setError("");
    setSuccess("");
    const response = await fetchJson("/organizations", {
      body: payload,
      csrf: true,
      method: "POST",
      workspaceId: props.workspaceId,
    });
    const result = await response.json();

    if (result.warning === "possible_duplicate") {
      setDuplicateWarning({ duplicates: result.duplicates ?? [], mode: "organization", payload });
      return null;
    }

    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return null;
    }

    const organization = result.organization ?? null;
    if (organization) {
      setOrganizations((current) =>
        current.some((item) => item.id === organization.id) ? current : [organization, ...current],
      );
      setOrganizationCreatedForContact(organization);
      setPendingOrganizationDraft(null);
      setSuccess(t("organizations.created_selected"));
    }
    return organization;
  }

  async function forceDuplicateCreate() {
    if (!duplicateWarning) return;
    const payload = { ...duplicateWarning.payload, forced: true };
    if (duplicateWarning.mode === "contact") await submitContact(payload);
    else await submitOrganization(payload);
  }

  async function saveField(payload: Record<string, unknown>, fieldId?: string) {
    const response = await fetchJson(fieldId ? `/fields/${fieldId}` : "/fields", {
      body: fieldId ? payload : { ...payload, entityType: "contact" },
      csrf: true,
      method: fieldId ? "PATCH" : "POST",
      workspaceId: props.workspaceId,
    });
    const result = await response.json();
    if (!response.ok) {
      setError(getApiErrorMessage(result));
      return;
    }
    setSuccess(fieldId ? t("fields.updated") : t("fields.created"));
    await loadCustomFields();
  }

  async function deleteField(fieldId: string) {
    if (!confirm(t("fields.delete_confirm"))) return;
    const response = await fetchJson(`/fields/${fieldId}`, {
      csrf: true,
      method: "DELETE",
      workspaceId: props.workspaceId,
    });
    if (!response.ok) {
      setError(getApiErrorMessage(await response.json()));
      return;
    }
    setSuccess(t("fields.deleted"));
    await loadCustomFields();
  }

  const canArchiveWorkspaceContacts = props.permissions.includes("contacts.archive.workspace");
  const peopleTotalPages = Math.max(1, Math.ceil(peopleTotal / peoplePageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("nav.contacts")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("contacts.description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={importInputRef}
            className="hidden"
            accept=".csv,text/csv"
            type="file"
            onChange={(event) => void importContacts(event.currentTarget.files?.[0])}
          />
          <button
            className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            type="button"
            onClick={() => importInputRef.current?.click()}
          >
            {t("common.import_csv")}
          </button>
          <button
            className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            type="button"
            onClick={() => void exportContacts()}
          >
            {t("common.export_csv")}
          </button>
          <button
            className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            type="button"
            onClick={() => setDrawer({ mode: "manage-fields" })}
          >
            {t("common.custom_fields")}
          </button>
          {canArchiveWorkspaceContacts ? (
            <button
              className="rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
              type="button"
              onClick={() => void deleteAllContacts()}
            >
              Delete all contacts
            </button>
          ) : null}
          <button
            className="rounded-lg border border-surface-border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
            type="button"
            onClick={() => setDrawer({ mode: "new-organization" })}
          >
            {t("common.create_organization")}
          </button>
          <button
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            type="button"
            onClick={() => {
              setOrganizationCreatedForContact(null);
              setDrawer({ mode: "new-contact" });
            }}
          >
            {t("common.create_contact")}
          </button>
        </div>
      </div>
      <div className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
              <button
                className={`rounded-md px-3 py-1.5 ${tab === "people" ? "bg-white shadow-sm" : "text-slate-600"}`}
                type="button"
                onClick={() => {
                  setTab("people");
                  setSelectedOrganizations([]);
                }}
              >
                {t("contacts.people")}
              </button>
              <button
                className={`rounded-md px-3 py-1.5 ${tab === "organizations" ? "bg-white shadow-sm" : "text-slate-600"}`}
                type="button"
                onClick={() => {
                  setTab("organizations");
                  setSelectedContacts([]);
                }}
              >
                {t("common.organizations")}
              </button>
            </div>
            {(tab === "people" ? selectedContacts.length : selectedOrganizations.length) > 0 ? (
              <button
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white"
                type="button"
                onClick={() => void deleteSelectedContacts()}
              >
                {t("common.delete_selected")} (
                {tab === "people" ? selectedContacts.length : selectedOrganizations.length})
              </button>
            ) : null}
          </div>
          <form className="flex w-full min-w-0 gap-2 sm:w-auto sm:min-w-[320px]" onSubmit={handleSearch}>
            <input
              className="min-w-0 flex-1 rounded-lg border border-surface-border px-3 py-2 text-sm"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("contacts.search_placeholder")}
            />
            <button
              className="rounded-lg border border-surface-border px-3 py-2 text-sm"
              type="submit"
            >
              {t("common.search")}
            </button>
            <button
              className="rounded-lg border border-surface-border px-3 py-2 text-sm"
              type="button"
              onClick={() => void loadAll(search)}
            >
              {t("common.refresh")}
            </button>
          </form>
        </div>
      </div>
      {tab === "people" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-surface-border bg-white px-4 py-3 text-sm shadow-sm">
          <span className="text-slate-600">
            Showing {people.length ? (peoplePage - 1) * peoplePageSize + 1 : 0}-{Math.min(peoplePage * peoplePageSize, peopleTotal)} of {peopleTotal} contacts
          </span>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500" htmlFor="people-page-size">Rows</label>
            <select
              className="rounded border border-surface-border bg-white px-2 py-1 text-xs"
              id="people-page-size"
              value={peoplePageSize}
              onChange={(event) => {
                setPeoplePageSize(Number(event.target.value));
                setPeoplePage(1);
              }}
            >
              {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
            <button className="rounded border px-2 py-1 text-xs disabled:opacity-40" disabled={peoplePage <= 1} type="button" onClick={() => setPeoplePage((value) => Math.max(1, value - 1))}>Prev</button>
            <span className="text-xs text-slate-500">{peoplePage}/{peopleTotalPages}</span>
            <button className="rounded border px-2 py-1 text-xs disabled:opacity-40" disabled={peoplePage >= peopleTotalPages} type="button" onClick={() => setPeoplePage((value) => Math.min(peopleTotalPages, value + 1))}>Next</button>
          </div>
        </div>
      ) : (
        <div className="rounded-panel border border-surface-border bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">Showing {organizations.length} of {organizationsTotal} organizations</div>
      )}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner>{success}</Banner> : null}
      {duplicateWarning ? (
        <DuplicateWarningPanel
          warning={duplicateWarning}
          onCancel={() => setDuplicateWarning(null)}
          onForce={() => void forceDuplicateCreate()}
        />
      ) : null}
      {loading ? (
        <ListState
          title={t("contacts.loading_title")}
          description={t("contacts.loading_description")}
        />
      ) : null}
      {!loading && !error && tab === "people" ? (
        <PeopleList
          items={people}
          selectedIds={selectedContacts}
          onArchive={archiveContact}
          onEdit={(id) => void openContact(id, "edit-contact")}
          onSelectAll={(checked) =>
            setSelectedContacts(checked ? people.map((item) => item.contact.id) : [])
          }
          onToggleSelect={(id) =>
            setSelectedContacts((current) =>
              current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
            )
          }
          onView={(id) => void openContact(id, "view-contact")}
        />
      ) : null}
      {!loading && !error && tab === "organizations" ? (
        <OrganizationList
          items={organizations}
          selectedIds={selectedOrganizations}
          onArchive={archiveOrganization}
          onEdit={(id) => void openOrganization(id, "edit-organization")}
          onSelectAll={(checked) =>
            setSelectedOrganizations(checked ? organizations.map((item) => item.id) : [])
          }
          onToggleSelect={(id) =>
            setSelectedOrganizations((current) =>
              current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
            )
          }
          onView={(id) => void openOrganization(id, "view-organization")}
        />
      ) : null}
      {drawer ? (
        <Drawer
          title={drawerTitle(drawer.mode)}
          onClose={() => {
            setPendingOrganizationDraft(null);
            setDrawer(null);
            setOrganizationCreatedForContact(null);
          }}
        >
          {drawer?.mode === "view-contact" && drawer.contact ? (
            <ContactDetailView detail={drawer.contact} fields={contactFields} />
          ) : null}
          {drawer?.mode === "new-contact" || drawer?.mode === "edit-contact" ? (
            <ContactForm
              contact={drawer.contact}
              fields={contactFields}
              forcedOrganization={organizationCreatedForContact}
              organizations={organizations}
              workspaceId={props.workspaceId}
              onCreateOrganization={(name) => setPendingOrganizationDraft({ name })}
              onSubmit={submitContact}
            />
          ) : null}
          {drawer?.mode === "view-organization" && drawer.organization ? (
            <OrganizationDetailView
              fields={organizationFields}
              organization={drawer.organization}
              people={people.filter(
                (item) => item.contact.organizationId === drawer.organization?.id,
              )}
            />
          ) : null}
          {drawer?.mode === "new-organization" || drawer?.mode === "edit-organization" ? (
            <OrganizationForm
              fields={organizationFields}
              organization={drawer?.organization}
              onSubmit={submitOrganization}
            />
          ) : null}
          {drawer?.mode === "manage-fields" ? (
            <CustomFieldManager fields={contactFields} onDelete={deleteField} onSave={saveField} />
          ) : null}
        </Drawer>
      ) : null}
      {pendingOrganizationDraft ? (
        <CenterModal
          title={t("common.create_organization")}
          onClose={() => setPendingOrganizationDraft(null)}
        >
          <OrganizationForm
            fields={organizationFields}
            initialName={pendingOrganizationDraft.name}
            onSubmit={createOrganizationForContact}
          />
        </CenterModal>
      ) : null}
      {contactImport ? (
        <ContactImportModal
          draft={contactImport}
          fields={tab === "people" ? contactFields : organizationFields}
          defaultType={tab === "people" ? "person" : "organization"}
          onClose={() => setContactImport(null)}
          onImport={(csv) => void submitContactImport(csv)}
        />
      ) : null}
    </div>
  );
}

function PeopleList(props: {
  items: ContactListItem[];
  onArchive: (id: string) => void;
  onEdit: (id: string) => void;
  onSelectAll: (checked: boolean) => void;
  onToggleSelect: (id: string) => void;
  onView: (id: string) => void;
  selectedIds: string[];
}) {
  if (props.items.length === 0)
    return (
      <ListState
        title={t("contacts.no_people_title")}
        description={t("contacts.no_people_description")}
      />
    );
  return (
    <div className="rounded-panel border border-surface-border bg-white shadow-sm">
      <div className="divide-y divide-slate-100 md:hidden">
        {props.items.map((item) => (
          <article className="p-4" key={item.contact.id}>
            <div className="flex items-start gap-3">
              <input
                className="mt-1"
                checked={props.selectedIds.includes(item.contact.id)}
                type="checkbox"
                onChange={() => props.onToggleSelect(item.contact.id)}
              />
              <div className="min-w-0 flex-1">
                <button
                  className="block max-w-full truncate text-left font-semibold text-slate-950"
                  type="button"
                  onClick={() => props.onView(item.contact.id)}
                >
                  {contactName(item.contact)}
                </button>
                <div className="mt-1 space-y-1 text-sm text-slate-600">
                  <p className="truncate">{item.contact.primaryEmail ?? "-"}</p>
                  {item.contact.primaryPhone ? <p>{item.contact.primaryPhone}</p> : null}
                  {item.organization?.name ? <p className="truncate">{item.organization.name}</p> : null}
                  {formatLocation(item.primaryAddress) !== "-" ? <p className="truncate">{formatLocation(item.primaryAddress)}</p> : null}
                </div>
                <TagLine tags={extractTags(item)} />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <RowActions
                onArchive={() => props.onArchive(item.contact.id)}
                onEdit={() => props.onEdit(item.contact.id)}
                onView={() => props.onView(item.contact.id)}
              />
            </div>
          </article>
        ))}
      </div>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">
              <input
                checked={props.selectedIds.length === props.items.length && props.items.length > 0}
                type="checkbox"
                onChange={(event) => props.onSelectAll(event.target.checked)}
              />
            </th>
            <th className="px-4 py-3">{t("common.name")}</th>
            <th className="px-4 py-3">{t("common.email")}</th>
            <th className="px-4 py-3">{t("common.phone")}</th>
            <th className="px-4 py-3">{t("common.organization")}</th>
            <th className="px-4 py-3">{t("common.location")}</th>
            <th className="px-4 py-3 text-right">{t("common.actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.items.map((item) => (
            <tr key={item.contact.id} className="hover:bg-slate-50">
              <td className="px-4 py-3">
                <input
                  checked={props.selectedIds.includes(item.contact.id)}
                  type="checkbox"
                  onChange={() => props.onToggleSelect(item.contact.id)}
                />
              </td>
              <td className="px-4 py-3">
                <button
                  className="font-medium hover:underline"
                  type="button"
                  onClick={() => props.onView(item.contact.id)}
                >
                  {contactName(item.contact)}
                </button>
                <TagLine tags={extractTags(item)} />
              </td>
              <td className="px-4 py-3 text-slate-600">{item.contact.primaryEmail ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">{item.contact.primaryPhone ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">{item.organization?.name ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">{formatLocation(item.primaryAddress)}</td>
              <td className="px-4 py-3 text-right">
                <RowActions
                  onArchive={() => props.onArchive(item.contact.id)}
                  onEdit={() => props.onEdit(item.contact.id)}
                  onView={() => props.onView(item.contact.id)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrganizationList(props: {
  items: OrganizationRecord[];
  onArchive: (id: string) => void;
  onEdit: (id: string) => void;
  onSelectAll: (checked: boolean) => void;
  onToggleSelect: (id: string) => void;
  onView: (id: string) => void;
  selectedIds: string[];
}) {
  if (props.items.length === 0)
    return (
      <ListState
        title={t("organizations.no_organizations_title")}
        description={t("organizations.no_organizations_description")}
      />
    );
  return (
    <div className="rounded-panel border border-surface-border bg-white shadow-sm">
      <div className="divide-y divide-slate-100 md:hidden">
        {props.items.map((organization) => (
          <article className="p-4" key={organization.id}>
            <div className="flex items-start gap-3">
              <input
                className="mt-1"
                checked={props.selectedIds.includes(organization.id)}
                type="checkbox"
                onChange={() => props.onToggleSelect(organization.id)}
              />
              <div className="min-w-0 flex-1">
                <button
                  className="block max-w-full truncate text-left font-semibold text-slate-950"
                  type="button"
                  onClick={() => props.onView(organization.id)}
                >
                  {organization.name}
                </button>
                <div className="mt-1 space-y-1 text-sm text-slate-600">
                  {organization.domain ? <p className="truncate">{organization.domain}</p> : null}
                  <p className="truncate">{organization.primaryEmail ?? "-"}</p>
                  {organization.primaryPhone ? <p>{organization.primaryPhone}</p> : null}
                  {formatLocation(organization.customFields) !== "-" ? <p className="truncate">{formatLocation(organization.customFields)}</p> : null}
                </div>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <RowActions
                onArchive={() => props.onArchive(organization.id)}
                onEdit={() => props.onEdit(organization.id)}
                onView={() => props.onView(organization.id)}
              />
            </div>
          </article>
        ))}
      </div>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">
              <input
                checked={props.selectedIds.length === props.items.length && props.items.length > 0}
                type="checkbox"
                onChange={(event) => props.onSelectAll(event.target.checked)}
              />
            </th>
            <th className="px-4 py-3">{t("common.name")}</th>
            <th className="px-4 py-3">{t("common.domain")}</th>
            <th className="px-4 py-3">{t("common.email")}</th>
            <th className="px-4 py-3">{t("common.phone")}</th>
            <th className="px-4 py-3">{t("common.location")}</th>
            <th className="px-4 py-3 text-right">{t("common.actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.items.map((organization) => (
            <tr key={organization.id} className="hover:bg-slate-50">
              <td className="px-4 py-3">
                <input
                  checked={props.selectedIds.includes(organization.id)}
                  type="checkbox"
                  onChange={() => props.onToggleSelect(organization.id)}
                />
              </td>
              <td className="px-4 py-3">
                <button
                  className="font-medium hover:underline"
                  type="button"
                  onClick={() => props.onView(organization.id)}
                >
                  {organization.name}
                </button>
              </td>
              <td className="px-4 py-3 text-slate-600">{organization.domain ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">{organization.primaryEmail ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">{organization.primaryPhone ?? "-"}</td>
              <td className="px-4 py-3 text-slate-600">
                {formatLocation(organization.customFields)}
              </td>
              <td className="px-4 py-3 text-right">
                <RowActions
                  onArchive={() => props.onArchive(organization.id)}
                  onEdit={() => props.onEdit(organization.id)}
                  onView={() => props.onView(organization.id)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ContactImportModal(props: {
  defaultType: "person" | "organization";
  draft: CsvImportDraft;
  fields: FieldDefinition[];
  onClose: () => void;
  onImport: (csv: string) => void;
}) {
  const targets = [
    "type",
    "first_name",
    "last_name",
    "full_name",
    "email",
    "phone",
    "organization_id",
    "tags",
    "street",
    "city",
    "state",
    "country",
    "postal_code",
  ].map((key) => ({ key, label: key.replace(/_/g, " ") }));
  const customTargets = props.fields
    .filter((field) => !field.isSystem)
    .map((field) => ({ key: `custom:${field.key}`, label: `Field: ${field.label}` }));
  const allTargets = [...targets, ...customTargets];
  const [mapping, setMapping] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      allTargets.map((target) => [
        target.key,
        guessHeader(target.key, target.label, props.draft.headers),
      ]),
    ),
  );
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50">
      <section className="flex h-[88vh] w-[90vw] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <h3 className="text-xl font-semibold text-slate-900">{t("import.contact_title")}</h3>
            <p className="mt-1 text-sm text-slate-500">{t("import.contact_description")}</p>
          </div>
          <button
            className="rounded-lg border px-3 py-2 text-sm"
            type="button"
            onClick={props.onClose}
          >
            {t("common.close")}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid gap-3 md:grid-cols-2">
            {allTargets.map((target) => (
              <label className="rounded-lg border border-slate-200 p-3 text-sm" key={target.key}>
                <span className="font-medium capitalize text-slate-700">{target.label}</span>
                <select
                  className="mt-2 w-full rounded-lg border border-surface-border px-3 py-2"
                  value={mapping[target.key] ?? ""}
                  onChange={(event) => setMapping({ ...mapping, [target.key]: event.target.value })}
                >
                  <option value="">{t("common.do_not_import")}</option>
                  {props.draft.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          <button
            className="rounded-lg border px-4 py-2 text-sm"
            type="button"
            onClick={props.onClose}
          >
            {t("common.cancel")}
          </button>
          <button
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
            type="button"
            onClick={() =>
              props.onImport(
                mapCsvForContactImport(props.draft.csv, mapping, props.fields, props.defaultType),
              )
            }
          >
            {t("import.mapped_csv")}
          </button>
        </div>
      </section>
    </div>
  );
}

function ContactForm(props: {
  contact?: ContactDetail;
  fields: FieldDefinition[];
  forcedOrganization: OrganizationRecord | null;
  onCreateOrganization: (name: string) => void;
  onSubmit: (payload: Record<string, unknown>, contactId?: string) => Promise<void>;
  organizations: OrganizationRecord[];
  workspaceId: string;
}) {
  const contact = props.contact?.contact;
  const address =
    props.contact?.addresses?.find((item) => item.isPrimary) ?? props.contact?.addresses?.[0];
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(
    props.forcedOrganization?.id ?? contact?.organizationId ?? "",
  );
  const [emails, setEmails] = useState<EmailRow[]>(
    initialEmails(props.contact?.emails, contact?.primaryEmail),
  );
  const [phones, setPhones] = useState<PhoneRow[]>(
    initialPhones(props.contact?.phones, contact?.primaryPhone),
  );
  const [tags, setTags] = useState<string[]>(props.contact?.tags ?? []);
  useEffect(() => {
    if (props.forcedOrganization?.id) setSelectedOrganizationId(props.forcedOrganization.id);
  }, [props.forcedOrganization?.id]);
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const street = stringValue(form, "street");
    const normalizedEmails = normalizeEmailState(emails);
    const normalizedPhones = normalizePhoneState(phones);
    const payload = removeEmptyValues({
      addresses:
        street ||
        stringValue(form, "city") ||
        stringValue(form, "state") ||
        stringValue(form, "country") ||
        stringValue(form, "postalCode")
          ? [
              {
                city: stringValue(form, "city"),
                country: stringValue(form, "country"),
                isPrimary: true,
                label: "Primary",
                postalCode: stringValue(form, "postalCode"),
                state: stringValue(form, "state"),
                street,
              },
            ]
          : [],
      customFields: collectCustomFields(form, props.fields),
      emails: normalizedEmails,
      firstName: stringValue(form, "firstName"),
      lastName: stringValue(form, "lastName"),
      organizationId: selectedOrganizationId || undefined,
      phones: normalizedPhones,
      primaryEmail: normalizedEmails.find((email) => email.isPrimary)?.email,
      primaryPhone: normalizedPhones.find((phone) => phone.isPrimary)?.phone,
      tags,
      type: "person",
    });
    await props.onSubmit(payload, contact?.id);
  }
  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <div>
        <p className="text-xs text-slate-500">{t("contacts.required_hint")}</p>
        <p className="text-xs text-amber-700">{t("contacts.add_identifier")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field
          name="firstName"
          label={t("contacts.first_name_required")}
          defaultValue={contact?.firstName}
        />
        <Field name="lastName" label={t("contacts.last_name")} defaultValue={contact?.lastName} />
      </div>
      <MultiEmailEditor emails={emails} onChange={setEmails} />
      <MultiPhoneEditor phones={phones} onChange={setPhones} />
      <OrganizationCombobox
        organizations={props.organizations}
        selectedId={selectedOrganizationId}
        onCreate={props.onCreateOrganization}
        onSelect={setSelectedOrganizationId}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field name="street" label={t("common.address")} defaultValue={address?.street} />
        <Field name="city" label={t("common.city")} defaultValue={address?.city} />
        <Field name="state" label={t("common.state")} defaultValue={address?.state} />
        <Field name="country" label={t("common.country")} defaultValue={address?.country} />
        <Field
          name="postalCode"
          label={t("common.postal_code")}
          defaultValue={address?.postalCode}
        />
      </div>
      <TagPicker entity="contacts" tags={tags} workspaceId={props.workspaceId} onChange={setTags} />
      <CustomFieldInputs fields={props.fields} values={contact?.customFields} />
      <button
        className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
        type="submit"
      >
        {t("common.save_contact")}
      </button>
    </form>
  );
}

function OrganizationForm(props: {
  fields: FieldDefinition[];
  initialName?: string;
  onSubmit: (
    payload: Record<string, unknown>,
    organizationId?: string,
  ) => Promise<OrganizationRecord | null>;
  organization?: OrganizationRecord;
}) {
  const [emails, setEmails] = useState<EmailRow[]>(
    initialEmails(props.organization?.emails, props.organization?.primaryEmail),
  );
  const [phones, setPhones] = useState<PhoneRow[]>(
    initialPhones(props.organization?.phones, props.organization?.primaryPhone),
  );
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const normalizedEmails = normalizeEmailState(emails);
    const normalizedPhones = normalizePhoneState(phones);
    const customFields = removeEmptyValues({
      ...collectCustomFields(form, props.fields),
      address: stringValue(form, "address"),
      city: stringValue(form, "city"),
      country: stringValue(form, "country"),
      postalCode: stringValue(form, "postalCode"),
      state: stringValue(form, "state"),
    });
    await props.onSubmit(
      removeEmptyValues({
        customFields,
        domain: stringValue(form, "domain") || undefined,
        emails: normalizedEmails,
        name: stringValue(form, "name"),
        phones: normalizedPhones,
        primaryEmail: normalizedEmails.find((email) => email.isPrimary)?.email,
        primaryPhone: normalizedPhones.find((phone) => phone.isPrimary)?.phone,
      }),
      props.organization?.id,
    );
  }
  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <div>
        <p className="text-xs text-slate-500">{t("contacts.required_hint")}</p>
      </div>
      <Field
        name="name"
        label={`${t("common.name")} *`}
        defaultValue={props.organization?.name ?? props.initialName}
        required
      />
      <Field
        name="domain"
        label={t("common.domain")}
        defaultValue={props.organization?.domain}
        placeholder="example.com"
      />
      <MultiEmailEditor emails={emails} onChange={setEmails} />
      <MultiPhoneEditor phones={phones} onChange={setPhones} />
      <div className="grid grid-cols-2 gap-3">
        <Field
          name="address"
          label={t("common.address")}
          defaultValue={stringCustomField(props.organization?.customFields, "address")}
        />
        <Field
          name="city"
          label={t("common.city")}
          defaultValue={stringCustomField(props.organization?.customFields, "city")}
        />
        <Field
          name="state"
          label={t("common.state")}
          defaultValue={stringCustomField(props.organization?.customFields, "state")}
        />
        <Field
          name="country"
          label={t("common.country")}
          defaultValue={stringCustomField(props.organization?.customFields, "country")}
        />
        <Field
          name="postalCode"
          label={t("common.postal_code")}
          defaultValue={stringCustomField(props.organization?.customFields, "postalCode")}
        />
      </div>
      <CustomFieldInputs fields={props.fields} values={props.organization?.customFields} />
      <button
        className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
        type="submit"
      >
        {t("common.save_organization")}
      </button>
    </form>
  );
}

function OrganizationCombobox(props: {
  onCreate: (name: string) => void;
  onSelect: (id: string) => void;
  organizations: OrganizationRecord[];
  selectedId: string;
}) {
  const selected = props.organizations.find((organization) => organization.id === props.selectedId);
  const [query, setQuery] = useState(selected?.name ?? "");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setQuery(selected?.name ?? "");
  }, [selected?.name]);
  const matches = props.organizations
    .filter((organization) => organization.name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8);
  const exact = props.organizations.some(
    (organization) => organization.name.toLowerCase() === query.trim().toLowerCase(),
  );
  return (
    <div className="relative text-sm">
      <span className="font-medium text-slate-700">{t("common.organization")}</span>
      <div className="mt-1 flex gap-2">
        <input
          className="w-full rounded-lg border border-surface-border px-3 py-2"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
            if (!event.target.value) props.onSelect("");
          }}
          placeholder={t("common.search_or_create_organization")}
        />
        {props.selectedId ? (
          <button
            className="rounded-lg border px-3 py-2"
            type="button"
            onClick={() => {
              props.onSelect("");
              setQuery("");
            }}
          >
            {t("common.clear")}
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="absolute z-40 mt-2 max-h-72 w-full overflow-auto rounded-lg border border-surface-border bg-white p-2 shadow-xl">
          <button
            className="block w-full rounded px-2 py-1.5 text-left text-slate-500 hover:bg-slate-50"
            type="button"
            onClick={() => {
              props.onSelect("");
              setQuery("");
              setOpen(false);
            }}
          >
            {t("organizations.no_organization")}
          </button>
          {matches.map((organization) => (
            <button
              className={`block w-full rounded px-2 py-1.5 text-left hover:bg-slate-50 ${organization.id === props.selectedId ? "bg-slate-100 font-medium" : ""}`}
              key={organization.id}
              type="button"
              onClick={() => {
                props.onSelect(organization.id);
                setQuery(organization.name);
                setOpen(false);
              }}
            >
              {organization.name}
            </button>
          ))}
          {query.trim() && !exact ? (
            <button
              className="mt-1 block w-full rounded border border-dashed border-slate-300 px-2 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => {
                setOpen(false);
                props.onCreate(query.trim());
              }}
            >
              + {t("common.create_organization")}: {query.trim()}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function MultiEmailEditor(props: { emails: EmailRow[]; onChange: (emails: EmailRow[]) => void }) {
  const rows =
    props.emails.length > 0 ? props.emails : [{ email: "", isPrimary: true, label: "work" }];
  function update(index: number, patch: Partial<EmailRow>) {
    props.onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }
  function setPrimary(index: number) {
    props.onChange(rows.map((row, rowIndex) => ({ ...row, isPrimary: rowIndex === index })));
  }
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("common.email_plural")}</h3>
        <button
          className="rounded border px-2 py-1 text-xs"
          type="button"
          onClick={() => props.onChange([...rows, { email: "", isPrimary: false, label: "work" }])}
        >
          {t("common.add_email")}
        </button>
      </div>
      {rows.map((row, index) => (
        <div className="grid grid-cols-[1fr_120px_80px_80px] gap-2" key={index}>
          <input
            className="rounded-lg border border-surface-border px-3 py-2 text-sm"
            placeholder="email@example.com"
            type="email"
            value={row.email}
            onChange={(event) => update(index, { email: event.target.value })}
          />
          <select
            className="rounded-lg border border-surface-border px-2 py-2 text-sm"
            value={row.label ?? "work"}
            onChange={(event) => update(index, { label: event.target.value })}
          >
            <option>work</option>
            <option>personal</option>
            <option>{t("common.billing")}</option>
            <option>other</option>
          </select>
          <button
            className={`rounded border px-2 text-xs ${row.isPrimary ? "bg-slate-900 text-white" : ""}`}
            type="button"
            onClick={() => setPrimary(index)}
          >
            {t("common.primary")}
          </button>
          <button
            className="rounded border px-2 text-xs text-red-600"
            disabled={rows.length === 1}
            type="button"
            onClick={() => props.onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
          >
            {t("common.remove")}
          </button>
        </div>
      ))}
    </section>
  );
}

function MultiPhoneEditor(props: { onChange: (phones: PhoneRow[]) => void; phones: PhoneRow[] }) {
  const rows =
    props.phones.length > 0 ? props.phones : [{ isPrimary: true, label: "mobile", phone: "" }];
  function update(index: number, patch: Partial<PhoneRow>) {
    props.onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }
  function setPrimary(index: number) {
    props.onChange(rows.map((row, rowIndex) => ({ ...row, isPrimary: rowIndex === index })));
  }
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("common.phone_plural")}</h3>
        <button
          className="rounded border px-2 py-1 text-xs"
          type="button"
          onClick={() =>
            props.onChange([...rows, { isPrimary: false, label: "mobile", phone: "" }])
          }
        >
          {t("common.add_phone")}
        </button>
      </div>
      {rows.map((row, index) => (
        <div className="grid grid-cols-[1fr_120px_80px_80px] gap-2" key={index}>
          <input
            className="rounded-lg border border-surface-border px-3 py-2 text-sm"
            placeholder={t("common.phone")}
            value={row.phone}
            onChange={(event) => update(index, { phone: event.target.value })}
          />
          <select
            className="rounded-lg border border-surface-border px-2 py-2 text-sm"
            value={row.label ?? "mobile"}
            onChange={(event) => update(index, { label: event.target.value })}
          >
            <option>mobile</option>
            <option>work</option>
            <option>home</option>
            <option>whatsapp</option>
            <option>other</option>
          </select>
          <button
            className={`rounded border px-2 text-xs ${row.isPrimary ? "bg-slate-900 text-white" : ""}`}
            type="button"
            onClick={() => setPrimary(index)}
          >
            {t("common.primary")}
          </button>
          <button
            className="rounded border px-2 text-xs text-red-600"
            disabled={rows.length === 1}
            type="button"
            onClick={() => props.onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
          >
            {t("common.remove")}
          </button>
        </div>
      ))}
    </section>
  );
}

function TagPicker(props: {
  entity: "contacts" | "activities" | "pipeline/leads";
  onChange: (tags: string[]) => void;
  tags: string[];
  workspaceId: string;
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open || query) void loadTags();
  }, [query, props.workspaceId, open]);
  async function loadTags() {
    const response = await fetchJson(
      `/contacts/tags${query ? `?search=${encodeURIComponent(query)}` : ""}`,
      { workspaceId: props.workspaceId },
    );
    if (response.ok)
      setSuggestions(((await response.json()).tags ?? []).map((item: { tag: string }) => item.tag));
  }
  function addTag(tag: string) {
    const clean = tag.trim();
    if (clean && !props.tags.includes(clean)) props.onChange([...props.tags, clean]);
    setQuery("");
    setOpen(false);
  }
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-700">{t("common.tags")}</span>
      </div>
      <div className="relative mt-1 rounded-lg border border-surface-border p-2">
        <div className="mb-2 flex flex-wrap gap-1">
          {props.tags.map((tag) => (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-700"
              key={tag}
            >
              {tag}
              <button
                className="text-slate-400 hover:text-red-600"
                type="button"
                onClick={() => props.onChange(props.tags.filter((item) => item !== tag))}
              >
                x
              </button>
            </span>
          ))}
        </div>
        <input
          className="w-full px-1 py-1 outline-none"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setOpen(true);
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addTag(query);
            }
          }}
          placeholder={t("common.search_or_create_tag")}
        />
        {open && query.trim() ? (
          <div className="absolute left-0 right-0 z-40 mt-2 space-y-1 rounded-lg border border-surface-border bg-white p-2 shadow-xl">
            {suggestions
              .filter((tag) => !props.tags.includes(tag))
              .slice(0, 6)
              .map((tag) => (
                <button
                  className="block w-full rounded px-2 py-1 text-left hover:bg-slate-50"
                  key={tag}
                  type="button"
                  onClick={() => addTag(tag)}
                >
                  {tag}
                </button>
              ))}
            {!suggestions.includes(query.trim()) ? (
              <button
                className="block w-full rounded border border-dashed px-2 py-1 text-left font-medium"
                type="button"
                onClick={() => addTag(query)}
              >
                + {t("common.create")} tag "{query.trim()}"
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ContactDetailView(props: { detail: ContactDetail; fields: FieldDefinition[] }) {
  const address =
    props.detail.addresses?.find((item) => item.isPrimary) ?? props.detail.addresses?.[0];
  return (
    <DetailStack
      customFields={props.detail.contact.customFields}
      fields={props.fields}
      rows={[
        [t("contacts.first_name"), props.detail.contact.firstName],
        [t("contacts.last_name"), props.detail.contact.lastName],
        [t("common.email_plural"), <EmailList emails={props.detail.emails ?? []} key="emails" />],
        [t("common.phone_plural"), <PhoneList phones={props.detail.phones ?? []} key="phones" />],
        [t("common.organization"), props.detail.organization?.name],
        [t("common.address"), address?.street],
        [t("common.city"), address?.city],
        [t("common.state"), address?.state],
        [t("common.country"), address?.country],
        [t("common.postal_code"), address?.postalCode],
        [t("common.tags"), <TagLine tags={props.detail.tags ?? []} key="tags" />],
        [t("common.created_by"), createdByName(props.detail.createdBy)],
        [t("common.created_at"), formatDate(props.detail.contact.createdAt)],
        [t("common.updated_at"), formatDate(props.detail.contact.updatedAt)],
      ]}
    />
  );
}

function OrganizationDetailView(props: {
  fields: FieldDefinition[];
  organization: OrganizationRecord;
  people: ContactListItem[];
}) {
  return (
    <div className="space-y-6">
      <DetailStack
        customFields={props.organization.customFields}
        fields={props.fields}
        rows={[
          [t("common.name"), props.organization.name],
          [t("common.domain"), props.organization.domain],
          [
            t("common.email_plural"),
            <EmailList emails={props.organization.emails ?? []} key="emails" />,
          ],
          [
            t("common.phone_plural"),
            <PhoneList phones={props.organization.phones ?? []} key="phones" />,
          ],
          [t("common.address"), stringCustomField(props.organization.customFields, "address")],
          [t("common.city"), stringCustomField(props.organization.customFields, "city")],
          [t("common.state"), stringCustomField(props.organization.customFields, "state")],
          [t("common.country"), stringCustomField(props.organization.customFields, "country")],
          [
            t("common.postal_code"),
            stringCustomField(props.organization.customFields, "postalCode"),
          ],
          [
            t("common.tags"),
            <TagLine tags={arrayCustomField(props.organization.customFields, "tags")} key="tags" />,
          ],
          [t("common.created_by"), createdByName(props.organization.createdBy)],
          [t("common.created_at"), formatDate(props.organization.createdAt)],
          [t("common.updated_at"), formatDate(props.organization.updatedAt)],
        ]}
      />
      <section>
        <h3 className="text-sm font-semibold text-slate-900">{t("common.related_people")}</h3>
        {props.people.length ? (
          <ul className="mt-2 space-y-2 text-sm">
            {props.people.map((item) => (
              <li className="rounded border px-3 py-2" key={item.contact.id}>
                {contactName(item.contact)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">{t("organizations.no_linked_people")}</p>
        )}
      </section>
      <FuturePlaceholders />
    </div>
  );
}

function DetailStack(props: {
  customFields?: Record<string, unknown>;
  fields: FieldDefinition[];
  rows: Array<[string, unknown]>;
}) {
  const customRows = props.fields
    .filter((field) => !field.isSystem)
    .map(
      (field) =>
        [field.label, renderCustomValue(field, props.customFields?.[field.key])] as [
          string,
          unknown,
        ],
    );
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {[...props.rows, ...customRows].map(([label, value]) => (
          <div className="rounded-lg border border-surface-border p-3" key={label}>
            <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="mt-1 font-medium text-slate-900">
              {isReactNode(value) ? value : displayValue(value)}
            </dd>
          </div>
        ))}
      </dl>
      <FuturePlaceholders />
    </div>
  );
}

function CustomFieldInputs(props: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  const fields = props.fields.filter((field) => !field.isSystem);
  if (fields.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{t("common.custom_fields")}</h3>
      <div className="grid grid-cols-2 gap-3">
        {fields.map((field) => (
          <CustomFieldInput field={field} key={field.id} value={props.values?.[field.key]} />
        ))}
      </div>
    </section>
  );
}

function CustomFieldInput(props: { field: FieldDefinition; value: unknown }) {
  const name = `custom:${props.field.key}`;
  if (props.field.dataType === "boolean")
    return (
      <label className="mt-6 flex items-center gap-2 text-sm">
        <input
          defaultChecked={props.value === true || props.value === "true"}
          name={name}
          type="checkbox"
        />{" "}
        {props.field.label}
      </label>
    );
  if (props.field.dataType === "select")
    return (
      <label className="block text-sm">
        <span className="font-medium text-slate-700">{props.field.label}</span>
        <select
          className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2"
          defaultValue={String(props.value ?? "")}
          name={name}
          required={props.field.isRequired}
        >
          <option value="">{t("common.select")}</option>
          {fieldOptions(props.field).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <Field
      defaultValue={props.value == null ? "" : String(props.value)}
      label={props.field.label}
      name={name}
      required={props.field.isRequired}
      type={
        props.field.dataType === "number"
          ? "number"
          : props.field.dataType === "date"
            ? "date"
            : "text"
      }
    />
  );
}

function CustomFieldManager(props: {
  fields: FieldDefinition[];
  onDelete: (fieldId: string) => Promise<void>;
  onSave: (payload: Record<string, unknown>, fieldId?: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const dataType = stringValue(form, "dataType") as FieldDataType;
    const options =
      dataType === "select"
        ? stringValue(form, "options")
            .split(",")
            .map((option) => option.trim())
            .filter(Boolean)
        : [];
    const payload = removeEmptyValues({
      dataType,
      description: stringValue(form, "description"),
      isRequired: form.get("isRequired") === "on",
      key: editing ? undefined : normalizeFieldKey(stringValue(form, "key")),
      label: stringValue(form, "label"),
      options,
    });
    await props.onSave(payload, editing?.id);
    setEditing(null);
    formElement.reset();
  }
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-surface-border p-4">
        <h3 className="font-semibold">{editing ? "Edit custom field" : "Create custom field"}</h3>
        <form className="mt-4 grid grid-cols-2 gap-3" onSubmit={handleSubmit}>
          <Field defaultValue={editing?.label} label="Label" name="label" required />
          <Field defaultValue={editing?.key} label="Key" name="key" required={!editing} />
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Type</span>
            <select
              className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2"
              defaultValue={editing?.dataType ?? "text"}
              name="dataType"
            >
              {fieldTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <Field
            defaultValue={fieldOptions(editing).join(", ")}
            label="Select options"
            name="options"
            placeholder="Option A, Option B"
          />
          <Field defaultValue={editing?.description} label="Description" name="description" />
          <label className="mt-7 flex items-center gap-2 text-sm">
            <input defaultChecked={editing?.isRequired} name="isRequired" type="checkbox" />{" "}
            Required
          </label>
          <div className="col-span-2 flex gap-2">
            <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white" type="submit">
              Save field
            </button>
            {editing ? (
              <button
                className="rounded-lg border px-4 py-2 text-sm"
                type="button"
                onClick={() => setEditing(null)}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
      </section>
      <section>
        <h3 className="mb-2 font-semibold">Contact custom fields</h3>
        {props.fields.length ? (
          <div className="space-y-2">
            {props.fields.map((field) => (
              <div
                className="flex items-center justify-between rounded-lg border border-surface-border p-3 text-sm"
                key={field.id}
              >
                <div>
                  <div className="font-medium">{field.label}</div>
                  <div className="text-xs text-slate-500">
                    {field.key} · {field.dataType}
                    {field.isSystem ? " · system" : ""}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    className="rounded border px-3 py-1"
                    disabled={field.isSystem}
                    type="button"
                    onClick={() => setEditing(field)}
                  >
                    Edit
                  </button>
                  <button
                    className="rounded border px-3 py-1 text-red-600"
                    disabled={field.isSystem}
                    type="button"
                    onClick={() => void props.onDelete(field.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-slate-500">
            No custom fields yet.
          </p>
        )}
      </section>
    </div>
  );
}

function FuturePlaceholders() {
  return (
    <div className="grid grid-cols-3 gap-3 text-sm">
      <div className="rounded-lg border border-dashed p-3 text-slate-500">Leads placeholder</div>
      <div className="rounded-lg border border-dashed p-3 text-slate-500">
        {t("common.activities_placeholder")}
      </div>
      <div className="rounded-lg border border-dashed p-3 text-slate-500">
        {t("common.timeline_placeholder")}
      </div>
    </div>
  );
}
function Drawer(props: { children: ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30">
      <aside className="h-full w-full max-w-3xl overflow-auto bg-white p-6 shadow-xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{props.title}</h2>
          <button
            className="rounded-lg border px-3 py-1 text-sm"
            type="button"
            onClick={props.onClose}
          >
            {t("common.close")}
          </button>
        </div>
        {props.children}
      </aside>
    </div>
  );
}
function CenterModal(props: { children: ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-6">
      <section className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-panel bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{props.title}</h2>
          <button
            className="rounded-lg border px-3 py-1 text-sm"
            type="button"
            onClick={props.onClose}
          >
            {t("common.close")}
          </button>
        </div>
        {props.children}
      </section>
    </div>
  );
}
function EmailList(props: { emails: EmailRow[] }) {
  return props.emails.length ? (
    <div className="space-y-1">
      {props.emails.map((email) => (
        <div key={`${email.email}-${email.label}`}>
          <span>{email.email}</span>
          {email.label ? <span className="ml-2 text-xs text-slate-500">{email.label}</span> : null}
          {email.isPrimary ? (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
              {t("common.primary_lower")}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  ) : (
    <>-</>
  );
}
function PhoneList(props: { phones: PhoneRow[] }) {
  return props.phones.length ? (
    <div className="space-y-1">
      {props.phones.map((phone) => (
        <div key={`${phone.phone}-${phone.label}`}>
          <span>{phone.phone}</span>
          {phone.label ? <span className="ml-2 text-xs text-slate-500">{phone.label}</span> : null}
          {phone.isPrimary ? (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
              {t("common.primary_lower")}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  ) : (
    <>-</>
  );
}
function Field(props: {
  defaultValue?: string | null;
  label: string;
  name: string;
  placeholder?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-slate-700">{props.label}</span>
      <input
        className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2"
        defaultValue={props.defaultValue ?? ""}
        name={props.name}
        placeholder={props.placeholder}
        required={props.required}
        type={props.type ?? "text"}
      />
    </label>
  );
}
function DuplicateWarningPanel(props: {
  onCancel: () => void;
  onForce: () => void;
  warning: DuplicateWarning;
}) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="font-semibold">{t("duplicate.title")}</div>
      <p className="mt-1">{t("duplicate.description")}</p>
      <pre className="mt-3 max-h-40 overflow-auto rounded bg-white/70 p-3 text-xs">
        {JSON.stringify(props.warning.duplicates, null, 2)}
      </pre>
      <div className="mt-3 flex gap-2">
        <button
          className="rounded border border-amber-300 px-3 py-1"
          type="button"
          onClick={props.onCancel}
        >
          {t("common.cancel")}
        </button>
        <button
          className="rounded bg-amber-700 px-3 py-1 text-white"
          type="button"
          onClick={props.onForce}
        >
          {t("duplicate.force_create")}
        </button>
      </div>
    </div>
  );
}
function RowActions(props: { onArchive: () => void; onEdit: () => void; onView: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <button className="text-slate-600 hover:text-slate-950" type="button" onClick={props.onView}>
        {t("common.view")}
      </button>
      <button className="text-slate-600 hover:text-slate-950" type="button" onClick={props.onEdit}>
        {t("common.edit")}
      </button>
      <button className="text-red-600 hover:text-red-700" type="button" onClick={props.onArchive}>
        {t("common.delete")}
      </button>
    </div>
  );
}
function ListState(props: { description: string; title: string }) {
  return (
    <section className="rounded-panel border border-surface-border bg-white p-8 text-center shadow-sm">
      <h3 className="text-lg font-semibold">{props.title}</h3>
      <p className="mt-2 text-sm text-slate-500">{props.description}</p>
    </section>
  );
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
      className={`mx-auto max-w-xl rounded-panel border p-8 text-center shadow-sm ${props.tone === "danger" ? "border-red-200 bg-red-50" : "border-surface-border bg-white"}`}
    >
      <h2 className="text-xl font-semibold">{props.title}</h2>
      <p className="mt-2 text-sm text-slate-600">{props.description}</p>
      {props.actionHref ? (
        <a
          className="mt-4 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm text-white"
          href={props.actionHref}
        >
          {props.actionLabel}
        </a>
      ) : null}
    </section>
  );
}
function Banner(props: { children: ReactNode; tone?: "danger" }) {
  return (
    <div
      className={`rounded-lg border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}
    >
      {props.children}
    </div>
  );
}
function TagLine(props: { tags: string[] }) {
  if (props.tags.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {props.tags.map((tag) => (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600" key={tag}>
          {tag}
        </span>
      ))}
    </div>
  );
}

function collectCustomFields(form: FormData, fields: FieldDefinition[]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const key = `custom:${field.key}`;
    if (field.dataType === "boolean") values[field.key] = form.get(key) === "on";
    else {
      const value = stringValue(form, key);
      if (value) values[field.key] = field.dataType === "number" ? Number(value) : value;
    }
  }
  return values;
}
function initialEmails(rows?: EmailRow[], primaryEmail?: string | null): EmailRow[] {
  const values = rows?.length
    ? rows
    : primaryEmail
      ? [{ email: primaryEmail, isPrimary: true, label: "work" }]
      : [{ email: "", isPrimary: true, label: "work" }];
  return normalizeEmailState(values);
}
function initialPhones(rows?: PhoneRow[], primaryPhone?: string | null): PhoneRow[] {
  const values = rows?.length
    ? rows
    : primaryPhone
      ? [{ isPrimary: true, label: "mobile", phone: primaryPhone }]
      : [{ isPrimary: true, label: "mobile", phone: "" }];
  return normalizePhoneState(values);
}
function normalizeEmailState(rows: EmailRow[]): EmailRow[] {
  const filled = rows
    .filter((row) => row.email.trim())
    .map((row) => ({ ...row, email: row.email.trim().toLowerCase() }));
  if (filled.length === 0) return [];
  if (filled.length === 1) return [{ ...filled[0]!, isPrimary: true }];
  if (!filled.some((row) => row.isPrimary)) filled[0]!.isPrimary = true;
  let seen = false;
  return filled.map((row) => {
    if (!row.isPrimary) return row;
    if (seen) return { ...row, isPrimary: false };
    seen = true;
    return row;
  });
}
function normalizePhoneState(rows: PhoneRow[]): PhoneRow[] {
  const filled = rows
    .filter((row) => row.phone.trim())
    .map((row) => ({ ...row, phone: row.phone.trim() }));
  if (filled.length === 0) return [];
  if (filled.length === 1) return [{ ...filled[0]!, isPrimary: true }];
  if (!filled.some((row) => row.isPrimary)) filled[0]!.isPrimary = true;
  let seen = false;
  return filled.map((row) => {
    if (!row.isPrimary) return row;
    if (seen) return { ...row, isPrimary: false };
    seen = true;
    return row;
  });
}
function removeEmptyValues(input: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined && value !== ""),
  );
}
function stringValue(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}
function stringCustomField(fields: Record<string, unknown> | undefined, key: string): string {
  const value = fields?.[key];
  return typeof value === "string" ? value : "";
}
function arrayCustomField(fields: Record<string, unknown> | undefined, key: string): string[] {
  const value = fields?.[key];
  return Array.isArray(value) ? value.map(String) : [];
}
function extractTags(item: ContactListItem): string[] {
  return item.tags ?? [];
}
function contactName(contact: ContactRecord) {
  const combined = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
  return combined.trim() || contact.fullName || "Unnamed contact";
}
function formatLocation(input?: AddressRecord | Record<string, unknown> | null) {
  if (!input) return "-";
  if ("city" in input || "state" in input)
    return (
      [
        typeof input.city === "string" ? input.city : undefined,
        typeof input.state === "string" ? input.state : undefined,
      ]
        .filter(Boolean)
        .join(", ") || "-"
    );
  return "-";
}
function displayValue(value: unknown) {
  if (value === undefined || value === null || value === "") return "-";
  return String(value);
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
function drawerTitle(mode: DrawerMode) {
  const titles: Record<DrawerMode, string> = {
    "edit-contact": t("contacts.edit"),
    "edit-organization": t("organizations.edit"),
    "manage-fields": t("contacts.manage_fields"),
    "new-contact": t("contacts.new"),
    "new-organization": t("organizations.new"),
    "view-contact": t("contacts.view"),
    "view-organization": t("organizations.view"),
  };
  return titles[mode];
}
function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "error" in payload)
    return String((payload as { error?: unknown }).error);
  return t("error.request_failed");
}
function createdByName(user?: UserSummary | null) {
  return user?.name || user?.email || "-";
}
function formatDate(value?: string) {
  return value ? new Date(value).toLocaleString() : "-";
}
function isSupportedField(field: FieldDefinition) {
  return fieldTypes.includes(field.dataType as FieldDataType);
}
function fieldOptions(field?: FieldDefinition | null) {
  return Array.isArray(field?.options) ? field.options.map(String) : [];
}
function normalizeFieldKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
function renderCustomValue(field: FieldDefinition, value: unknown) {
  if (field.dataType === "boolean") return value === true ? t("common.yes") : t("common.no");
  if (field.dataType === "date" && typeof value === "string") return value;
  return value;
}
function isReactNode(value: unknown): value is ReactNode {
  return typeof value === "object" && value !== null && "key" in value;
}
function getCsvHeaders(csv: string) {
  return parseCsvRows(csv)[0] ?? [];
}
function mapCsvForContactImport(
  csv: string,
  mapping: Record<string, string>,
  fields: FieldDefinition[],
  defaultType: "person" | "organization",
) {
  const rows = parseCsvRows(csv);
  const headers = rows.shift() ?? [];
  const standardHeaders = [
    "type",
    "first_name",
    "last_name",
    "full_name",
    "email",
    "phone",
    "organization_id",
    "tags",
    "street",
    "city",
    "state",
    "country",
    "postal_code",
    "custom_fields",
  ];
  const headerIndex = Object.fromEntries(headers.map((header, index) => [header, index]));
  const customFields = fields.filter((field) => !field.isSystem);
  const outputRows = rows
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row) => {
      const custom: Record<string, unknown> = {};
      for (const field of customFields) {
        const source = mapping[`custom:${field.key}`];
        const value = source ? row[headerIndex[source] ?? -1]?.trim() : "";
        if (value) custom[field.key] = field.dataType === "number" ? Number(value) : value;
      }
      return standardHeaders.map((target) =>
        target === "custom_fields"
          ? JSON.stringify(custom)
          : target === "type"
            ? getMappedValue(row, headerIndex, mapping.type) || defaultType
            : getMappedValue(row, headerIndex, mapping[target]),
      );
    });
  return [standardHeaders, ...outputRows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}
function getMappedValue(row: string[], headerIndex: Record<string, number>, source?: string) {
  return source ? (row[headerIndex[source] ?? -1] ?? "") : "";
}
function guessHeader(key: string, label: string, headers: string[]) {
  const aliases: Record<string, string[]> = {
    city: ["city", "cidade"],
    country: ["country", "pais"],
    email: ["email", "e_mail", "primary_email"],
    first_name: ["first_name", "firstname", "nome"],
    full_name: ["full_name", "name", "nome_completo", "company", "company_name", "empresa"],
    last_name: ["last_name", "lastname", "sobrenome"],
    phone: ["phone", "telefone", "primary_phone"],
    postal_code: ["postal_code", "zip", "zipcode", "cep"],
    state: ["state", "estado"],
    street: ["street", "address", "endereco"],
    tags: ["tags", "tag"],
    type: ["type", "tipo"],
  };
  const normalized = headers.map((header) => ({ header, value: normalizeCsvKey(header) }));
  const candidates = [key.replace(/^custom:/, ""), label, ...(aliases[key] ?? [])].map(
    normalizeCsvKey,
  );
  return normalized.find((item) => candidates.includes(item.value))?.header ?? "";
}
function normalizeCsvKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
function escapeCsvCell(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}
function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    const next = input[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
      continue;
    }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
