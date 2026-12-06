import { displayName, fetchJson, t } from "@scalyns/sdk";
import { Alert, Badge, Button, EmptyState as UiEmptyState, Input as UiInput, PageHeader, Pagination, Tabs } from "@scalyns/ui";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AttachmentPanel } from "../components/attachment-panel";
import { CrmBoard } from "../components/crm-board";
import { ContainerAccessInfo, ContainerScopeFields, CrmContainer, CrmContext, CrmMember, CrmScope, ScopeSelector, cachedCrmGet, chipTextColor, crmGet, defaultCreateScope, eligibleAssignees, errorMessage, hasCrmPermission, isAbort, scopePayload, scopeQuery, useCrmContext, useDebouncedValue } from "../components/crm-scope";
import { useCrmBoard } from "../components/use-crm-board";

type WorkRequestStatus = "new" | "todo" | "in_progress" | "waiting" | "done" | "archived" | "canceled";
type WorkRequestPriority = "low" | "normal" | "high" | "urgent";
type QuickView = "my_work" | "today" | "this_week" | "overdue" | "waiting" | "all";
type ViewMode = "kanban" | "list";

interface UserSummary { email?: string | null; id?: string | null; name?: string | null }
interface MembershipRow { membership: { id: string; status?: string }; user: UserSummary }
interface ContactSummary { firstName?: string | null; fullName?: string | null; id: string; lastName?: string | null; primaryEmail?: string | null }
interface OrganizationSummary { id: string; name?: string | null }
interface CategoryRecord { color: string; id: string; name: string }
interface ChecklistItemRecord { id: string; isCompleted: boolean; title: string }
interface CommentRecord { body: string; createdAt?: string; id: string }
interface HistoryRecord { action: string; createdAt?: string; field?: string | null; fromValue?: string | null; id: string; toValue?: string | null }
interface BoardRecord extends CrmContainer { color?: string | null; createdAt?: string; description?: string | null; isDefault?: boolean }
interface WorkRequestSummary { byStatus: Record<string, number>; dueToday: number; overdue: number; total: number }
interface WorkRequestRecord {
  board?: { color?: string | null; id: string; legacyAccess?: boolean; name: string; ownerMembershipId?: string | null; teamId?: string | null; visibility?: string; workspaceId?: string } | null;
  boardId?: string;
  category?: CategoryRecord | null;
  categoryId?: string | null;
  checklist?: ChecklistItemRecord[];
  comments?: CommentRecord[];
  contact?: ContactSummary | null;
  contactId?: string | null;
  createdAt?: string;
  createdByMembershipId?: string | null;
  description?: string | null;
  dueDate?: string | null;
  id: string;
  history?: HistoryRecord[];
  isOverdue?: boolean;
  organization?: OrganizationSummary | null;
  organizationId?: string | null;
  owner?: UserSummary | null;
  ownerMembershipId?: string | null;
  priority: WorkRequestPriority;
  relatedProjectRef?: string | null;
  status: WorkRequestStatus;
  title: string;
  updatedAt?: string;
  waitingReason?: string | null;
}

const statuses: WorkRequestStatus[] = ["new", "todo", "in_progress", "waiting", "done", "archived", "canceled"];
const boardStatuses: WorkRequestStatus[] = ["new", "todo", "in_progress", "waiting", "done"];
const priorities: WorkRequestPriority[] = ["low", "normal", "high", "urgent"];
const quickViews: QuickView[] = ["my_work", "today", "this_week", "overdue", "waiting", "all"];

