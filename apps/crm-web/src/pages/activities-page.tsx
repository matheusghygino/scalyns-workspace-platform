import { displayName, fetchJson, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useState } from "react";

type ActivityTypeKey = "task" | "call" | "meeting" | "email_followup" | "note" | "visit";
type ActivityStatus = "pending" | "completed" | "canceled" | "archived";
type ActivityPriority = "low" | "medium" | "high" | "urgent";
type ViewMode = "list" | "month" | "week";
type ListStatusView = "pending" | "completed";

interface ActivityTag { color: string; id?: string; name: string }
interface ActivityType { color?: string | null; key: ActivityTypeKey; label: string }
interface ActivityRecord { contact?: ContactSummary | null; contactId?: string | null; description?: string | null; dueAt?: string | null; id: string; isOverdue?: boolean; lead?: LeadSummary | null; leadId?: string | null; organization?: OrganizationSummary | null; organizationId?: string | null; owner?: UserSummary | null; ownerMembershipId: string; priority: ActivityPriority; status: ActivityStatus; tags?: ActivityTag[]; title: string; type: ActivityTypeKey }
interface ContactSummary { firstName?: string | null; fullName?: string | null; id: string; lastName?: string | null; primaryEmail?: string | null }
interface OrganizationSummary { id: string; name?: string | null }
interface LeadSummary { id: string; title?: string | null }
interface UserSummary { email?: string | null; id?: string | null; name?: string | null }
interface MembershipRow { membership: { id: string; status?: string }; user: UserSummary }

const activityTypes: ActivityTypeKey[] = ["task", "call", "meeting", "email_followup", "note", "visit"];
const priorities: ActivityPriority[] = ["low", "medium", "high", "urgent"];
const statuses: ActivityStatus[] = ["pending", "completed", "canceled", "archived"];
const tagColors = ["#64748b", "#2563eb", "#16a34a", "#ca8a04", "#dc2626", "#9333ea"];

