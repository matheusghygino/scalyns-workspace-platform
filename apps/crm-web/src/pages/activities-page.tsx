import { displayName, fetchJson, t } from "@scalyns/sdk";
import { Alert, Badge, Button, EmptyState as UiEmptyState, Input as UiInput, PageHeader, Tabs, Textarea } from "@scalyns/ui";
import { FormEvent, ReactNode, useEffect, useState } from "react";
import { AttachmentPanel } from "../components/attachment-panel";
import { openCrmRecord } from "../navigation-events";

type ActivityTypeKey = "task" | "call" | "meeting" | "email_followup" | "note" | "visit";
type ActivityStatus = "pending" | "completed" | "canceled" | "archived";
type ActivityPriority = "low" | "medium" | "high" | "urgent";
type ViewMode = "list" | "month" | "week";
type ListStatusView = "pending" | "completed";
type ReminderSettings = { callMinutes: string; enabled: boolean; meetingMinutes: string; popup: boolean; sound: boolean };

interface ActivityTag { color: string; id?: string; name: string }
interface ActivityType { color?: string | null; key: ActivityTypeKey; label: string }
interface ActivityRecord { allDay?: boolean; calendarSyncEnabled?: boolean; contact?: ContactSummary | null; contactId?: string | null; description?: string | null; dueAt?: string | null; endAt?: string | null; id: string; isOverdue?: boolean; lead?: LeadSummary | null; leadId?: string | null; organization?: OrganizationSummary | null; organizationId?: string | null; owner?: UserSummary | null; ownerMembershipId: string; priority: ActivityPriority; reminderChannel?: string; reminderMinutes?: number[]; startAt?: string | null; status: ActivityStatus; tags?: ActivityTag[]; timezone?: string; title: string; type: ActivityTypeKey }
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
  const [presetLeadId, setPresetLeadId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(() => loadReminderSettings(props.workspaceId));
  const [activeReminder, setActiveReminder] = useState<ActivityRecord | null>(null);
  const [alertedReminderKeys, setAlertedReminderKeys] = useState<Set<string>>(() => new Set());
  const [selectedActivityIds, setSelectedActivityIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => { void loadReferenceData(); }, [props.workspaceId]);
  useEffect(() => { setSelectedActivityIds([]); }, [props.workspaceId, listStatusView, viewMode, filters, search]);
  useEffect(() => { void loadActivities(); }, [props.workspaceId, filters]);
  useEffect(() => { void loadCalendarActivities(); }, [props.workspaceId, filters, viewMode, calendarDate]);
  useEffect(() => { setReminderSettings(loadReminderSettings(props.workspaceId)); setAlertedReminderKeys(new Set()); }, [props.workspaceId]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const activityId = url.searchParams.get("activityId");
    const leadId = url.searchParams.get("leadId");
    const createForLead = url.searchParams.get("createActivity") === "1" && leadId;
    if (createForLead) {
      setPresetLeadId(leadId!);
      setModalActivity(null);
      setModalError("");
      setModalMode("create");
      cleanRecordParams(url, ["createActivity", "leadId"]);
      return;
    }
    if (activityId) {
      cleanRecordParams(url, ["activityId"]);
      void fetchJson(`/activities/${activityId}`, { workspaceId: props.workspaceId }).then(async (response) => {
        if (!response.ok) return;
        const payload = await response.json() as { activity?: ActivityRecord };
        if (payload.activity) { setModalActivity(payload.activity); setModalError(""); setModalMode("view"); }
      }).catch(() => undefined);
    }
  }, [props.workspaceId]);
  useEffect(() => {
    if (!reminderSettings.enabled) return;
    const timer = window.setInterval(() => checkActivityReminders(), 30_000);
    checkActivityReminders();
    return () => window.clearInterval(timer);
  }, [activities, reminderSettings, alertedReminderKeys]);

  async function loadReferenceData() {
    if (!props.workspaceId) return;
    const [typesResponse, membersResponse, contactsResponse, organizationsResponse, leadsResponse] = await Promise.all([
      fetchJson("/activity-types", { workspaceId: props.workspaceId }),
      fetchJson("/crm/directory", { workspaceId: props.workspaceId }),
      fetchJson("/contacts?type=person&limit=100", { workspaceId: props.workspaceId }),
      fetchJson("/organizations?limit=100", { workspaceId: props.workspaceId }),
      fetchJson("/leads?limit=200", { workspaceId: props.workspaceId }),
    ]);
    if (typesResponse.ok) setTypes(((await typesResponse.json()).activityTypes ?? []) as ActivityType[]);
    if (membersResponse.ok) setMemberships(((await membersResponse.json()).memberships ?? []).map((member: { id: string; userEmail?: string | null; userName?: string | null }) => ({ membership: { id: member.id, status: "active" }, user: { email: member.userEmail, name: member.userName } })));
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
    const startAt = toIsoDateTime(stringValue(form, "startAt"));
    const endAt = toIsoDateTime(stringValue(form, "endAt"));
    const calendarSyncEnabled = form.get("calendarSyncEnabled") === "on";
    if ((startAt && !endAt) || (!startAt && endAt)) { setModalError(t("activities.schedule_pair_required")); return; }
    if (calendarSyncEnabled && !startAt) { setModalError(t("activities.sync_requires_schedule")); return; }
    const payload = removeEmptyValues({
      calendarSyncEnabled,
      contactId: stringValue(form, "contactId"),
      description: stringValue(form, "description"),
      dueAt: toIsoDateTime(stringValue(form, "dueAt")),
      endAt: endAt || undefined,
      leadId: stringValue(form, "leadId"),
      organizationId: stringValue(form, "organizationId"),
      ownerMembershipId: stringValue(form, "ownerMembershipId"),
      priority: stringValue(form, "priority"),
      reminderChannel: stringValue(form, "reminderChannel") || undefined,
      reminderMinutes: reminderMinutes(stringValue(form, "reminderMinutes")),
      startAt: startAt || undefined,
      status: stringValue(form, "status"),
      tags: tagNames.map((name, index) => ({ color: tagColors[index % tagColors.length], name })),
      timezone: stringValue(form, "timezone") || undefined,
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
    setPresetLeadId("");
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

  async function bulkActivityAction(status: ActivityStatus) {
    if (!selectedActivityIds.length || bulkBusy) return;
    if (status === "archived" && !confirm(`${t("common.delete_selected")} (${selectedActivityIds.length})?`)) return;
    setBulkBusy(true);
    setError("");
    setSuccess("");
    const results = await Promise.all(selectedActivityIds.map(async (id) => {
      const action = status === "completed" ? "complete" : status === "canceled" ? "cancel" : status === "pending" ? "reopen" : null;
      const path = action ? `/activities/${id}/${action}` : `/activities/${id}`;
      const method = action ? "POST" : "DELETE";
      try {
        const response = await fetchJson(path, { csrf: true, method, workspaceId: props.workspaceId });
        return response.ok ? { id, ok: true } : { id, ok: false, message: getApiErrorMessage(await response.json()) };
      } catch {
        return { id, ok: false, message: t("error.request_failed") };
      }
    }));
    const failed = results.filter((result) => !result.ok);
    setSelectedActivityIds(failed.map((result) => result.id));
    const firstFailure = failed[0];
    if (firstFailure && "message" in firstFailure && firstFailure.message) setError(firstFailure.message);
    else setSuccess(status === "archived" ? t("common.bulk_deleted") : t("common.bulk_updated"));
    await loadActivities();
    await loadCalendarActivities();
    setBulkBusy(false);
  }

  function updateReminderSettings(next: ReminderSettings) {
    setReminderSettings(next);
    window.localStorage.setItem(reminderSettingsKey(props.workspaceId), JSON.stringify(next));
  }

  async function enableBrowserPopups() {
    if (!("Notification" in window)) { setError("This browser does not support desktop notifications."); return; }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") setError("Desktop notifications were not allowed by the browser.");
    else setSuccess("Desktop notifications enabled.");
  }

  function checkActivityReminders() {
    const now = Date.now();
    const candidates = activities.filter((activity) => activity.status === "pending" && activity.dueAt && (activity.type === "call" || activity.type === "meeting"));
    for (const activity of candidates) {
      const dueTime = new Date(activity.dueAt!).getTime();
      const rules = activity.type === "call" ? reminderMinutes(reminderSettings.callMinutes) : reminderMinutes(reminderSettings.meetingMinutes);
      for (const minutes of rules) {
        const reminderAt = dueTime - minutes * 60_000;
        const key = `${activity.id}:${minutes}`;
        if (now < reminderAt || now - reminderAt > 60_000 || alertedReminderKeys.has(key)) continue;
        setAlertedReminderKeys((current) => new Set(current).add(key));
        setActiveReminder(activity);
        if (reminderSettings.popup && "Notification" in window && Notification.permission === "granted") new Notification(activity.title, { body: `${t(`activities.type_${activity.type}`)} at ${formatDate(activity.dueAt)}` });
        if (reminderSettings.sound) playReminderSound();
        return;
      }
    }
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
      <PageHeader description={t("activities.description")} eyebrow={t("nav.activities")} title={t("activities.title")} actions={<Button variant="primary" onClick={() => { setModalActivity(null); setModalError(""); setModalMode("create"); }}>{t("activities.new")}</Button>} />

      <div className="grid gap-3 md:grid-cols-4"><MetricCard label={t("activities.metric_open")} value={openActivities.length} /><MetricCard label={t("activities.metric_today")} value={todayActivities.length} /><MetricCard label={t("activities.metric_overdue")} value={overdueActivities.length} tone="danger" /><MetricCard label={t("activities.metric_done")} value={activities.filter((activity) => activity.status === "completed").length} tone="success" /></div>

      <section className="rounded-panel border border-surface-border bg-surface-panel shadow-sm">
        <form className="grid gap-3 p-4 lg:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(140px,1fr))_auto]" onSubmit={handleSearch}>
          <UiInput placeholder={t("activities.search_placeholder")} value={search} onChange={(event) => setSearch(event.target.value)} />
          <FilterSelect label={t("common.type")} value={filters.type} onChange={(value) => setFilters((current) => ({ ...current, type: value }))} options={typeOptions.map((type) => ({ label: type.label, value: type.key }))} />
          <FilterSelect label={t("common.owner")} value={filters.ownerMembershipId} onChange={(value) => setFilters((current) => ({ ...current, ownerMembershipId: value }))} options={memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} />
          <FilterSelect label={t("common.status")} value={filters.status} onChange={(value) => setFilters((current) => ({ ...current, status: value }))} options={statuses.map((status) => ({ label: t(`activities.status_${status}`), value: status }))} />
          <FilterSelect label={t("activities.overdue")} value={filters.overdue} onChange={(value) => setFilters((current) => ({ ...current, overdue: value }))} options={[{ label: t("common.yes"), value: "true" }, { label: t("common.no"), value: "false" }]} />
          <div className="flex items-end gap-2"><Button variant="primary" type="submit">{t("common.search")}</Button><Button onClick={() => setFilters({ contactId: "", dueFrom: "", dueTo: "", leadId: "", overdue: "", ownerMembershipId: "", priority: "", status: "", type: "" })}>{t("common.clear")}</Button></div>
          <details className="lg:col-span-full"><summary className="cursor-pointer text-sm font-medium text-text-muted">{t("activities.advanced_filters")}</summary><div className="mt-3 grid gap-3 md:grid-cols-3 lg:grid-cols-5"><FilterSelect label={t("common.priority")} value={filters.priority} onChange={(value) => setFilters((current) => ({ ...current, priority: value }))} options={priorities.map((priority) => ({ label: t(`activities.priority_${priority}`), value: priority }))} /><DateFilter label={t("activities.due_from")} value={filters.dueFrom} onChange={(value) => setFilters((current) => ({ ...current, dueFrom: value }))} /><DateFilter label={t("activities.due_to")} value={filters.dueTo} onChange={(value) => setFilters((current) => ({ ...current, dueTo: value }))} /><FilterSelect label={t("common.contact")} value={filters.contactId} onChange={(value) => setFilters((current) => ({ ...current, contactId: value }))} options={contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} /><FilterSelect label={t("common.lead")} value={filters.leadId} onChange={(value) => setFilters((current) => ({ ...current, leadId: value }))} options={leads.map((lead) => ({ label: lead.title ?? lead.id, value: lead.id }))} /></div></details>
        </form>
      </section>

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner>{success}</Banner> : null}

      <ReminderSettingsPanel settings={reminderSettings} onRequestNotifications={() => void enableBrowserPopups()} onSave={updateReminderSettings} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<ViewMode> value={viewMode} items={(["list", "month", "week"] as ViewMode[]).map((mode) => ({ label: t(`activities.view_${mode}`), value: mode }))} onChange={setViewMode} />
        {viewMode !== "list" ? <div className="flex items-center gap-2"><Button size="sm" onClick={() => setCalendarDate(shiftCalendar(calendarDate, viewMode, -1))}>‹</Button><span className="min-w-48 text-center text-sm font-medium">{calendarTitle(calendarDate, viewMode)}</span><Button size="sm" onClick={() => setCalendarDate(shiftCalendar(calendarDate, viewMode, 1))}>›</Button></div> : null}
      </div>

      {viewMode === "list" ? <Tabs<ListStatusView> value={listStatusView} items={[{ label: `${t("activities.pending_list")} (${pendingActivities.length})`, value: "pending" }, { label: `${t("activities.completed_list")} (${completedActivities.length})`, value: "completed" }]} onChange={setListStatusView} /> : null}

      {viewMode === "list" && selectedActivityIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-panel border border-surface-border bg-surface-panel px-3 py-2 shadow-sm">
          <span className="text-sm font-medium text-text-primary">{t("common.selected")}: {selectedActivityIds.length}</span>
          <select aria-label={t("common.move_selected")} className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue="" disabled={bulkBusy} onChange={(event) => { const value = event.target.value as ActivityStatus; event.target.value = ""; if (value) void bulkActivityAction(value); }}>
            <option value="" disabled>{t("common.move_selected")}...</option>
            {(["pending", "completed", "canceled"] as ActivityStatus[]).map((status) => <option key={status} value={status}>{t(`activities.status_${status}`)}</option>)}
          </select>
          <Button variant="danger" disabled={bulkBusy} onClick={() => void bulkActivityAction("archived")}>{t("common.delete_selected")} ({selectedActivityIds.length})</Button>
          <Button disabled={bulkBusy} onClick={() => setSelectedActivityIds([])}>{t("common.clear_selection")}</Button>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      {viewMode === "list" ? <ActivityList activities={visibleListActivities} listStatusView={listStatusView} loading={loading} selectedIds={selectedActivityIds} onSelectAll={(checked) => setSelectedActivityIds(checked ? visibleListActivities.map((activity) => activity.id) : [])} onToggleSelect={(id) => setSelectedActivityIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])} onComplete={completeActivity} onDelete={deleteActivity} onEdit={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("edit"); }} onReopen={reopenActivity} onView={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} /> : <ActivityCalendar activities={calendarActivities} date={calendarDate} mode={viewMode} onOpen={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} />}
        <TodoPanel activities={openActivities} onComplete={completeActivity} onOpen={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); }} />
      </div>

      {modalMode ? <ActivityModal activity={modalActivity} contacts={contacts} error={modalError} leads={leads} memberships={memberships} mode={modalMode} organizations={organizations} presetLeadId={presetLeadId} types={typeOptions} workspaceId={props.workspaceId} onClose={() => { setModalActivity(null); setModalError(""); setPresetLeadId(""); setModalMode(null); }} onComplete={completeActivity} onDelete={deleteActivity} onEdit={() => { setModalError(""); setModalMode("edit"); }} onReopen={reopenActivity} onSubmit={submitActivity} /> : null}
      {activeReminder ? <ReminderPopup activity={activeReminder} onClose={() => setActiveReminder(null)} onOpen={(activity) => { setModalActivity(activity); setModalError(""); setModalMode("view"); setActiveReminder(null); }} /> : null}
    </div>
  );
}