export function WorkRequestsPage(props: { workspaceId: string }) {
  const { context, directory, error: contextError, retry: retryContext } = useCrmContext(props.workspaceId);
  const [scope, setScope] = useState<CrmScope>({ visibility: "workspace", teamId: "", ownerMembershipId: "" });
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [boardsError, setBoardsError] = useState("");
  const [selectedBoardId, setSelectedBoardId] = useState("");
  const [boardDraft, setBoardDraft] = useState<{ board?: BoardRecord; mode: "create" | "manage" } | null>(null);
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [quickView, setQuickView] = useState<QuickView>("all");
  const [viewMode, setViewMode] = useState<ViewMode>(() => typeof window !== "undefined" && window.innerWidth < 768 ? "list" : "kanban");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [filters, setFilters] = useState({ categoryId: "", contactId: "", dueFrom: "", dueTo: "", organizationId: "", ownerMembershipId: "", priority: "", status: "" });
  const [drawer, setDrawer] = useState<WorkRequestRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [listState, setListState] = useState<{ error: string; items: WorkRequestRecord[]; loading: boolean; total: number }>({ error: "", items: [], loading: true, total: 0 });
  const [listPage, setListPage] = useState(1);
  const listPageSize = 25;
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deletingRequestId, setDeletingRequestId] = useState<string | null>(null);
  const [summary, setSummary] = useState<WorkRequestSummary>({ byStatus: {}, dueToday: 0, overdue: 0, total: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const openedDeepLink = useRef("");

  useEffect(() => {
    if (!context || !boards.length) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("requestId") ?? url.searchParams.get("workRequestId");
    if (!id || openedDeepLink.current === id) return;
    const controller = new AbortController();
    void crmGet<{ workRequest: WorkRequestRecord }>(`/work-requests/${id}`, props.workspaceId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      openedDeepLink.current = id;
      const board = boards.find((entry) => entry.id === result.workRequest.boardId);
      if (board) { setScope({ visibility: board.visibility ?? "workspace", teamId: board.teamId ?? "", ownerMembershipId: board.ownerMembershipId ?? "" }); setSelectedBoardId(board.id); }
      setDrawer(result.workRequest);
    }).catch((failure) => { if (!isAbort(failure)) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [context, boards, props.workspaceId]);

  useEffect(() => {
    if (context && !scope.ownerMembershipId) setScope(defaultCreateScope({ ownerMembershipId: "", teamId: "", visibility: context.isAdmin ? "workspace" : "personal" }, context));
  }, [context, scope.ownerMembershipId]);

  const loadBoards = useCallback(async (signal?: AbortSignal) => {
    setBoardsError("");
    try {
      const payload = await crmGet<{ boards: BoardRecord[] }>("/work-request-boards", props.workspaceId, signal);
      setBoards(payload.boards ?? []);
    } catch (caught) {
      if (!isAbort(caught)) setBoardsError(errorMessage(caught));
    }
  }, [props.workspaceId]);

  useEffect(() => { void loadBoards(); }, [loadBoards]);

  useEffect(() => {
    if (!props.workspaceId) return;
    let active = true;
    void Promise.all([
      fetchJson("/contacts?type=person&limit=100", { workspaceId: props.workspaceId }),
      fetchJson("/organizations?limit=100", { workspaceId: props.workspaceId }),
      cachedCrmGet<{ categories: CategoryRecord[] }>("/work-requests/categories", props.workspaceId),
    ]).then(async ([contactsResponse, organizationsResponse, categoriesPayload]) => {
      if (!active) return;
      if (contactsResponse.ok) setContacts(((await contactsResponse.json()).contacts ?? []).map((item: { contact: ContactSummary }) => item.contact));
      if (organizationsResponse.ok) setOrganizations((await organizationsResponse.json()).organizations ?? []);
      setCategories(categoriesPayload.categories ?? []);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [props.workspaceId]);

  const visibleBoards = useMemo(() => boards.filter((board) => scope.visibility === "workspace" ? board.visibility === "workspace" || !board.visibility : scope.visibility === "team" ? board.visibility === "team" && board.teamId === scope.teamId : board.visibility === "personal" && (context?.isAdmin ? !scope.ownerMembershipId || board.ownerMembershipId === scope.ownerMembershipId : board.ownerMembershipId === context?.membershipId)), [boards, scope, context]);

  useEffect(() => {
    if (!visibleBoards.length) { if (selectedBoardId) setSelectedBoardId(""); return; }
    if (visibleBoards.some((board) => board.id === selectedBoardId)) return;
    const preferred = visibleBoards.find((board) => board.isDefault) ?? visibleBoards[0];
    setSelectedBoardId(preferred?.id ?? "");
  }, [visibleBoards, selectedBoardId]);

  const selectedBoard = boards.find((board) => board.id === selectedBoardId) ?? null;
  const memberships = useMemo<MembershipRow[]>(() => (() => {
    const eligible = context && selectedBoard ? eligibleAssignees(directory, selectedBoard, context) : directory;
    return eligible.map((member) => ({ membership: { id: member.id, status: "active" }, user: { email: member.userEmail, name: member.userName } }));
  })(), [directory, context, selectedBoard]);

  const scopeKey = context ? scopeQuery(scope, context) : "";
  const filtersKey = JSON.stringify(filters);

  useEffect(() => { setSelectedRequestIds([]); }, [scopeKey, selectedBoardId, quickView, debouncedSearch, filtersKey, listPage, viewMode]);

  function boardParams(extra: Record<string, string | number> = {}) {
    const query = new URLSearchParams();
    if (scopeKey) for (const [key, value] of new URLSearchParams(scopeKey)) query.set(key, value);
    if (selectedBoardId) query.set("boardId", selectedBoardId);
    if (quickView !== "all") query.set("quickView", quickView);
    if (debouncedSearch.trim()) query.set("search", debouncedSearch.trim());
    for (const [key, value] of Object.entries(filters)) {
      if (!value || key === "status" && extra.status !== undefined) continue;
      if (key === "dueFrom" || key === "dueTo") query.set(key, new Date(`${value}T00:00:00`).toISOString());
      else query.set(key, value);
    }
    for (const [key, value] of Object.entries(extra)) query.set(key, String(value));
    return query.toString();
  }

  const loadList = useCallback(async (signal?: AbortSignal) => {
    setListState((current) => ({ ...current, loading: true, error: "" }));
    try {
      const payload = await crmGet<{ summary: WorkRequestSummary; total: number; workRequests: WorkRequestRecord[] }>(`/work-requests?${boardParams({ limit: listPageSize, offset: (listPage - 1) * listPageSize })}`, props.workspaceId, signal);
      setListState({ error: "", items: payload.workRequests ?? [], loading: false, total: payload.total ?? 0 });
      if (payload.summary) setSummary(payload.summary);
    } catch (caught) {
      if (!isAbort(caught)) setListState((current) => ({ ...current, error: errorMessage(caught), loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId, scopeKey, selectedBoardId, quickView, debouncedSearch, filtersKey, listPage]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const kanbanLoadPage = useCallback(async (columnId: string, offset: number, signal: AbortSignal) => {
    const payload = await crmGet<{ summary: WorkRequestSummary; total: number; workRequests: WorkRequestRecord[] }>(`/work-requests?${boardParams({ limit: 50, offset, status: columnId })}`, props.workspaceId, signal);
    if (payload.summary) setSummary(payload.summary);
    return { items: payload.workRequests ?? [], total: payload.total ?? 0, nextOffset: offset + (payload.workRequests?.length ?? 0) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId, scopeKey, selectedBoardId, quickView, debouncedSearch, filtersKey]);

  const boardQueryKey = context && visibleBoards.length ? `${props.workspaceId}:${scopeKey}:${selectedBoardId}:${quickView}:${debouncedSearch}:${filtersKey}` : "";
  const board = useCrmBoard<WorkRequestRecord>({ columnIds: boardStatuses, group: (item) => item.status, loadPage: kanbanLoadPage, queryKey: viewMode === "kanban" ? boardQueryKey : "" });

  useEffect(() => { if (viewMode === "list" && boardQueryKey) void loadList(); }, [viewMode, boardQueryKey, loadList]);

  function canMoveRequest(request: WorkRequestRecord) {
    if (!context || !selectedBoard) return false;
    return ["update", "assign", "complete", "archive"].some((action) => hasCrmPermission(context, "work_requests", action, request, selectedBoard));
  }

  function canArchiveRequest(request: WorkRequestRecord) {
    if (!context || !selectedBoard) return false;
    return hasCrmPermission(context, "work_requests", "archive", request, selectedBoard);
  }

  function requestMove(id: string, columnId: string) {
    setError("");
    void board.mutate(id, (before) => ({ ...before, status: columnId as WorkRequestStatus, isOverdue: ["done", "archived", "canceled"].includes(columnId) ? false : before.isOverdue }), async () => {
      const response = await fetchJson(`/work-requests/${id}`, { body: { status: columnId }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(payload));
      setSuccess(t("work_requests.moved"));
      return payload.workRequest as WorkRequestRecord;
    }).catch((caught: unknown) => { if (!isAbort(caught)) setError(errorMessage(caught)); });
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setListPage(1);
    board.refresh();
  }

  async function submitQuickCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const payload = removeEmptyValues({
      boardId: selectedBoardId || undefined,
      categoryId: stringValue(form, "categoryId"),
      description: stringValue(form, "description"),
      dueDate: toIsoDate(stringValue(form, "dueDate")),
      ownerMembershipId: stringValue(form, "ownerMembershipId"),
      priority: stringValue(form, "priority") || "normal",
      status: "new",
      title: stringValue(form, "title"),
    });
    try {
      const response = await fetchJson("/work-requests", { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setCreateOpen(false);
      setSuccess(t("work_requests.created"));
      setDrawer(result.workRequest);
      board.refresh();
      if (viewMode === "list") await loadList();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function openRequest(request: WorkRequestRecord) {
    setDrawer(request);
    setError("");
    try {
      const response = await fetchJson(`/work-requests/${request.id}`, { workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setDrawer(result.workRequest);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    }
  }

  async function saveBoard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context) return;
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const name = stringValue(form, "name");
    if (!name || !boardDraft) { setSaving(false); return; }
    const existing = boardDraft.board;
    const scopeValue = { visibility: (stringValue(form, "boardVisibility") || existing?.visibility || "personal") as CrmScope["visibility"], teamId: stringValue(form, "boardTeamId") || existing?.teamId || "", ownerMembershipId: stringValue(form, "boardOwnerMembershipId") || existing?.ownerMembershipId || context.membershipId };
    const payload = { name, ...scopePayload(scopeValue, context) };
    try {
      if (existing) {
        const response = await fetchJson(`/work-request-boards/${existing.id}`, { body: payload, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
        const result = await response.json();
        if (!response.ok) throw new Error(getApiErrorMessage(result));
        setSuccess(t("work_requests.board_updated"));
        setBoardDraft(null);
        await loadBoards();
      } else {
        const response = await fetchJson("/work-request-boards", { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
        const result = await response.json();
        if (!response.ok) throw new Error(getApiErrorMessage(result));
        setSuccess(t("work_requests.board_created"));
        setBoardDraft(null);
        await loadBoards();
        setSelectedBoardId(result.board.id);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function archiveBoard(boardRecord: BoardRecord) {
    setSaving(true);
    setError("");
    try {
      const response = await fetchJson(`/work-request-boards/${boardRecord.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setSuccess(t("work_requests.board_archived"));
      setBoardDraft(null);
      await loadBoards();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function updateRequest(request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const payload = removeEmptyValues({
      categoryId: stringValue(form, "categoryId"),
      contactId: stringValue(form, "contactId"),
      description: stringValue(form, "description"),
      dueDate: toIsoDate(stringValue(form, "dueDate")),
      organizationId: stringValue(form, "organizationId"),
      ownerMembershipId: stringValue(form, "ownerMembershipId"),
      priority: stringValue(form, "priority"),
      relatedProjectRef: stringValue(form, "relatedProjectRef"),
      status: stringValue(form, "status"),
      title: stringValue(form, "title"),
      waitingReason: stringValue(form, "waitingReason"),
    });
    try {
      const response = await fetchJson(`/work-requests/${request.id}`, { body: payload, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setSuccess(t("work_requests.updated"));
      setDrawer(result.workRequest);
      board.replace(request, result.workRequest);
      if (viewMode === "list") await loadList();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function reloadCategories() {
    const payload = await crmGet<{ categories: CategoryRecord[] }>("/work-requests/categories", props.workspaceId).catch(() => null);
    if (payload) setCategories(payload.categories ?? []);
  }

  async function addChecklistItem(request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = stringValue(form, "title");
    if (!title) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetchJson(`/work-requests/${request.id}/checklist`, { body: { title }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      event.currentTarget.reset();
      setDrawer({ ...request, checklist: [...(request.checklist ?? []), result.item] });
      setSuccess(t("work_requests.checklist_added"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleChecklistItem(request: WorkRequestRecord, item: ChecklistItemRecord) {
    const checklist = (request.checklist ?? []).map((current) => current.id === item.id ? { ...current, isCompleted: !current.isCompleted } : current);
    setDrawer({ ...request, checklist });
    try {
      const response = await fetchJson(`/work-request-checklist/${item.id}`, { body: { isCompleted: !item.isCompleted }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setDrawer({ ...request, checklist: checklist.map((current) => current.id === item.id ? result.item : current) });
    } catch (caught) {
      setDrawer(request);
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    }
  }

  async function deleteChecklistItem(request: WorkRequestRecord, item: ChecklistItemRecord) {
    const checklist = (request.checklist ?? []).filter((current) => current.id !== item.id);
    setDrawer({ ...request, checklist });
    try {
      const response = await fetchJson(`/work-request-checklist/${item.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
    } catch (caught) {
      setDrawer(request);
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    }
  }

  async function addComment(request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = stringValue(form, "body");
    if (!body) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetchJson(`/work-requests/${request.id}/comments`, { body: { body }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      event.currentTarget.reset();
      setDrawer({ ...request, comments: [result.comment, ...(request.comments ?? [])] });
      setSuccess(t("work_requests.comment_added"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = stringValue(form, "name");
    if (!name) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetchJson("/work-requests/categories", { body: { color: stringValue(form, "color") || "#64748b", name }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      event.currentTarget.reset();
      await reloadCategories();
      setSuccess(t("work_requests.category_created"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function archiveCategory(category: CategoryRecord) {
    setSaving(true);
    setError("");
    try {
      const response = await fetchJson(`/work-requests/categories/${category.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      const result = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      await reloadCategories();
      setFilters((current) => current.categoryId === category.id ? { ...current, categoryId: "" } : current);
      setSuccess(t("work_requests.category_archived"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(request: WorkRequestRecord, status: WorkRequestStatus) {
    if (request.status === status) return;
    setError("");
    const optimistic = { ...request, isOverdue: ["done", "archived", "canceled"].includes(status) ? false : request.isOverdue, status };
    setDrawer(optimistic);
    board.replace(request, optimistic);
    try {
      const response = await fetchJson(`/work-requests/${request.id}`, { body: { status }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(getApiErrorMessage(result));
      setDrawer(result.workRequest);
      board.replace(optimistic, result.workRequest as WorkRequestRecord);
      setSuccess(t("work_requests.moved"));
      if (viewMode === "list") await loadList();
    } catch (caught) {
      setDrawer(request);
      board.replace(optimistic, request);
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    }
  }

  async function bulkMoveRequests(status: WorkRequestStatus) {
    if (!selectedRequestIds.length || bulkBusy) return;
    setBulkBusy(true);
    setError("");
    setSuccess("");
    const results = await Promise.all(selectedRequestIds.map(async (id) => {
      try {
        const response = await fetchJson(`/work-requests/${id}`, { body: { status }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
        return response.ok ? { id, ok: true } : { id, ok: false, message: getApiErrorMessage(await response.json()) };
      } catch {
        return { id, ok: false, message: t("error.request_failed") };
      }
    }));
    const failed = results.filter((result) => !result.ok);
    setSelectedRequestIds(failed.map((result) => result.id));
    const firstFailure = failed[0];
    if (firstFailure && "message" in firstFailure && firstFailure.message) setError(firstFailure.message);
    else setSuccess(t("common.bulk_updated"));
    await loadList();
    setBulkBusy(false);
  }

  async function bulkDeleteRequests() {
    if (!selectedRequestIds.length || bulkBusy) return;
    if (!confirm(`${t("common.delete_selected")} (${selectedRequestIds.length})?`)) return;
    setBulkBusy(true);
    setError("");
    setSuccess("");
    const results = await Promise.all(selectedRequestIds.map(async (id) => {
      try {
        const response = await fetchJson(`/work-requests/${id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
        return response.ok ? { id, ok: true } : { id, ok: false, message: getApiErrorMessage(await response.json()) };
      } catch {
        return { id, ok: false, message: t("error.request_failed") };
      }
    }));
    const failed = results.filter((result) => !result.ok);
    setSelectedRequestIds(failed.map((result) => result.id));
    const firstFailure = failed[0];
    if (firstFailure && "message" in firstFailure && firstFailure.message) setError(firstFailure.message);
    else setSuccess(t("common.bulk_deleted"));
    await loadList();
    setBulkBusy(false);
  }

  async function deleteRequest(request: WorkRequestRecord) {
    if (deletingRequestId || !confirm(t("work_requests.confirm_delete"))) return;
    setDeletingRequestId(request.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetchJson(`/work-requests/${request.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      if (!response.ok) throw new Error(getApiErrorMessage(await response.json()));
      if (drawer?.id === request.id) {
        setDrawer(null);
        const url = new URL(window.location.href);
        url.searchParams.delete("requestId");
        url.searchParams.delete("workRequestId");
        window.history.replaceState(null, "", url);
      }
      setSelectedRequestIds((current) => current.filter((id) => id !== request.id));
      setSuccess(t("work_requests.deleted"));
      await loadList();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setDeletingRequestId(null);
    }
  }

  const metrics = {
    dueToday: summary.dueToday,
    open: Object.entries(summary.byStatus).reduce((total, [entryStatus, count]) => total + (["done", "archived", "canceled"].includes(entryStatus) ? 0 : count), 0),
    overdue: summary.overdue,
    waiting: summary.byStatus.waiting ?? 0,
  };

  const selectedRequests = listState.items.filter((request) => selectedRequestIds.includes(request.id));
  const canMoveSelected = selectedRequests.some((request) => canMoveRequest(request));
  const canDeleteSelected = selectedRequests.some((request) => canArchiveRequest(request));

  return (
    <div className="space-y-5">
      <PageHeader description={t("work_requests.description")} eyebrow="Operations" title={t("work_requests.title")} actions={<div className="flex gap-2"><Button onClick={() => setBoardDraft({ mode: "create" })}>{t("work_requests.new_board")}</Button><Button variant="primary" onClick={() => setCreateOpen(true)}>+ {t("work_requests.new")}</Button></div>} />

      {contextError ? <Alert tone="danger">{contextError}<Button className="ml-3" onClick={retryContext}>{t("common.retry")}</Button></Alert> : null}
      {context ? <ScopeSelector assignedToMe={quickView === "my_work"} context={context} directory={directory} value={scope} onChange={(next) => { setScope(next); setListPage(1); }} onAssignedToMeChange={(value) => setQuickView(value ? "my_work" : "all")} /> : null}

      <section className="rounded-panel border border-surface-border bg-surface-panel p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("work_requests.boards")}>
          {visibleBoards.map((boardItem) => <button aria-pressed={boardItem.id === selectedBoardId} className={`rounded-full border px-3 py-1.5 text-sm ${boardItem.id === selectedBoardId ? "border-slate-900 bg-action font-semibold text-white" : "border-surface-border bg-surface-panel text-text-muted hover:bg-surface-canvas"}`} key={boardItem.id} role="tab" type="button" onClick={() => { setSelectedBoardId(boardItem.id); setListPage(1); }}>{boardItem.name}{boardItem.legacyAccess ? " ·" : ""}</button>)}
          {!visibleBoards.length ? <p className="text-sm text-text-muted">{t("work_requests.no_boards")}</p> : null}
          {selectedBoard?.canManage ? <button className="text-xs font-semibold text-blue-700 underline" type="button" onClick={() => setBoardDraft({ mode: "manage", board: selectedBoard })}>{t("work_requests.manage_board")}</button> : null}
        </div>
        {boardsError ? <p className="mt-2 text-sm text-red-700" role="alert">{boardsError}<button className="ml-2 underline" type="button" onClick={() => void loadBoards()}>{t("common.retry")}</button></p> : null}
      </section>

      {selectedBoard ? <ContainerAccessInfo container={selectedBoard} isAdmin={context?.isAdmin ?? false} onClassify={selectedBoard.canManage ? () => setBoardDraft({ mode: "manage", board: selectedBoard }) : undefined} /> : null}

      <div className="grid gap-3 md:grid-cols-4">
        <MetricCard label={t("work_requests.metric_open")} value={metrics.open} />
        <MetricCard label={t("work_requests.metric_due_today")} value={metrics.dueToday} />
        <MetricCard label={t("work_requests.metric_overdue")} value={metrics.overdue} tone="danger" />
        <MetricCard label={t("work_requests.metric_waiting")} value={metrics.waiting} tone="warning" />
      </div>

      <section className="rounded-panel border border-surface-border bg-surface-panel p-4 shadow-sm">
        <div className="flex gap-2 overflow-x-auto pb-2">
          <Tabs<QuickView> value={quickView} items={quickViews.map((view) => ({ label: t(`work_requests.view_${view}`), value: view }))} onChange={(value) => { setQuickView(value); setListPage(1); }} />
        </div>
        <form className="mt-3 grid gap-3 lg:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(130px,1fr))_auto]" onSubmit={handleSearch}>
          <UiInput placeholder={t("work_requests.search_placeholder")} value={search} onChange={(event) => { setSearch(event.target.value); setListPage(1); }} />
          <FilterSelect label={t("common.status")} value={filters.status} onChange={(value) => setFilters((current) => ({ ...current, status: value }))} options={statuses.map((status) => ({ label: t(`work_requests.status_${status}`), value: status }))} />
          <FilterSelect label={t("common.owner")} value={filters.ownerMembershipId} onChange={(value) => setFilters((current) => ({ ...current, ownerMembershipId: value }))} options={memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} />
          <FilterSelect label={t("common.priority")} value={filters.priority} onChange={(value) => setFilters((current) => ({ ...current, priority: value }))} options={priorities.map((priority) => ({ label: t(`work_requests.priority_${priority}`), value: priority }))} />
          <FilterSelect label={t("work_requests.category")} value={filters.categoryId} onChange={(value) => setFilters((current) => ({ ...current, categoryId: value }))} options={categories.map((category) => ({ label: category.name, value: category.id }))} />
          <div className="flex items-end gap-2"><Button variant="primary" type="submit">{t("common.search")}</Button><Button onClick={() => { setSearch(""); setFilters({ categoryId: "", contactId: "", dueFrom: "", dueTo: "", organizationId: "", ownerMembershipId: "", priority: "", status: "" }); setListPage(1); }}>{t("common.clear")}</Button><Button onClick={() => setCategoriesOpen(true)}>{t("work_requests.manage_categories")}</Button></div>
          <details className="lg:col-span-full"><summary className="cursor-pointer text-sm font-medium text-text-muted">{t("work_requests.more_filters")}</summary><div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4"><FilterSelect label={t("common.contact")} value={filters.contactId} onChange={(value) => setFilters((current) => ({ ...current, contactId: value }))} options={contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} /><FilterSelect label={t("common.organization")} value={filters.organizationId} onChange={(value) => setFilters((current) => ({ ...current, organizationId: value }))} options={organizations.map((organization) => ({ label: organization.name ?? organization.id, value: organization.id }))} /><DateFilter label={t("work_requests.due_from")} value={filters.dueFrom} onChange={(value) => setFilters((current) => ({ ...current, dueFrom: value }))} /><DateFilter label={t("work_requests.due_to")} value={filters.dueTo} onChange={(value) => setFilters((current) => ({ ...current, dueTo: value }))} /></div></details>
        </form>
      </section>

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {success ? <Banner>{success}</Banner> : null}

      <div className="flex justify-end">
        <Tabs<ViewMode> value={viewMode} items={[{ label: t("work_requests.view_kanban"), value: "kanban" }, { label: t("work_requests.view_list"), value: "list" }]} onChange={setViewMode} />
      </div>

      {viewMode === "kanban" ? (board.initialLoading && !Object.keys(board.buckets).length ? <EmptyState title={t("work_requests.loading")} description={t("work_requests.loading_description")} /> : !board.items.length && !board.initialLoading ? <EmptyState title={t("work_requests.empty_title")} description={t("work_requests.empty_description")} /> : (
        <CrmBoard
          buckets={board.buckets}
          busy={board.busy}
          canMove={canMoveRequest}
          columns={boardStatuses.map((status) => ({ id: status, name: t(`work_requests.status_${status}`) }))}
          errors={board.entityErrors}
          getColumn={(item) => item.status}
          getTitle={(item) => item.title}
          onLoadMore={(columnId) => void board.loadMore(columnId)}
          onMove={requestMove}
          onOpen={(id) => { const item = board.find(id); if (item) void openRequest(item); }}
          showMoveSelect={false}
          renderCard={(request) => <WorkRequestCardContent request={request} />}
        />
      )) : (
        <div className="space-y-3">
          {listState.error ? <Alert tone="danger">{listState.error}<Button className="ml-3" onClick={() => void loadList()}>{t("common.retry")}</Button></Alert> : null}
          {listState.loading && !listState.items.length ? <EmptyState title={t("work_requests.loading")} description={t("work_requests.loading_description")} /> : null}
          {!listState.loading && !listState.items.length && !listState.error ? <EmptyState title={t("work_requests.empty_title")} description={t("work_requests.empty_description")} /> : null}
          {selectedRequestIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-panel border border-surface-border bg-surface-panel px-3 py-2 shadow-sm">
              <span className="text-sm font-medium text-text-primary">{t("common.selected")}: {selectedRequestIds.length}</span>
              {canMoveSelected ? <select aria-label={t("common.move_selected")} className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue="" disabled={bulkBusy} onChange={(event) => { const status = event.target.value as WorkRequestStatus; event.target.value = ""; if (status) void bulkMoveRequests(status); }}>
                <option value="" disabled>{t("common.move_selected")}...</option>
                {boardStatuses.map((status) => <option key={status} value={status}>{t(`work_requests.status_${status}`)}</option>)}
              </select> : null}
              {canDeleteSelected ? <Button variant="danger" disabled={bulkBusy} onClick={() => void bulkDeleteRequests()}>{t("common.delete_selected")} ({selectedRequestIds.length})</Button> : null}
              <Button disabled={bulkBusy} onClick={() => setSelectedRequestIds([])}>{t("common.clear_selection")}</Button>
            </div>
          ) : null}
          {listState.items.length ? <div className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm"><div className="divide-y divide-surface-border md:hidden">{listState.items.map((request) => <WorkRequestMobileCard key={request.id} request={request} selected={selectedRequestIds.includes(request.id)} onToggleSelect={() => setSelectedRequestIds((current) => current.includes(request.id) ? current.filter((id) => id !== request.id) : [...current, request.id])} onOpen={openRequest} canDelete={canArchiveRequest(request)} deleting={deletingRequestId === request.id} onDelete={() => void deleteRequest(request)} />)}</div><table className="hidden min-w-full text-left text-sm md:table"><thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr><th className="w-10 px-4 py-3"><input aria-label={t("common.selected")} checked={listState.items.length > 0 && listState.items.every((request) => selectedRequestIds.includes(request.id))} type="checkbox" onChange={(event) => setSelectedRequestIds(event.target.checked ? listState.items.map((request) => request.id) : [])} /></th><th className="px-4 py-3">{t("work_requests.request")}</th><th className="px-4 py-3">{t("common.status")}</th><th className="px-4 py-3">{t("common.priority")}</th><th className="px-4 py-3">{t("common.owner")}</th><th className="px-4 py-3">{t("work_requests.due_date")}</th><th className="px-4 py-3">{t("work_requests.category")}</th><th className="px-4 py-3">{t("work_requests.related_to")}</th><th className="px-4 py-3">{t("common.updated_at")}</th><th className="px-4 py-3 text-right">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{listState.items.map((request) => <tr className={selectedRequestIds.includes(request.id) ? "bg-brand-soft/30" : "hover:bg-surface-canvas"} key={request.id}><td className="w-10 px-4 py-3"><input aria-label={request.title} checked={selectedRequestIds.includes(request.id)} type="checkbox" onChange={() => setSelectedRequestIds((current) => current.includes(request.id) ? current.filter((id) => id !== request.id) : [...current, request.id])} /></td><td className="max-w-xs px-4 py-3"><button className="block truncate font-semibold text-text-primary hover:underline" type="button" onClick={() => void openRequest(request)}>{request.title}</button>{request.isOverdue ? <span className="mt-1 inline-block rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{t("work_requests.overdue")}</span> : null}</td><td className="px-4 py-3"><StatusBadge status={request.status} /></td><td className="px-4 py-3"><PriorityBadge priority={request.priority} /></td><td className="px-4 py-3 text-text-muted">{request.owner?.name || request.owner?.email || "-"}</td><td className="px-4 py-3 text-text-muted">{formatDate(request.dueDate)}</td><td className="px-4 py-3 text-text-muted">{request.category?.name ?? "-"}</td><td className="px-4 py-3 text-text-muted">{relatedTo(request)}</td><td className="px-4 py-3 text-text-muted">{formatDate(request.updatedAt)}</td><td className="px-4 py-3"><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => void openRequest(request)}>{t("common.view")}</Button>{canArchiveRequest(request) ? <Button size="sm" variant="dangerSecondary" disabled={deletingRequestId === request.id} onClick={() => void deleteRequest(request)}>{t("common.delete")}</Button> : null}</div></td></tr>)}</tbody></table></div> : null}
          {listState.total > listPageSize ? <Pagination firstItem={(listPage - 1) * listPageSize + 1} lastItem={Math.min(listPage * listPageSize, listState.total)} page={listPage} pageSize={listPageSize} pageSizeOptions={[listPageSize]} totalItems={listState.total} totalPages={Math.max(1, Math.ceil(listState.total / listPageSize))} onPageChange={(page) => { setSelectedRequestIds([]); setListPage(page); }} onPageSizeChange={() => undefined} /> : null}
        </div>
      )}

      {createOpen ? <QuickCreateModal boardName={selectedBoard?.name} categories={categories} memberships={memberships} onClose={() => setCreateOpen(false)} onSubmit={submitQuickCreate} saving={saving} /> : null}
      {boardDraft ? <BoardDialog board={boardDraft.board} context={context} directory={directory} saving={saving} onArchive={archiveBoard} onClose={() => setBoardDraft(null)} onSubmit={saveBoard} /> : null}
      {categoriesOpen ? <CategoryManager categories={categories} saving={saving} onArchive={archiveCategory} onClose={() => setCategoriesOpen(false)} onCreate={createCategory} /> : null}
      {drawer ? <WorkRequestDrawer board={selectedBoard} canDelete={canArchiveRequest(drawer)} categories={categories} contacts={contacts} deleting={deletingRequestId === drawer.id} isAdmin={context?.isAdmin ?? false} memberships={memberships} onDelete={() => void deleteRequest(drawer)} organizations={organizations} request={drawer} saving={saving} workspaceId={props.workspaceId} onAddChecklistItem={addChecklistItem} onAddComment={addComment} onClose={() => {
        setDrawer(null);
        const url = new URL(window.location.href); url.searchParams.delete("requestId"); url.searchParams.delete("workRequestId"); window.history.replaceState(null, "", url);
      }} onDeleteChecklistItem={deleteChecklistItem} onSave={updateRequest} onStatusChange={changeStatus} onToggleChecklistItem={toggleChecklistItem} /> : null}
    </div>
  );
}

function BoardDialog(props: { board?: BoardRecord; context: CrmContext | null; directory: CrmMember[]; onArchive: (board: BoardRecord) => void; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  const context = props.context;
  const [scope, setScope] = useState<CrmScope>(() => props.board ? { ownerMembershipId: props.board.ownerMembershipId ?? "", teamId: props.board.teamId ?? "", visibility: (props.board.visibility ?? "personal") as CrmScope["visibility"] } : { ownerMembershipId: "", teamId: "", visibility: "personal" });
  if (!context) return null;
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[90dvh] w-full max-w-xl overflow-auto rounded-panel bg-surface-panel p-6 shadow-2xl"><div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">{props.board ? t("work_requests.manage_board") : t("work_requests.new_board")}</h2><p className="mt-1 text-sm text-text-muted">{t("work_requests.board_dialog_description")}</p></div><button className="rounded-lg border border-surface-border px-3 py-1.5 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div>
    <form className="space-y-4" onSubmit={props.onSubmit}>
      <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.name")}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.board?.name ?? ""} name="name" required /></label>
      <ContainerScopeFields context={context} directory={props.directory} value={scope} onChange={setScope} />
      <input name="boardVisibility" type="hidden" value={scope.visibility} />
      <input name="boardTeamId" type="hidden" value={scope.visibility === "team" ? scope.teamId : ""} />
      <input name="boardOwnerMembershipId" type="hidden" value={scope.visibility === "personal" ? scope.ownerMembershipId || context.membershipId : ""} />
      <div className="flex flex-wrap justify-end gap-2">
        {props.board && props.board.canManage ? <button className="mr-auto rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50" disabled={props.saving} type="button" onClick={() => props.board && props.onArchive(props.board)}>{t("common.archive")}</button> : null}
        <button className="rounded-xl border border-surface-border px-4 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.cancel")}</button>
        <button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{props.saving ? t("common.saving") : t("common.save")}</button>
      </div>
    </form>
  </section></div>;
}

function WorkRequestCardContent(props: { request: WorkRequestRecord }) {
  const request = props.request;
  const ownerName = request.owner?.name || request.owner?.email || "";
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <PriorityBadge priority={request.priority} />
        {request.isOverdue ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700"><span className="size-1.5 rounded-full bg-red-600" />{t("work_requests.overdue")}</span> : null}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {request.category ? <CategoryChip category={request.category} /> : null}
        {ownerName ? <span className="ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-panel-muted text-[9px] font-semibold text-text-muted" title={ownerName}>{initials(ownerName)}</span> : null}
      </div>
      {request.dueDate ? <span className={`mt-2 block text-xs ${request.isOverdue ? "font-semibold text-red-600" : "text-text-muted"}`}>{formatDate(request.dueDate)}</span> : null}
      <span className="mt-1 block truncate text-xs text-text-muted">{relatedTo(request)}</span>
    </>
  );
}

function CategoryChip(props: { category: CategoryRecord }) {
  const color = props.category.color || "#64748b";
  return <span className="inline-flex max-w-[9rem] items-center truncate rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ backgroundColor: color, color: chipTextColor(color) }}>{props.category.name}</span>;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

function WorkRequestMobileCard(props: { canDelete: boolean; deleting: boolean; onDelete: () => void; onOpen: (request: WorkRequestRecord) => void; onToggleSelect: () => void; request: WorkRequestRecord; selected: boolean }) {
  const request = props.request;
  return <article className={`p-4 ${props.selected ? "bg-brand-soft/30" : ""}`}><div className="mb-2 flex items-center gap-2"><input aria-label={request.title} checked={props.selected} type="checkbox" onChange={props.onToggleSelect} /><span className="text-xs text-text-muted">{t("common.selected")}</span></div><button className="block w-full text-left" type="button" onClick={() => props.onOpen(request)}><span className="block font-semibold text-text-primary">{request.title}</span><span className="mt-2 flex flex-wrap gap-2"><StatusBadge status={request.status} /><PriorityBadge priority={request.priority} />{request.isOverdue ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{t("work_requests.overdue")}</span> : null}</span><span className="mt-2 block text-sm text-text-muted">{formatDate(request.dueDate)} · {request.owner?.name || request.owner?.email || t("common.not_assigned")}</span><span className="mt-1 block text-sm text-text-muted">{relatedTo(request)}</span></button><div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => props.onOpen(request)}>{t("common.view")}</Button>{props.canDelete ? <Button size="sm" variant="dangerSecondary" disabled={props.deleting} onClick={props.onDelete}>{t("common.delete")}</Button> : null}</div></article>;
}

function QuickCreateModal(props: { boardName?: string; categories: CategoryRecord[]; memberships: MembershipRow[]; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="w-full max-w-2xl rounded-panel bg-surface-panel p-6 shadow-2xl"><div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">{t("work_requests.new")}</h2><p className="mt-1 text-sm text-text-muted">{t("work_requests.quick_create_description")}{props.boardName ? ` — ${props.boardName}` : ""}</p></div><button className="rounded-lg border border-surface-border px-3 py-1.5 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div><form className="grid gap-4 md:grid-cols-2" onSubmit={props.onSubmit}><Input label={t("common.title")} name="title" placeholder={t("work_requests.title_placeholder")} required /><Select label={t("common.owner")} name="ownerMembershipId" options={props.memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} optional /><Input label={t("work_requests.due_date")} name="dueDate" type="date" /><Select defaultValue="normal" label={t("common.priority")} name="priority" options={priorities.map((priority) => ({ label: t(`work_requests.priority_${priority}`), value: priority }))} /><Select label={t("work_requests.category")} name="categoryId" options={props.categories.map((category) => ({ label: category.name, value: category.id }))} optional /><label className="block text-sm md:col-span-2"><span className="font-medium text-text-primary">{t("common.description")}</span><textarea className="mt-1 min-h-24 w-full rounded-lg border border-surface-border px-3 py-2" name="description" /></label><div className="flex justify-end gap-2 md:col-span-2"><button className="rounded-xl border border-surface-border px-4 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.cancel")}</button><button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{props.saving ? t("common.saving") : t("work_requests.create")}</button></div></form></section></div>;
}

function CategoryManager(props: { categories: CategoryRecord[]; onArchive: (category: CategoryRecord) => void; onClose: () => void; onCreate: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="w-full max-w-xl rounded-panel bg-surface-panel p-6 shadow-2xl"><div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold">{t("work_requests.manage_categories")}</h2><p className="mt-1 text-sm text-text-muted">{t("work_requests.manage_categories_description")}</p></div><button className="rounded-lg border border-surface-border px-3 py-1.5 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div><form className="grid gap-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={props.onCreate}><Input label={t("work_requests.category_name")} name="name" required /><Input defaultValue="#64748b" label={t("work_requests.category_color")} name="color" type="color" /><div className="flex items-end"><button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{t("work_requests.create_category")}</button></div></form><div className="mt-5 space-y-2">{props.categories.map((category) => <div className="flex items-center gap-3 rounded-xl border border-surface-border px-3 py-2" key={category.id}><span className="size-3 rounded-full" style={{ backgroundColor: category.color }} /><span className="flex-1 text-sm font-medium text-text-primary">{category.name}</span><button className="text-xs font-semibold text-red-600 disabled:opacity-50" disabled={props.saving} type="button" onClick={() => void props.onArchive(category)}>{t("common.delete")}</button></div>)}</div></section></div>;
}

function WorkRequestDrawer(props: { board?: BoardRecord | null; canDelete: boolean; categories: CategoryRecord[]; contacts: ContactSummary[]; deleting: boolean; isAdmin?: boolean; memberships: MembershipRow[]; onAddChecklistItem: (request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) => void; onAddComment: (request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) => void; onClose: () => void; onDelete: () => void; onDeleteChecklistItem: (request: WorkRequestRecord, item: ChecklistItemRecord) => void; onSave: (request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) => void; onStatusChange: (request: WorkRequestRecord, status: WorkRequestStatus) => void; onToggleChecklistItem: (request: WorkRequestRecord, item: ChecklistItemRecord) => void; organizations: OrganizationSummary[]; request: WorkRequestRecord; saving: boolean; workspaceId: string }) {
  const request = props.request;
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"><section className="max-h-[90dvh] w-full max-w-3xl overflow-auto rounded-panel bg-surface-panel p-6 shadow-2xl"><div className="mb-6 flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-subtle">{t("work_requests.title")}</p><h2 className="mt-2 text-2xl font-semibold text-text-primary">{request.title}</h2></div><div className="flex items-center gap-2">{props.canDelete ? <button className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-semibold text-red-700 disabled:opacity-50" disabled={props.deleting} type="button" onClick={props.onDelete}>{props.deleting ? t("common.saving") : t("common.delete")}</button> : null}<button className="rounded-lg border border-surface-border px-3 py-1.5 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div></div><form className="space-y-5" onSubmit={(event) => props.onSave(request, event)}><section className="rounded-panel border border-surface-border p-4"><div className="grid gap-4 md:grid-cols-2"><Input defaultValue={request.title} label={t("common.title")} name="title" required /><Select defaultValue={request.status} label={t("common.status")} name="status" options={statuses.map((status) => ({ label: t(`work_requests.status_${status}`), value: status }))} /><Select defaultValue={request.priority} label={t("common.priority")} name="priority" options={priorities.map((priority) => ({ label: t(`work_requests.priority_${priority}`), value: priority }))} /><Select defaultValue={request.ownerMembershipId ?? ""} label={t("common.owner")} name="ownerMembershipId" options={props.memberships.map((row) => ({ label: memberName(row), value: row.membership.id }))} optional /><Input defaultValue={dateInputValue(request.dueDate)} label={t("work_requests.due_date")} name="dueDate" type="date" /><Select defaultValue={request.categoryId ?? ""} label={t("work_requests.category")} name="categoryId" options={props.categories.map((category) => ({ label: category.name, value: category.id }))} optional /><Select defaultValue={request.contactId ?? ""} label={t("common.contact")} name="contactId" options={props.contacts.map((contact) => ({ label: contactLabel(contact), value: contact.id }))} optional /><Select defaultValue={request.organizationId ?? ""} label={t("common.organization")} name="organizationId" options={props.organizations.map((organization) => ({ label: organization.name ?? organization.id, value: organization.id }))} optional /><Input defaultValue={request.relatedProjectRef ?? ""} label={t("work_requests.related_project_ref")} name="relatedProjectRef" /><label className="block text-sm md:col-span-2"><span className="font-medium text-text-primary">{t("common.description")}</span><textarea className="mt-1 min-h-28 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={request.description ?? ""} name="description" /></label><label className="block text-sm md:col-span-2"><span className="font-medium text-text-primary">{t("work_requests.waiting_reason")}</span><textarea className="mt-1 min-h-20 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={request.waitingReason ?? ""} name="waitingReason" /></label></div><div className="mt-4 flex flex-wrap justify-between gap-2"><button className="rounded-xl border border-surface-border px-4 py-2 text-sm" type="button" onClick={() => void props.onStatusChange(request, request.status === "done" ? "todo" : "done")}>{request.status === "done" ? t("work_requests.reopen") : t("work_requests.mark_done")}</button><button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{props.saving ? t("common.saving") : t("work_requests.save_changes")}</button></div></section></form><div className="mt-5 space-y-3">{props.board ? <ContainerAccessInfo container={props.board} isAdmin={props.isAdmin ?? false} /> : null}<AttachmentPanel entityId={request.id} entityType="work_request" workspaceId={props.workspaceId} /></div><ChecklistPanel request={request} saving={props.saving} onAdd={props.onAddChecklistItem} onDelete={props.onDeleteChecklistItem} onToggle={props.onToggleChecklistItem} /><ActivityPanel request={request} saving={props.saving} onAddComment={props.onAddComment} /><section className="mt-5 grid gap-3 sm:grid-cols-2"><Info label={t("common.status")} value={<StatusBadge status={request.status} />} /><Info label={t("common.priority")} value={<PriorityBadge priority={request.priority} />} /><Info label={t("common.owner")} value={request.owner?.name || request.owner?.email || "-"} /><Info label={t("common.updated_at")} value={formatDate(request.updatedAt)} /></section></section></div>;
}

function ChecklistPanel(props: { onAdd: (request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) => void; onDelete: (request: WorkRequestRecord, item: ChecklistItemRecord) => void; onToggle: (request: WorkRequestRecord, item: ChecklistItemRecord) => void; request: WorkRequestRecord; saving: boolean }) {
  const checklist = props.request.checklist ?? [];
  const done = checklist.filter((item) => item.isCompleted).length;
  return <section className="mt-5 rounded-panel border border-surface-border p-4"><div className="flex items-center justify-between gap-3"><div><h3 className="font-semibold text-text-primary">{t("work_requests.checklist")}</h3><p className="text-sm text-text-muted">{done}/{checklist.length} {t("work_requests.checklist_done")}</p></div></div><div className="mt-4 space-y-2">{checklist.length ? checklist.map((item) => <div className="flex items-center gap-3 rounded-xl border border-surface-border px-3 py-2" key={item.id}><input checked={item.isCompleted} className="size-4" type="checkbox" onChange={() => void props.onToggle(props.request, item)} /><span className={`flex-1 text-sm ${item.isCompleted ? "text-text-subtle line-through" : "text-text-primary"}`}>{item.title}</span><button className="text-xs font-semibold text-red-600" type="button" onClick={() => void props.onDelete(props.request, item)}>{t("common.delete")}</button></div>) : <p className="rounded-xl bg-surface-canvas p-3 text-sm text-text-muted">{t("work_requests.checklist_empty")}</p>}</div><form className="mt-4 flex gap-2" onSubmit={(event) => props.onAdd(props.request, event)}><input className="min-w-0 flex-1 rounded-xl border border-surface-border px-3 py-2 text-sm" name="title" placeholder={t("work_requests.checklist_placeholder")} /><button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{t("work_requests.add_item")}</button></form></section>;
}

function ActivityPanel(props: { onAddComment: (request: WorkRequestRecord, event: FormEvent<HTMLFormElement>) => void; request: WorkRequestRecord; saving: boolean }) {
  const comments = props.request.comments ?? [];
  const history = props.request.history ?? [];
  return <section className="mt-5 rounded-panel border border-surface-border p-4"><h3 className="font-semibold text-text-primary">{t("work_requests.activity")}</h3><form className="mt-4 space-y-2" onSubmit={(event) => props.onAddComment(props.request, event)}><textarea className="min-h-20 w-full rounded-xl border border-surface-border px-3 py-2 text-sm" name="body" placeholder={t("work_requests.comment_placeholder")} /><div className="flex justify-end"><button className="rounded-xl bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={props.saving} type="submit">{t("work_requests.add_comment")}</button></div></form><div className="mt-4 space-y-3">{comments.length ? comments.map((comment) => <article className="rounded-xl border border-surface-border bg-surface-panel p-3" key={comment.id}><p className="whitespace-pre-wrap text-sm text-text-primary">{comment.body}</p><time className="mt-2 block text-xs text-text-subtle">{formatDateTime(comment.createdAt)}</time></article>) : <p className="rounded-xl bg-surface-canvas p-3 text-sm text-text-muted">{t("work_requests.no_comments")}</p>}</div><div className="mt-5 border-t border-surface-border pt-4"><h4 className="text-sm font-semibold text-text-primary">{t("work_requests.history")}</h4><div className="mt-3 space-y-2">{history.length ? history.slice(0, 8).map((entry) => <div className="flex gap-3 text-sm" key={entry.id}><span className="mt-1 size-2 shrink-0 rounded-full bg-slate-300" /><div><div className="font-medium text-text-primary">{historyLabel(entry)}</div><time className="text-xs text-text-subtle">{formatDateTime(entry.createdAt)}</time></div></div>) : <p className="text-sm text-text-muted">{t("work_requests.no_history")}</p>}</div></div></section>;
}

function MetricCard(props: { label: string; tone?: "danger" | "success" | "warning"; value: number }) {
  const tone = props.tone === "danger" ? "text-red-700 bg-red-50" : props.tone === "success" ? "text-emerald-700 bg-emerald-50" : props.tone === "warning" ? "text-amber-700 bg-amber-50" : "text-text-primary bg-surface-panel";
  return <div className={`rounded-panel border border-surface-border p-4 shadow-sm ${tone}`}><div className="text-2xl font-semibold">{props.value}</div><div className="mt-1 text-xs font-semibold uppercase tracking-wide opacity-75">{props.label}</div></div>;
}

function StatusBadge(props: { status: WorkRequestStatus }) { const tones: Record<WorkRequestStatus, "danger" | "info" | "neutral" | "success" | "warning"> = { archived: "neutral", canceled: "danger", done: "success", in_progress: "info", new: "neutral", todo: "info", waiting: "warning" }; return <Badge tone={tones[props.status]}>{t(`work_requests.status_${props.status}`)}</Badge>; }
function PriorityBadge(props: { priority: WorkRequestPriority }) { const tones: Record<WorkRequestPriority, "danger" | "info" | "neutral" | "warning"> = { high: "warning", low: "neutral", normal: "info", urgent: "danger" }; return <Badge tone={tones[props.priority]}>{t(`work_requests.priority_${props.priority}`)}</Badge>; }
function Banner(props: { children: string; tone?: "danger" }) { return <Alert tone={props.tone === "danger" ? "danger" : "success"}>{props.children}</Alert>; }
function EmptyState(props: { description: string; title: string }) { return <UiEmptyState description={props.description} title={props.title} />; }
function FilterSelect(props: { label: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }>; value: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={props.value} onChange={(event) => props.onChange(event.target.value)}><option value="">{t("common.all")}</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function Input(props: { defaultValue?: string; label: string; name: string; placeholder?: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" defaultValue={props.defaultValue} name={props.name} placeholder={props.placeholder} required={props.required} type={props.type ?? "text"} /></label>; }
function Select(props: { defaultValue?: string; label: string; name: string; optional?: boolean; options: Array<{ label: string; value: string }> }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" defaultValue={props.defaultValue ?? ""} name={props.name}><option value="">{props.optional ? t("common.not_linked") : t("common.select")}</option>{props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>; }
function DateFilter(props: { label: string; onChange: (value: string) => void; value: string }) { return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" type="date" value={props.value} onChange={(event) => props.onChange(event.target.value)} /></label>; }
function Info(props: { label: string; value: ReactNode }) { return <div className="rounded-panel border border-surface-border p-4"><div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{props.label}</div><div className="mt-2 text-sm font-medium text-text-primary">{props.value}</div></div>; }

function formatDate(value?: string | null) { return value ? new Date(value).toLocaleDateString() : "-"; }
function formatDateTime(value?: string | null) { return value ? new Date(value).toLocaleString() : "-"; }
function dateInputValue(value?: string | null) { return value ? new Date(value).toISOString().slice(0, 10) : ""; }
function toIsoDate(value: string) { return value ? new Date(`${value}T12:00:00`).toISOString() : ""; }
function memberName(row: MembershipRow) { return row.user.name || row.user.email || row.membership.id; }
function contactLabel(contact: ContactSummary) { const name = displayName(contact); return name !== "-" ? name : contact.primaryEmail || contact.id; }
function relatedTo(request: WorkRequestRecord) { return request.relatedProjectRef || (request.contact ? contactLabel(request.contact) : request.organization?.name) || "-"; }
function historyLabel(entry: HistoryRecord) { return entry.field ? `${entry.action}: ${entry.field}` : entry.action; }
function stringValue(form: FormData, key: string) { return String(form.get(key) ?? "").trim(); }
function removeEmptyValues(input: Record<string, unknown>) { return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "")); }
function getApiErrorMessage(payload: unknown) { if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error); return t("error.request_failed"); }