export function ActivitiesPage(props: { workspaceId: string }) {
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [calendarActivities, setCalendarActivities] = useState<ActivityRecord[]>([]);
  const [types, setTypes] = useState<ActivityType[]>([]);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [leads, setLeads] = useState<LeadSummary[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [listStatusView, setListStatusView] = useState<ListStatusView>("pending");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ contactId: "", dueFrom: "", dueTo: "", leadId: "", overdue: "", ownerMembershipId: "", priority: "", status: "", type: "" });
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [modalActivity, setModalActivity] = useState<ActivityRecord | null>(null);
  const [modalError, setModalError] = useState("");
  const [modalMode, setModalMode] = useState<"create" | "edit" | "view" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => { void loadReferenceData(); }, [props.workspaceId]);
  useEffect(() => { void loadActivities(); }, [props.workspaceId, filters]);
  useEffect(() => { void loadCalendarActivities(); }, [props.workspaceId, filters, viewMode, calendarDate]);

  async function loadReferenceData() {
    if (!props.workspaceId) return;
    const [typesResponse, membersResponse, contactsResponse, organizationsResponse, leadsResponse] = await Promise.all([
      fetchJson("/activity-types", { workspaceId: props.workspaceId }),
      fetchJson("/memberships", { workspaceId: props.workspaceId }),
      fetchJson("/contacts?type=person&limit=100", { workspaceId: props.workspaceId }),
      fetchJson("/organizations?limit=100", { workspaceId: props.workspaceId }),
      fetchJson("/leads?limit=200", { workspaceId: props.workspaceId }),
    ]);
    if (typesResponse.ok) setTypes(((await typesResponse.json()).activityTypes ?? []) as ActivityType[]);
    if (membersResponse.ok) setMemberships(((await membersResponse.json()).memberships ?? []).filter((row: MembershipRow) => row.membership.status !== "disabled" && row.membership.status !== "archived"));
    if (contactsResponse.ok) setContacts(((await contactsResponse.json()).contacts ?? []).map((item: { contact: ContactSummary }) => item.contact));
    if (organizationsResponse.ok) setOrganizations((await organizationsResponse.json()).organizations ?? []);
    if (leadsResponse.ok) setLeads((await leadsResponse.json()).leads ?? []);
  }

  async function loadActivities(searchValue = search) {
    if (!props.workspaceId) return;
    setLoading(true);
    setError("");
    try {
      const query = activityQuery(searchValue);
      const response = await fetchJson(`/activities?${query}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(payload));
      setActivities(payload.activities ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("activities.error_load"));
    } finally {
      setLoading(false);
    }
  }

  async function loadCalendarActivities() {
    if (!props.workspaceId || viewMode === "list") return;
    const { start, end } = calendarRange(calendarDate, viewMode);
    const query = activityQuery(search, { end: end.toISOString(), start: start.toISOString() });
    const response = await fetchJson(`/activities/calendar?${query}`, { workspaceId: props.workspaceId });
    if (response.ok) setCalendarActivities((await response.json()).activities ?? []);
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); await loadActivities(search); await loadCalendarActivities(); }

  async function submitActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setModalError("");
    setError("");
    const form = new FormData(event.currentTarget);
    const type = stringValue(form, "type") as ActivityTypeKey;
    const tagNames = stringValue(form, "tags").split(",").map((value) => value.trim()).filter(Boolean);
    const payload = removeEmptyValues({
      contactId: stringValue(form, "contactId"),
      description: stringValue(form, "description"),
      dueAt: toIsoDateTime(stringValue(form, "dueAt")),
      leadId: stringValue(form, "leadId"),
      organizationId: stringValue(form, "organizationId"),
      ownerMembershipId: stringValue(form, "ownerMembershipId"),
      priority: stringValue(form, "priority"),
      status: stringValue(form, "status"),
      tags: tagNames.map((name, index) => ({ color: tagColors[index % tagColors.length], name })),
      title: stringValue(form, "title"),
      type,
    });
    if (!type) { setModalError(t("activities.type_required")); return; }
    if (["task", "call", "meeting"].includes(type) && !payload.dueAt) { setModalError(t("activities.due_required")); return; }
    const editing = modalMode === "edit" && modalActivity;
    const response = await fetchJson(editing ? `/activities/${modalActivity.id}` : "/activities", { body: payload, csrf: true, method: editing ? "PATCH" : "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setModalError(getApiErrorMessage(result)); return; }
    setModalMode(null);
    setModalActivity(null);
    setSuccess(editing ? t("activities.updated") : t("activities.created"));
    await loadActivities();
    await loadCalendarActivities();
  }

  async function completeActivity(activity: ActivityRecord) { await actionActivity(activity, `/activities/${activity.id}/complete`, "POST", t("activities.completed")); }
  async function reopenActivity(activity: ActivityRecord) { await actionActivity(activity, `/activities/${activity.id}/reopen`, "POST", t("activities.reopened")); }
  async function deleteActivity(activity: ActivityRecord) {
    if (!confirm(t("activities.confirm_delete"))) return;
    await actionActivity(activity, `/activities/${activity.id}`, "DELETE", t("activities.deleted"));
  }

  async function actionActivity(activity: ActivityRecord, path: string, method: string, message: string) {
    const response = await fetchJson(path, { csrf: true, method, workspaceId: props.workspaceId });
    if (!response.ok) { const message = getApiErrorMessage(await response.json()); if (modalMode) setModalError(message); else setError(message); return; }
    setSuccess(message);
    if (modalActivity?.id === activity.id && method === "DELETE") setModalMode(null);
    await loadActivities();
    await loadCalendarActivities();
  }

  function activityQuery(searchValue: string, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({ limit: "200", ...extra });
    if (searchValue.trim()) query.set("search", searchValue.trim());
    for (const [key, value] of Object.entries(filters)) {
      if (!value) continue;
      if (key === "dueFrom" || key === "dueTo") query.set(key, new Date(`${value}T00:00:00`).toISOString());
      else query.set(key, value);
    }
    return query.toString();
  }

  const typeOptions = (types.length ? types : activityTypes.map((key) => ({ key, label: t(`activities.type_${key}`) }))).map((type) => ({ ...type, label: t(`activities.type_${type.key}`) }));
  const todayActivities = activities.filter((activity) => sameDay(activity.dueAt, new Date()));
  const openActivities = activities.filter((activity) => activity.status !== "completed" && activity.status !== "archived" && activity.status !== "canceled");
  const pendingActivities = activities.filter((activity) => activity.status === "pending");
  const completedActivities = activities.filter((activity) => activity.status === "completed");
  const visibleListActivities = listStatusView === "pending" ? pendingActivities : completedActivities;
  const overdueActivities = activities.filter((activity) => activity.isOverdue);

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-[28px] border border-surface-border bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 p-6 text-white">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-300">{t("nav.activities")}</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">{t("activities.title")}</h2><p className="mt-2 max-w-2xl text-sm text-slate-300">{t("activities.description")}</p></div>
          <button className="rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 shadow-sm" type="button" onClick={() => { setModalActivity(null); setModalError(""); setModalMode("create"); }}>{t("activities.new")}</button>
          </div>
          <div className="mt-6 grid gap-3 md:grid-cols-4"><MetricCard label={t("activities.metric_open")} value={openActivities.length} /><MetricCard label={t("activities.metric_today")} value={todayActivities.length} /><MetricCard label={t("activities.metric_overdue")} value={overdueActivities.length} tone="danger" /><MetricCard label={t("activities.metric_done")} value={activities.filter((activity) => activity.status === "completed").length} tone="success" /></div>
        </div>
        <form className="grid gap-3 p-4 lg:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(140px,1fr))_auto]" onSubmit={handleSearch}>
          <input className="rounded-2xl border border-surface-border bg-slate-50 px-4 py-3 text-sm outline-none focus:border-slate-400 focus:bg-white" placeholder={t("activities.search_placeholder")} value={search} onChange={(event) => setSearch(event.target.value)} />
          <FilterSelect label={t("common.type")} value={filters.type} onChange={(value) => setFilters((current) => ({ ...current, type: value }))} options={typeOptions.map((type) => ({ label: type.label, value: type.key }))} />
          <FilterSelect label={t("common.owner")} value={filters.ownerMembershipId} onChange={(value) => setFilters((current) => ({ ...current, ownerMembershipId: value }))} options={memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} />
          <FilterSelect label={t("common.status")} value={filters.status} onChange={(value) => setFilters((current) => ({ ...current, status: value }))} options={statuses.map((status) => ({ label: t(`activities.status_${status}`), value: status }))} />
          <FilterSelect label={t("activities.overdue")} value={filters.overdue} onChange={(value) => setFilters((current) => ({ ...current, overdue: value }))} options={[{ label: t("common.yes"), value: "true" }, { label: t("common.no"), value: "false" }]} />
          <div className="flex items-end gap-2"><button className="rounded-2xl bg-slate-950 px-4 py-3 text-sm text-white" type="submit">{t("common.search")}</button><button className="rounded-2xl border border-surface-border px-4 py-3 text-sm" type="button" onClick={() => setFilters({ contactId: "", dueFrom: "", dueTo: "", leadId: "", overdue: "", ownerMembershipId: "", priority: "", status: "", type: "" })}>{t("common.clear")}</button></div>
          <details className="lg:col-span-full"><summary className="cursor-pointer text-sm font-medium text-slate-600">{t("activities.advanced_filters")}</summary><div className="mt-3 grid gap-3 md:grid-cols-3 lg:grid-cols-5"><FilterSelect label={t("common.priority")} value={filters.priority} onChange={(value) => setFilters((current) => ({ ...current, priority: value }))} options={priorities.map((priority) => ({ label: t(`activities.priority_${priority}`), value: priority }))} /><DateFilter label={t("activities.due_from")} value={filters.dueFrom} onChange={(value) => setFilters((current) => ({ ...current, dueFrom: value }))} /><DateFilter label={t("activities.due_to")} value={filters.dueTo} onChange={(value) => setFilters((current) => ({ ...current, dueTo: value }))} /><FilterSelect label={t("common.contact")} value={filters.contactId} onChange={(value) => setFilters((current) => ({ ...current, contactId: value }))} options={contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} /><FilterSelect label={t("common.lead")} value={filters.leadId} onChange={(value) => setFilters((current) => ({ ...current, leadId: value }))} options={leads.map((lead) => ({ label: lead.title ?? lead.id, value: lead.id }))} /></div></details>
        </form>
      </section>

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner>{success}</Banner> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-2xl border border-surface-border bg-white p-1 text-sm shadow-sm">{(["list", "month", "week"] as ViewMode[]).map((mode) => <button className={`rounded-xl px-4 py-2 ${viewMode === mode ? "bg-slate-900 text-white" : "text-slate-600"}`} key={mode} type="button" onClick={() => setViewMode(mode)}>{t(`activities.view_${mode}`)}</button>)}</div>
        {viewMode !== "list" ? <div className="flex items-center gap-2"><button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={() => setCalendarDate(shiftCalendar(calendarDate, viewMode, -1))}>‹</button><span className="min-w-48 text-center text-sm font-medium">{calendarTitle(calendarDate, viewMode)}</span><button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={() => setCalendarDate(shiftCalendar(calendarDate, viewMode, 1))}>›</button></div> : null}
      </div>

      {viewMode === "list" ? <div className="flex w-fit rounded-2xl border border-surface-border bg-white p-1 text-sm shadow-sm"><button className={`rounded-xl px-4 py-2 ${listStatusView === "pending" ? "bg-slate-900 text-white" : "text-slate-600"}`} type="button" onClick={() => setListStatusView("pending")}>{t("activities.pending_list")} ({pendingActivities.length})</button><button className={`rounded-xl px-4 py-2 ${listStatusView === "completed" ? "bg-slate-900 text-white" : "text-slate-600"}`} type="button" onClick={() => setListStatusView("completed")}>{t("activities.completed_list")} ({completedActivities.length})</button></div> : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      {viewMode === "list" ? <ActivityList activities={visibleListActivities} listStatusView={listStatusView} loading={loading} onComplete={completeActivity} onDelete={deleteActivity} onEdit={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("edit"); }} onReopen={reopenActivity} onView={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} /> : <ActivityCalendar activities={calendarActivities} date={calendarDate} mode={viewMode} onOpen={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} />}
        <TodoPanel activities={openActivities} onComplete={completeActivity} onOpen={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} />
      </div>

      {modalMode ? <ActivityModal activity={modalActivity} contacts={contacts} error={modalError} leads={leads} memberships={memberships} mode={modalMode} organizations={organizations} types={typeOptions} onClose={() => { setModalActivity(null); setModalError(""); setModalMode(null); }} onComplete={completeActivity} onDelete={deleteActivity} onEdit={() => { setModalError(""); setModalMode("edit"); }} onReopen={reopenActivity} onSubmit={submitActivity} /> : null}
    </div>
  );
}

function ActivityList(props: { activities: ActivityRecord[]; listStatusView: ListStatusView; loading: boolean; onComplete: (activity: ActivityRecord) => void; onDelete: (activity: ActivityRecord) => void; onEdit: (activity: ActivityRecord) => void; onReopen: (activity: ActivityRecord) => void; onView: (activity: ActivityRecord) => void }) {
  if (props.loading) return <ListState title={t("activities.loading")} description={t("activities.loading_description")} />;
  if (!props.activities.length) return <ListState title={props.listStatusView === "pending" ? t("activities.empty_pending_title") : t("activities.empty_completed_title")} description={props.listStatusView === "pending" ? t("activities.empty_pending_description") : t("activities.empty_completed_description")} />;
  return <div className="overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm"><table className="min-w-full divide-y divide-slate-100 text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t("common.title")}</th><th className="px-4 py-3">{t("common.type")}</th><th className="px-4 py-3">{t("common.owner")}</th><th className="px-4 py-3">{t("activities.due_at")}</th><th className="px-4 py-3">{t("common.status")}</th><th className="px-4 py-3 text-right">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.activities.map((activity) => <tr key={activity.id}><td className="px-4 py-3"><button className="font-medium text-slate-950 hover:underline" type="button" onClick={() => props.onView(activity)}>{activity.title}</button><TagLine tags={activity.tags ?? []} />{activity.isOverdue ? <span className="mt-1 inline-block rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{t("activities.overdue")}</span> : null}</td><td className="px-4 py-3">{t(`activities.type_${activity.type}`)}</td><td className="px-4 py-3">{activity.owner?.name || activity.owner?.email || "-"}</td><td className="px-4 py-3">{formatDate(activity.dueAt)}</td><td className="px-4 py-3"><StatusBadge status={activity.status} /></td><td className="px-4 py-3"><div className="flex justify-end gap-2"><button className="text-slate-600" type="button" onClick={() => props.onEdit(activity)}>{t("common.edit")}</button>{activity.status === "completed" ? <button className="text-slate-600" type="button" onClick={() => props.onReopen(activity)}>{t("activities.reopen")}</button> : <button className="text-emerald-700" type="button" onClick={() => props.onComplete(activity)}>{t("activities.complete")}</button>}<button className="text-red-600" type="button" onClick={() => props.onDelete(activity)}>{t("common.delete")}</button></div></td></tr>)}</tbody></table></div>;
}

function ActivityCalendar(props: { activities: ActivityRecord[]; date: Date; mode: "month" | "week"; onOpen: (activity: ActivityRecord) => void }) {
  const days = props.mode === "month" ? monthDays(props.date) : weekDays(props.date);
  return <div className={`grid gap-3 ${props.mode === "month" ? "lg:grid-cols-7" : "lg:grid-cols-7"}`}>{days.map((day) => { const items = props.activities.filter((activity) => sameDay(activity.dueAt, day)); return <section className="min-h-36 rounded-panel border border-surface-border bg-white p-3 shadow-sm" key={day.toISOString()}><div className="text-xs font-semibold uppercase text-slate-500">{day.toLocaleDateString(undefined, { day: "2-digit", weekday: "short" })}</div><div className="mt-3 space-y-2">{items.map((activity) => <button className={`block w-full rounded-lg border px-3 py-2 text-left text-xs ${activity.isOverdue ? "border-red-200 bg-red-50" : "border-slate-100 bg-slate-50"}`} key={activity.id} type="button" onClick={() => props.onOpen(activity)}><span className="block font-medium text-slate-900">{activity.title}</span><span className="text-slate-500">{formatTime(activity.dueAt)} · {t(`activities.type_${activity.type}`)}</span></button>)}</div></section>; })}</div>;
}

function TodoPanel(props: { activities: ActivityRecord[]; onComplete: (activity: ActivityRecord) => void; onOpen: (activity: ActivityRecord) => void }) {
  const sorted = [...props.activities].sort((a, b) => (a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER) - (b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER)).slice(0, 12);
  return <aside className="rounded-[24px] border border-surface-border bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><div><h3 className="text-lg font-semibold">{t("activities.todo_title")}</h3><p className="text-sm text-slate-500">{t("activities.todo_description")}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{props.activities.length}</span></div><div className="mt-4 space-y-2">{sorted.length ? sorted.map((activity) => <div className={`group rounded-2xl border p-3 ${activity.isOverdue ? "border-red-200 bg-red-50" : "border-slate-100 bg-slate-50"}`} key={activity.id}><div className="flex gap-3"><button className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-slate-300 bg-white hover:border-emerald-500" title={t("activities.complete")} type="button" onClick={() => props.onComplete(activity)} /><button className="min-w-0 flex-1 text-left" type="button" onClick={() => props.onOpen(activity)}><span className="block truncate text-sm font-semibold text-slate-950">{activity.title}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(activity.dueAt)} · {t(`activities.priority_${activity.priority}`)}</span></button></div></div>) : <div className="rounded-2xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-500">{t("activities.todo_empty")}</div>}</div></aside>;
}

function ActivityModal(props: { activity: ActivityRecord | null; contacts: ContactSummary[]; error: string; leads: LeadSummary[]; memberships: MembershipRow[]; mode: "create" | "edit" | "view"; organizations: OrganizationSummary[]; types: ActivityType[]; onClose: () => void; onComplete: (activity: ActivityRecord) => void; onDelete: (activity: ActivityRecord) => void; onEdit: () => void; onReopen: (activity: ActivityRecord) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const readOnly = props.mode === "view";
  const activity = props.activity;
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[90vh] w-[90vw] overflow-auto rounded-panel bg-white p-6 shadow-2xl"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">{props.mode === "create" ? t("activities.new") : props.mode === "edit" ? t("activities.edit") : t("activities.detail")}</h2>{activity?.isOverdue ? <span className="mt-1 inline-block rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{t("activities.overdue")}</span> : null}</div><div className="flex gap-2">{readOnly && activity ? <button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={props.onEdit}>{t("common.edit")}</button> : null}{readOnly && activity && activity.status === "completed" ? <button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={() => props.onReopen(activity)}>{t("activities.reopen")}</button> : null}{readOnly && activity && activity.status !== "completed" ? <button className="rounded-lg border border-emerald-200 px-3 py-1 text-sm text-emerald-700" type="button" onClick={() => props.onComplete(activity)}>{t("activities.complete")}</button> : null}{readOnly && activity ? <button className="rounded-lg border border-red-200 px-3 py-1 text-sm text-red-600" type="button" onClick={() => props.onDelete(activity)}>{t("common.delete")}</button> : null}<button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div></div>{props.error ? <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{props.error}</div> : null}{readOnly && activity ? <ActivityDetail activity={activity} /> : <ActivityForm activity={activity} contacts={props.contacts} leads={props.leads} memberships={props.memberships} organizations={props.organizations} types={props.types} onSubmit={props.onSubmit} />}</section></div>;
}

function ActivityForm(props: { activity: ActivityRecord | null; contacts: ContactSummary[]; leads: LeadSummary[]; memberships: MembershipRow[]; organizations: OrganizationSummary[]; types: ActivityType[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const activity = props.activity;
  return <form className="grid gap-4 lg:grid-cols-2" onSubmit={props.onSubmit}><Input defaultValue={activity?.title} label={t("common.title")} name="title" required /><Select defaultValue={activity?.type ?? ""} label={t("common.type")} name="type" options={props.types.map((type) => ({ label: type.label, value: type.key }))} placeholder={t("activities.select_type")} /><Select defaultValue={activity?.priority ?? "medium"} label={t("common.priority")} name="priority" options={priorities.map((priority) => ({ label: t(`activities.priority_${priority}`), value: priority }))} /><Select defaultValue={activity?.status ?? "pending"} label={t("common.status")} name="status" options={statuses.filter((status) => status !== "archived").map((status) => ({ label: t(`activities.status_${status}`), value: status }))} /><Select defaultValue={activity?.ownerMembershipId} label={t("common.owner")} name="ownerMembershipId" options={props.memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} /><Input defaultValue={toInputDateTime(activity?.dueAt)} label={t("activities.due_at")} name="dueAt" type="datetime-local" /><Select defaultValue={activity?.contactId ?? ""} label={t("common.contact")} name="contactId" options={props.contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} optional /><Select defaultValue={activity?.organizationId ?? ""} label={t("common.organization")} name="organizationId" options={props.organizations.map((organization) => ({ label: organization.name ?? organization.id, value: organization.id }))} optional /><Select defaultValue={activity?.leadId ?? ""} label={t("common.lead")} name="leadId" options={props.leads.map((lead) => ({ label: lead.title ?? lead.id, value: lead.id }))} optional /><Input defaultValue={(activity?.tags ?? []).map((tag) => tag.name).join(", ")} label={t("common.tags")} name="tags" placeholder={t("activities.tags_placeholder")} /><label className="block text-sm lg:col-span-2"><span className="font-medium text-slate-700">{t("common.description")}</span><textarea className="mt-1 min-h-28 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={activity?.description ?? ""} name="description" /></label><div className="lg:col-span-2"><button className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white" type="submit">{t("common.save")}</button></div></form>;
}

function ActivityDetail(props: { activity: ActivityRecord }) { const activity = props.activity; return <div className="grid gap-4 lg:grid-cols-3"><section className="rounded-lg border border-surface-border p-4 lg:col-span-2"><h3 className="text-lg font-semibold">{activity.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{activity.description || t("activities.no_description")}</p><TagLine tags={activity.tags ?? []} /></section><section className="space-y-3 rounded-lg border border-surface-border p-4 text-sm"><Info label={t("common.type")} value={t(`activities.type_${activity.type}`)} /><Info label={t("common.priority")} value={t(`activities.priority_${activity.priority}`)} /><Info label={t("common.status")} value={t(`activities.status_${activity.status}`)} /><Info label={t("activities.due_at")} value={formatDate(activity.dueAt)} /><Info label={t("common.owner")} value={activity.owner?.name || activity.owner?.email || "-"} /></section><section className="rounded-lg border border-surface-border p-4 lg:col-span-3"><h3 className="font-semibold">{t("activities.quick_links")}</h3><div className="mt-3 grid gap-3 md:grid-cols-3"><QuickLink label={t("common.contact")} value={activity.contact ? contactLabel(activity.contact) : "-"} /><QuickLink label={t("common.organization")} value={activity.organization?.name ?? "-"} /><QuickLink label={t("common.lead")} value={activity.lead?.title ?? "-"} /></div></section></div>; }

function FilterSelect(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; value: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-white px-3 py-2" value={props.value} onChange={(event) => props.onChange(event.target.value)}><option value="">{t("common.all")}</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function DateFilter(props: { label: string; onChange: (value: string) => void; value: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" type="date" value={props.value} onChange={(event) => props.onChange(event.target.value)} /></label>; }
function Input(props: { defaultValue?: string | null; label: string; name: string; placeholder?: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.defaultValue ?? ""} name={props.name} placeholder={props.placeholder} required={props.required} type={props.type ?? "text"} /></label>; }
function Select(props: { defaultValue?: string | null; label: string; name: string; optional?: boolean; options: Array<{ label: string; value: string }>; placeholder?: string }) {
  const initial = props.defaultValue ?? "";
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial);
  const [query, setQuery] = useState(() => props.options.find((option) => option.value === initial)?.label ?? "");
  const filtered = props.options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  return <label className="relative block text-sm" onBlur={() => window.setTimeout(() => setOpen(false), 120)}><span className="font-medium text-slate-700">{props.label}</span><input name={props.name} type="hidden" value={value} /><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder={props.placeholder ?? (props.optional ? t("common.not_linked") : t("common.select"))} value={query} onChange={(event) => { setQuery(event.target.value); setValue(""); setOpen(true); }} onFocus={() => { setOpen(true); if (!query && value) setQuery(props.options.find((option) => option.value === value)?.label ?? ""); }} />{open ? <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-surface-border bg-white p-1 shadow-xl">{props.optional ? <button className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50" type="button" onMouseDown={() => { setQuery(""); setValue(""); setOpen(false); }}>{t("common.not_linked")}</button> : null}{filtered.length ? filtered.map((option) => <button className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50" key={option.value} type="button" onMouseDown={() => { setQuery(option.label); setValue(option.value); setOpen(false); }}>{option.label}</button>) : <div className="px-3 py-2 text-slate-500">{t("common.no_results")}</div>}</div> : null}</label>;
}
function Banner(props: { children: string; tone?: "danger" }) { return <div className={`rounded-lg border p-4 text-sm ${props.tone === "danger" ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{props.children}</div>; }
function ListState(props: { description: string; title: string }) { return <section className="rounded-panel border border-surface-border bg-white p-8 text-center shadow-sm"><h3 className="text-lg font-semibold">{props.title}</h3><p className="mt-2 text-sm text-slate-500">{props.description}</p></section>; }
function MetricCard(props: { label: string; tone?: "danger" | "success"; value: number }) { const tone = props.tone === "danger" ? "text-red-300" : props.tone === "success" ? "text-emerald-300" : "text-white"; return <div className="rounded-2xl border border-white/10 bg-white/10 p-4"><div className={`text-3xl font-semibold ${tone}`}>{props.value}</div><div className="mt-1 text-xs font-medium uppercase tracking-wide text-slate-300">{props.label}</div></div>; }
function TagLine(props: { tags: ActivityTag[] }) { if (!props.tags.length) return null; return <div className="mt-2 flex flex-wrap gap-1">{props.tags.map((tag) => <span className="rounded-full px-2 py-0.5 text-xs text-white" key={`${tag.name}-${tag.color}`} style={{ backgroundColor: tag.color }}>{tag.name}</span>)}</div>; }
function StatusBadge(props: { status: ActivityStatus }) { const colors: Record<ActivityStatus, string> = { archived: "bg-slate-100 text-slate-600", canceled: "bg-amber-50 text-amber-700", completed: "bg-emerald-50 text-emerald-700", pending: "bg-blue-50 text-blue-700" }; return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status]}`}>{t(`activities.status_${props.status}`)}</span>; }
function Info(props: { label: string; value: string }) { return <div><div className="text-xs font-medium uppercase text-slate-500">{props.label}</div><div className="mt-1 text-slate-900">{props.value}</div></div>; }
function QuickLink(props: { label: string; value: string }) { return <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs font-medium uppercase text-slate-500">{props.label}</div><div className="mt-1 truncate text-sm font-medium text-slate-900">{props.value}</div></div>; }

function calendarRange(date: Date, mode: "month" | "week") { const days = mode === "month" ? monthDays(date) : weekDays(date); return { end: endOfDay(days[days.length - 1]!), start: startOfDay(days[0]!) }; }
function monthDays(date: Date) { const first = new Date(date.getFullYear(), date.getMonth(), 1); const start = startOfWeek(first); const days: Date[] = []; for (let index = 0; index < 42; index += 1) days.push(addDays(start, index)); return days; }
function weekDays(date: Date) { const start = startOfWeek(date); return Array.from({ length: 7 }, (_, index) => addDays(start, index)); }
function startOfWeek(date: Date) { const copy = startOfDay(date); copy.setDate(copy.getDate() - copy.getDay()); return copy; }
function startOfDay(date: Date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()); }
function endOfDay(date: Date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999); }
function addDays(date: Date, days: number) { const copy = new Date(date); copy.setDate(copy.getDate() + days); return copy; }
function shiftCalendar(date: Date, mode: ViewMode, amount: number) { const copy = new Date(date); if (mode === "week") copy.setDate(copy.getDate() + amount * 7); else copy.setMonth(copy.getMonth() + amount); return copy; }
function calendarTitle(date: Date, mode: ViewMode) { if (mode === "month") return date.toLocaleDateString(undefined, { month: "long", year: "numeric" }); const days = weekDays(date); return `${days[0]!.toLocaleDateString()} - ${days[6]!.toLocaleDateString()}`; }
function sameDay(value: string | null | undefined, date: Date) { if (!value) return false; const due = new Date(value); return due.getFullYear() === date.getFullYear() && due.getMonth() === date.getMonth() && due.getDate() === date.getDate(); }
function formatDate(value?: string | null) { return value ? new Date(value).toLocaleString() : "-"; }
function formatTime(value?: string | null) { return value ? new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : ""; }
function toInputDateTime(value?: string | null) { if (!value) return ""; const date = new Date(value); const offset = date.getTimezoneOffset() * 60000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
function toIsoDateTime(value: string) { return value ? new Date(value).toISOString() : ""; }
function memberName(row: MembershipRow) { return row.user.name || row.user.email || row.membership.id; }
function contactLabel(contact: ContactSummary) { const name = displayName(contact); return name !== "-" ? name : contact.primaryEmail || contact.id; }
function stringValue(form: FormData, key: string) { return String(form.get(key) ?? "").trim(); }
function removeEmptyValues(input: Record<string, unknown>) { return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "")); }
function getApiErrorMessage(payload: unknown) { if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error); return t("error.request_failed"); }