function ReminderSettingsPanel(props: { onRequestNotifications: () => void; onSave: (settings: ReminderSettings) => void; settings: ReminderSettings }) {
  const [expanded, setExpanded] = useState(false);
  const [settings, setSettings] = useState(props.settings);
  useEffect(() => setSettings(props.settings), [props.settings]);
  return <section className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold text-text-primary">Activity reminders</h3><p className="text-sm text-text-muted">Browser popup and sound alerts for calls and meetings.</p></div><Button onClick={() => setExpanded((value) => !value)}>{expanded ? "Hide settings" : "Configure"}</Button></div>{expanded ? <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-5"><label className="flex items-center gap-2 rounded-xl bg-surface-canvas px-3 py-2 text-sm"><input checked={settings.enabled} type="checkbox" onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} /> Enabled</label><label className="flex items-center gap-2 rounded-xl bg-surface-canvas px-3 py-2 text-sm"><input checked={settings.popup} type="checkbox" onChange={(event) => setSettings({ ...settings, popup: event.target.checked })} /> Popup</label><label className="flex items-center gap-2 rounded-xl bg-surface-canvas px-3 py-2 text-sm"><input checked={settings.sound} type="checkbox" onChange={(event) => setSettings({ ...settings, sound: event.target.checked })} /> Sound</label><label className="block text-sm"><span className="font-medium text-text-primary">Call minutes before</span><UiInput className="mt-1" value={settings.callMinutes} onChange={(event) => setSettings({ ...settings, callMinutes: event.target.value })} placeholder="30,10" /></label><label className="block text-sm"><span className="font-medium text-text-primary">Meeting minutes before</span><UiInput className="mt-1" value={settings.meetingMinutes} onChange={(event) => setSettings({ ...settings, meetingMinutes: event.target.value })} placeholder="1440,0" /></label><div className="flex flex-wrap gap-2 lg:col-span-5"><Button variant="primary" onClick={() => props.onSave(settings)}>Save reminders</Button><Button onClick={props.onRequestNotifications}>Allow desktop notifications</Button><Button onClick={playReminderSound}>Test sound</Button></div></div> : null}</section>;
}

function ReminderPopup(props: { activity: ActivityRecord; onClose: () => void; onOpen: (activity: ActivityRecord) => void }) {
  return <div className="fixed bottom-5 right-5 z-[80] w-[min(420px,calc(100vw-2.5rem))] rounded-panel border border-amber-200 bg-surface-panel p-4 shadow-2xl"><div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Reminder</div><h3 className="mt-1 text-lg font-semibold text-text-primary">{props.activity.title}</h3><p className="mt-1 text-sm text-text-muted">{t(`activities.type_${props.activity.type}`)} due {formatDate(props.activity.dueAt)}</p><div className="mt-4 flex justify-end gap-2"><Button onClick={props.onClose}>Dismiss</Button><Button variant="primary" onClick={() => props.onOpen(props.activity)}>Open</Button></div></div>;
}

function ActivityList(props: { activities: ActivityRecord[]; listStatusView: ListStatusView; loading: boolean; selectedIds: string[]; onSelectAll: (checked: boolean) => void; onToggleSelect: (id: string) => void; onComplete: (activity: ActivityRecord) => void; onDelete: (activity: ActivityRecord) => void; onEdit: (activity: ActivityRecord) => void; onReopen: (activity: ActivityRecord) => void; onView: (activity: ActivityRecord) => void }) {
  if (props.loading) return <ListState title={t("activities.loading")} description={t("activities.loading_description")} />;
  if (!props.activities.length) return <ListState title={props.listStatusView === "pending" ? t("activities.empty_pending_title") : t("activities.empty_completed_title")} description={props.listStatusView === "pending" ? t("activities.empty_pending_description") : t("activities.empty_completed_description")} />;
  const allSelected = props.activities.length > 0 && props.activities.every((activity) => props.selectedIds.includes(activity.id));
  return <div className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm"><table className="min-w-full divide-y divide-surface-border text-sm"><thead className="bg-surface-canvas text-left text-xs uppercase tracking-wide text-text-muted"><tr><th className="w-10 px-4 py-3"><input aria-label={t("common.selected")} checked={allSelected} type="checkbox" onChange={(event) => props.onSelectAll(event.target.checked)} /></th><th className="px-4 py-3">{t("common.title")}</th><th className="px-4 py-3">{t("common.type")}</th><th className="px-4 py-3">{t("common.owner")}</th><th className="px-4 py-3">{t("activities.due_at")}</th><th className="px-4 py-3">{t("common.status")}</th><th className="px-4 py-3 text-right">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{props.activities.map((activity) => <tr className={props.selectedIds.includes(activity.id) ? "bg-brand-soft/30" : undefined} key={activity.id}><td className="px-4 py-3"><input aria-label={activity.title} checked={props.selectedIds.includes(activity.id)} type="checkbox" onChange={() => props.onToggleSelect(activity.id)} /></td><td className="px-4 py-3"><button className="font-medium text-text-primary hover:underline" type="button" onClick={() => props.onView(activity)}>{activity.title}</button><TagLine tags={activity.tags ?? []} />{activity.isOverdue ? <Badge className="mt-1" tone="danger">{t("activities.overdue")}</Badge> : null}</td><td className="px-4 py-3">{t(`activities.type_${activity.type}`)}</td><td className="px-4 py-3">{activity.owner?.name || activity.owner?.email || "-"}</td><td className="px-4 py-3">{formatDate(activity.dueAt)}</td><td className="px-4 py-3"><StatusBadge status={activity.status} /></td><td className="px-4 py-3"><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => props.onEdit(activity)}>{t("common.edit")}</Button>{activity.status === "completed" ? <Button size="sm" variant="ghost" onClick={() => props.onReopen(activity)}>{t("activities.reopen")}</Button> : <Button size="sm" variant="ghost" onClick={() => props.onComplete(activity)}>{t("activities.complete")}</Button>}<Button size="sm" variant="dangerSecondary" onClick={() => props.onDelete(activity)}>{t("common.delete")}</Button></div></td></tr>)}</tbody></table></div>;
}

function ActivityCalendar(props: { activities: ActivityRecord[]; date: Date; mode: "month" | "week"; onOpen: (activity: ActivityRecord) => void }) {
  const days = props.mode === "month" ? monthDays(props.date) : weekDays(props.date);
  return <div className={`grid gap-3 ${props.mode === "month" ? "lg:grid-cols-7" : "lg:grid-cols-7"}`}>{days.map((day) => { const items = props.activities.filter((activity) => sameDay(activity.dueAt, day)); return <section className="min-h-36 rounded-panel border border-surface-border bg-surface-panel p-3 shadow-sm" key={day.toISOString()}><div className="text-xs font-semibold uppercase text-text-muted">{day.toLocaleDateString(undefined, { day: "2-digit", weekday: "short" })}</div><div className="mt-3 space-y-2">{items.map((activity) => <button className={`block w-full rounded-lg border px-3 py-2 text-left text-xs ${activity.isOverdue ? "border-red-200 bg-red-50" : "border-surface-border bg-surface-canvas"}`} key={activity.id} type="button" onClick={() => props.onOpen(activity)}><span className="block font-medium text-text-primary">{activity.title}</span><span className="text-text-muted">{formatTime(activity.dueAt)} · {t(`activities.type_${activity.type}`)}</span></button>)}</div></section>; })}</div>;
}

function TodoPanel(props: { activities: ActivityRecord[]; onComplete: (activity: ActivityRecord) => void; onOpen: (activity: ActivityRecord) => void }) {
  const sorted = [...props.activities].sort((a, b) => (a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER) - (b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER)).slice(0, 12);
  return <aside className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm"><div className="flex items-center justify-between"><div><h3 className="text-lg font-semibold">{t("activities.todo_title")}</h3><p className="text-sm text-text-muted">{t("activities.todo_description")}</p></div><Badge>{props.activities.length}</Badge></div><div className="mt-4 space-y-2">{sorted.length ? sorted.map((activity) => <div className={`group rounded-lg border p-3 ${activity.isOverdue ? "border-red-200 bg-red-50" : "border-surface-border bg-surface-canvas"}`} key={activity.id}><div className="flex gap-3"><button className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-surface-border-strong bg-surface-panel hover:border-emerald-500" title={t("activities.complete")} type="button" onClick={() => props.onComplete(activity)} /><button className="min-w-0 flex-1 text-left" type="button" onClick={() => props.onOpen(activity)}><span className="block truncate text-sm font-semibold text-text-primary">{activity.title}</span><span className="mt-1 block text-xs text-text-muted">{formatDate(activity.dueAt)} · {t(`activities.priority_${activity.priority}`)}</span></button></div></div>) : <div className="rounded-lg border border-dashed border-surface-border p-5 text-center text-sm text-text-muted">{t("activities.todo_empty")}</div>}</div></aside>;
}

function ActivityModal(props: { activity: ActivityRecord | null; contacts: ContactSummary[]; error: string; leads: LeadSummary[]; memberships: MembershipRow[]; mode: "create" | "edit" | "view"; organizations: OrganizationSummary[]; presetLeadId?: string; types: ActivityType[]; workspaceId: string; onClose: () => void; onComplete: (activity: ActivityRecord) => void; onDelete: (activity: ActivityRecord) => void; onEdit: () => void; onReopen: (activity: ActivityRecord) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const readOnly = props.mode === "view";
  const activity = props.activity;
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[90vh] w-[90vw] overflow-auto rounded-panel bg-surface-panel p-6 shadow-2xl"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">{props.mode === "create" ? t("activities.new") : props.mode === "edit" ? t("activities.edit") : t("activities.detail")}</h2>{activity?.isOverdue ? <Badge className="mt-1" tone="danger">{t("activities.overdue")}</Badge> : null}</div><div className="flex gap-2">{readOnly && activity ? <Button size="sm" onClick={props.onEdit}>{t("common.edit")}</Button> : null}{readOnly && activity && activity.status === "completed" ? <Button size="sm" onClick={() => props.onReopen(activity)}>{t("activities.reopen")}</Button> : null}{readOnly && activity && activity.status !== "completed" ? <Button size="sm" onClick={() => props.onComplete(activity)}>{t("activities.complete")}</Button> : null}{readOnly && activity ? <Button size="sm" variant="dangerSecondary" onClick={() => props.onDelete(activity)}>{t("common.delete")}</Button> : null}<Button size="sm" onClick={props.onClose}>{t("common.close")}</Button></div></div>{props.error ? <Alert className="mb-4" tone="danger">{props.error}</Alert> : null}{readOnly && activity ? <><ActivityDetail activity={activity} onOpenLead={activity.lead ? () => openCrmRecord("lead", activity.lead!.id, props.workspaceId) : undefined} /><div className="mt-5"><AttachmentPanel entityId={activity.id} entityType="activity" workspaceId={props.workspaceId} /></div></> : <ActivityForm activity={activity} contacts={props.contacts} leads={props.leads} memberships={props.memberships} organizations={props.organizations} presetLeadId={props.presetLeadId} types={props.types} onSubmit={props.onSubmit} />}</section></div>;
}

function ActivityForm(props: { activity: ActivityRecord | null; contacts: ContactSummary[]; leads: LeadSummary[]; memberships: MembershipRow[]; organizations: OrganizationSummary[]; presetLeadId?: string; types: ActivityType[]; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const activity = props.activity;
  return <form className="grid gap-4 lg:grid-cols-2" onSubmit={props.onSubmit}><Input defaultValue={activity?.title} label={t("common.title")} name="title" required /><Select defaultValue={activity?.type ?? ""} label={t("common.type")} name="type" options={props.types.map((type) => ({ label: type.label, value: type.key }))} placeholder={t("activities.select_type")} /><Select defaultValue={activity?.priority ?? "medium"} label={t("common.priority")} name="priority" options={priorities.map((priority) => ({ label: t(`activities.priority_${priority}`), value: priority }))} /><Select defaultValue={activity?.status ?? "pending"} label={t("common.status")} name="status" options={statuses.filter((status) => status !== "archived").map((status) => ({ label: t(`activities.status_${status}`), value: status }))} /><Select defaultValue={activity?.ownerMembershipId} label={t("common.owner")} name="ownerMembershipId" options={props.memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} /><Input defaultValue={toInputDateTime(activity?.dueAt)} label={t("activities.due_at")} name="dueAt" type="datetime-local" /><Select defaultValue={activity?.contactId ?? ""} label={t("common.contact")} name="contactId" options={props.contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} optional /><Select defaultValue={activity?.organizationId ?? ""} label={t("common.organization")} name="organizationId" options={props.organizations.map((organization) => ({ label: organization.name ?? organization.id, value: organization.id }))} optional /><Select defaultValue={activity?.leadId ?? props.presetLeadId ?? ""} label={t("common.lead")} name="leadId" options={props.leads.map((lead) => ({ label: lead.title ?? lead.id, value: lead.id }))} optional /><Input defaultValue={toInputDateTime(activity?.startAt)} label={t("activities.start_at")} name="startAt" type="datetime-local" /><Input defaultValue={toInputDateTime(activity?.endAt)} label={t("activities.end_at")} name="endAt" type="datetime-local" /><Input defaultValue={activity?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone} label={t("activities.timezone")} name="timezone" placeholder="America/New_York" /><label className="flex items-center gap-2 text-sm"><input defaultChecked={activity?.calendarSyncEnabled ?? false} name="calendarSyncEnabled" type="checkbox" />{t("activities.sync_google")}</label><Select defaultValue={activity?.reminderChannel ?? "none"} label={t("activities.reminder_channel")} name="reminderChannel" options={[{ label: t("activities.reminder_none"), value: "none" }, { label: t("activities.reminder_google"), value: "google" }, { label: t("activities.reminder_local"), value: "local" }]} /><Input defaultValue={(activity?.reminderMinutes ?? []).join(", ")} label={t("activities.reminder_minutes")} name="reminderMinutes" placeholder="1440, 30" /><Input defaultValue={(activity?.tags ?? []).map((tag) => tag.name).join(", ")} label={t("common.tags")} name="tags" placeholder={t("activities.tags_placeholder")} /><label className="block text-sm lg:col-span-2"><span className="font-medium text-text-primary">{t("common.description")}</span><Textarea className="mt-1 min-h-28" defaultValue={activity?.description ?? ""} name="description" /></label><div className="lg:col-span-2"><Button variant="primary" type="submit">{t("common.save")}</Button></div></form>;
}

function ActivityDetail(props: { activity: ActivityRecord; onOpenLead?: () => void }) { const activity = props.activity; return <div className="grid gap-4 lg:grid-cols-3"><section className="rounded-lg border border-surface-border p-4 lg:col-span-2"><h3 className="text-lg font-semibold">{activity.title}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-text-muted">{activity.description || t("activities.no_description")}</p><TagLine tags={activity.tags ?? []} /></section><section className="space-y-3 rounded-lg border border-surface-border p-4 text-sm"><Info label={t("common.type")} value={t(`activities.type_${activity.type}`)} /><Info label={t("common.priority")} value={t(`activities.priority_${activity.priority}`)} /><Info label={t("common.status")} value={t(`activities.status_${activity.status}`)} /><Info label={t("activities.due_at")} value={formatDate(activity.dueAt)} />{activity.startAt ? <Info label={t("activities.start_at")} value={formatDate(activity.startAt)} /> : null}{activity.calendarSyncEnabled ? <Info label={t("activities.sync_google")} value={t("common.yes")} /> : null}<Info label={t("common.owner")} value={activity.owner?.name || activity.owner?.email || "-"} /></section><section className="rounded-lg border border-surface-border p-4 lg:col-span-3"><h3 className="font-semibold">{t("activities.quick_links")}</h3><div className="mt-3 grid gap-3 md:grid-cols-3"><QuickLink label={t("common.contact")} value={activity.contact ? contactLabel(activity.contact) : "-"} /><QuickLink label={t("common.organization")} value={activity.organization?.name ?? "-"} /><QuickLink label={t("common.lead")} value={activity.lead && props.onOpenLead ? <button className="truncate font-medium text-blue-700 underline" type="button" onClick={props.onOpenLead}>{activity.lead.title ?? activity.lead.id}</button> : activity.lead?.title ?? "-"} /></div></section></div>; }

function FilterSelect(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; value: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={props.value} onChange={(event) => props.onChange(event.target.value)}><option value="">{t("common.all")}</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function DateFilter(props: { label: string; onChange: (value: string) => void; value: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" type="date" value={props.value} onChange={(event) => props.onChange(event.target.value)} /></label>; }
function Input(props: { defaultValue?: string | null; label: string; name: string; placeholder?: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.defaultValue ?? ""} name={props.name} placeholder={props.placeholder} required={props.required} type={props.type ?? "text"} /></label>; }
function Select(props: { defaultValue?: string | null; label: string; name: string; optional?: boolean; options: Array<{ label: string; value: string }>; placeholder?: string }) {
  const initial = props.defaultValue ?? "";
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial);
  const [query, setQuery] = useState(() => props.options.find((option) => option.value === initial)?.label ?? "");
  const filtered = props.options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  return <label className="relative block text-sm" onBlur={() => window.setTimeout(() => setOpen(false), 120)}><span className="font-medium text-text-primary">{props.label}</span><input name={props.name} type="hidden" value={value} /><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder={props.placeholder ?? (props.optional ? t("common.not_linked") : t("common.select"))} value={query} onChange={(event) => { setQuery(event.target.value); setValue(""); setOpen(true); }} onFocus={() => { setOpen(true); if (!query && value) setQuery(props.options.find((option) => option.value === value)?.label ?? ""); }} />{open ? <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-surface-border bg-surface-panel p-1 shadow-xl">{props.optional ? <button className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-canvas" type="button" onMouseDown={() => { setQuery(""); setValue(""); setOpen(false); }}>{t("common.not_linked")}</button> : null}{filtered.length ? filtered.map((option) => <button className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-canvas" key={option.value} type="button" onMouseDown={() => { setQuery(option.label); setValue(option.value); setOpen(false); }}>{option.label}</button>) : <div className="px-3 py-2 text-text-muted">{t("common.no_results")}</div>}</div> : null}</label>;
}
function Banner(props: { children: string; tone?: "danger" }) { return <Alert tone={props.tone === "danger" ? "danger" : "success"}>{props.children}</Alert>; }
function ListState(props: { description: string; title: string }) { return <UiEmptyState description={props.description} title={props.title} />; }
function MetricCard(props: { label: string; tone?: "danger" | "success"; value: number }) { const tone = props.tone === "danger" ? "text-red-700 bg-red-50" : props.tone === "success" ? "text-emerald-700 bg-emerald-50" : "text-text-primary bg-surface-panel"; return <div className={`rounded-panel border border-surface-border p-4 shadow-sm ${tone}`}><div className="text-2xl font-semibold">{props.value}</div><div className="mt-1 text-xs font-semibold uppercase tracking-wide opacity-75">{props.label}</div></div>; }
function TagLine(props: { tags: ActivityTag[] }) { if (!props.tags.length) return null; return <div className="mt-2 flex flex-wrap gap-1">{props.tags.map((tag) => <span className="rounded-full px-2 py-0.5 text-xs text-white" key={`${tag.name}-${tag.color}`} style={{ backgroundColor: tag.color }}>{tag.name}</span>)}</div>; }
function StatusBadge(props: { status: ActivityStatus }) { const tones: Record<ActivityStatus, "info" | "neutral" | "success" | "warning"> = { archived: "neutral", canceled: "warning", completed: "success", pending: "info" }; return <Badge tone={tones[props.status]}>{t(`activities.status_${props.status}`)}</Badge>; }
function Info(props: { label: string; value: string }) { return <div><div className="text-xs font-medium uppercase text-text-muted">{props.label}</div><div className="mt-1 text-text-primary">{props.value}</div></div>; }
function QuickLink(props: { label: string; value: ReactNode }) { return <div className="rounded-lg bg-surface-canvas p-3"><div className="text-xs font-medium uppercase text-text-muted">{props.label}</div><div className="mt-1 truncate text-sm font-medium text-text-primary">{props.value}</div></div>; }
function cleanRecordParams(url: URL, keys: string[]) { for (const key of keys) url.searchParams.delete(key); const next = `${url.pathname}${url.search}`; window.history.replaceState(window.history.state, "", next); }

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

function reminderSettingsKey(workspaceId: string) { return `scalyns.activityReminders.${workspaceId}`; }
function loadReminderSettings(workspaceId: string): ReminderSettings {
  const fallback = { callMinutes: "30,10", enabled: true, meetingMinutes: "1440,0", popup: true, sound: true };
  try {
    const parsed = JSON.parse(window.localStorage.getItem(reminderSettingsKey(workspaceId)) ?? "null") as Partial<ReminderSettings> | null;
    return parsed ? { ...fallback, ...parsed } : fallback;
  } catch { return fallback; }
}
function reminderMinutes(value: string) { return Array.from(new Set(value.split(",").map((item) => Number(item.trim())).filter((item) => Number.isFinite(item) && item >= 0))).sort((a, b) => b - a); }
function playReminderSound() {
  const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return;
  const context = new AudioContextClass();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 880;
  gain.gain.value = 0.08;
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.35);
}
