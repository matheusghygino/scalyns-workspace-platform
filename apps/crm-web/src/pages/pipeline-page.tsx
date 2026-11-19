import { displayName, fetchJson, parseTag, t } from "@scalyns/sdk";
import { Alert, Badge, Button, EmptyState, Input, PageHeader, Pagination, Select, Tabs } from "@scalyns/ui";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { commitCrmLocation, getCrmLocationSnapshot, openCrmRecord, subscribeCrmNavigation } from "../navigation-events";
import { CrmBoard } from "../components/crm-board";
import { PipelineKpis } from "../components/pipeline-kpis";
import { ContainerAccessInfo, ContainerScopeFields, CrmContainer, CrmMember, CrmScope, ScopeSelector, canCreateInScope, cachedCrmGet, chipTextColor, containerScope, crmGet, crmWrite, defaultCreateScope, eligibleAssignees, errorMessage, hasCrmPermission, isAbort, scopePayload, scopeQuery, useCrmContext, useDebouncedValue } from "../components/crm-scope";
import { useCrmBoard } from "../components/use-crm-board";
import { LeadCreateModal } from "./lead-create-modal";
import { LeadDetailModal } from "./lead-detail-modal";

interface ContactSummary { email?: string | null; firstName?: string | null; fullName?: string | null; id: string; lastName?: string | null; phone?: string | null }
interface OrganizationSummary { domain?: string | null; id: string; name?: string | null; primaryEmail?: string | null; primaryPhone?: string | null }
interface PipelineRecord extends CrmContainer { color?: string | null; createdAt?: string; description?: string | null; icon?: string | null; isDefault?: boolean; key: string; leadCount?: number }
interface StageRecord { color?: string | null; id: string; isProtected?: boolean; key: string; name: string; order: number; probability?: number | null; type: string }
interface LeadRecord { closedAt?: string | null; createdAt?: string; createdByMembershipId?: string | null; customFields?: Record<string, unknown>; description?: string | null; id: string; lostReason?: string | null; organization?: OrganizationSummary | null; organizationId?: string | null; ownerMembershipId?: string | null; pipelineId: string; primaryContact?: ContactSummary | null; primaryContactId?: string | null; source?: string | null; stageId: string; status: string; tags?: string[]; title: string; updatedAt?: string; valueAmount?: string | null; valueCurrency?: string; createdBy?: { name?: string | null; email?: string | null } | null }
interface LeadDetail extends LeadRecord { contactLinks?: Array<{ contactId: string; role: string }>; tags?: string[]; movements?: Array<{ id: string; fromStageId?: string | null; toStageId?: string | null; fromStatus?: string | null; toStatus?: string | null; movedAt: string }> }
type FieldDefinition = { dataType: string; description?: string | null; id: string; isRequired?: boolean; isSystem?: boolean; key: string; label: string; options?: unknown; order?: number; visibilityRules?: Record<string, unknown> }
type ViewMode = "kanban" | "list";
type DrawerMode = "create-lead" | "edit-lead" | "view-lead" | "stage-settings" | null;
type CsvImportDraft = { csv: string; headers: string[] };
type LeadSortKey = "title" | "contact" | "organization" | "tags" | "stage" | "value" | "source" | "status" | "createdAt" | "updatedAt";
type SortDirection = "asc" | "desc";

export function PipelinePage(props: { permissions: string[]; resetToken?: number; workspaceId: string }) {
  return <PipelineWorkspace key={props.workspaceId} {...props} />;
}

function PipelineWorkspace(props: { permissions: string[]; resetToken?: number; workspaceId: string }) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const { context, directory, error: contextError, retry: retryContext } = useCrmContext(props.workspaceId);
  const [scope, setScope] = useState<CrmScope>({ visibility: "workspace", teamId: "", ownerMembershipId: "" });
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [scopeDraft, setScopeDraft] = useState<CrmScope | null>(null);
  const [actionBusy, setActionBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [pipelineLoading, setPipelineLoading] = useState(true);
  const [pipelines, setPipelines] = useState<PipelineRecord[]>([]);
  const [pipelineId, setPipelineId] = useState<string>("");
  const [stages, setStages] = useState<StageRecord[]>([]);
  const [fields, setFields] = useState<FieldDefinition[]>([]);
  const [search, setSearch] = useState("");
  const [leadPage, setLeadPage] = useState(1);
  const [leadPageSize, setLeadPageSize] = useState(50);
  const [leadSortBy, setLeadSortBy] = useState<LeadSortKey>("updatedAt");
  const [leadSortDirection, setLeadSortDirection] = useState<SortDirection>("desc");
  const [viewMode, setViewMode] = useState<ViewMode>(() => typeof window !== "undefined" && window.innerWidth < 768 ? "list" : "kanban");
  const [drawer, setDrawer] = useState<{ mode: DrawerMode; lead?: LeadDetail }>({ mode: null });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pipelineForm, setPipelineForm] = useState<{ pipeline?: PipelineRecord; stages?: Array<Partial<StageRecord> & { name: string }> } | null>(null);
  const [pipelineImport, setPipelineImport] = useState<CsvImportDraft | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [pendingLostMove, setPendingLostMove] = useState<{ leadIds: string[]; stageId: string } | null>(null);
  const [pendingWonMove, setPendingWonMove] = useState<{ leadIds: string[]; stageId: string } | null>(null);
  const [pendingWonCreate, setPendingWonCreate] = useState<Record<string, unknown> | null>(null);
  const pipelineStorageKey = `scalyns.crm.pipeline.${props.workspaceId}`;
  const debouncedSearch = useDebouncedValue(search.trim());
  const kpiQuery = useMemo(() => {
    const query = new URLSearchParams();
    if (debouncedSearch) query.set("search", debouncedSearch);
    if (assignedToMe && context) query.set("ownerMembershipId", context.membershipId);
    return query.toString();
  }, [debouncedSearch, assignedToMe, context]);
  const scopeKey = context ? scopeQuery(scope, context) : "";
  const selectedPipeline = pipelines.find((pipeline) => pipeline.id === pipelineId);
  const stageMap = useMemo(() => Object.fromEntries(stages.map((stage) => [stage.id, stage])), [stages]);
  const columns = useMemo(() => stages.map((stage) => ({ id: stage.id, name: stage.name, color: stage.color })), [stages]);
  const groupLead = useCallback((lead: LeadRecord) => viewMode === "list" ? "list" : lead.stageId, [viewMode]);
  const queryKey = selectedPipeline && stages.length ? JSON.stringify([props.workspaceId, scopeKey, pipelineId, debouncedSearch, assignedToMe, viewMode, viewMode === "list" ? leadPage : 0, leadPageSize, leadSortBy, leadSortDirection]) : "";
  const board = useCrmBoard<LeadRecord>({ queryKey, columnIds: viewMode === "list" ? ["list"] : stages.map((stage) => stage.id), group: groupLead, loadPage: async (stageId, offset, signal) => {
    const page = viewMode === "list" ? leadPage : Math.floor(offset / 50) + 1;
    const query = new URLSearchParams({ pipelineId, limit: String(leadPageSize), page: String(page), sortBy: leadSortBy, sortDirection: leadSortDirection });
    if (viewMode === "kanban") query.set("stageId", stageId);
    if (debouncedSearch) query.set("search", debouncedSearch);
    if (assignedToMe && context) query.set("ownerMembershipId", context.membershipId);
    const payload = await crmGet<{ leads: LeadRecord[]; total: number }>(`/leads?${query}`, props.workspaceId, signal);
    return { items: payload.leads, total: Number(payload.total), nextOffset: page * leadPageSize };
  } });
  const leads = board.items;
  const leadTotal = board.total;
  const loading = board.initialLoading;
  const currentKeyRef = useRef(queryKey); currentKeyRef.current = queryKey;
  const scopeRef = useRef(scopeKey); scopeRef.current = scopeKey;
  const selectedPipelineRef = useRef(pipelineId); selectedPipelineRef.current = pipelineId;
  const detailSequence = useRef(0);
  const location = useSyncExternalStore(subscribeCrmNavigation, getCrmLocationSnapshot);
  const detailController = useRef<AbortController | null>(null);
  const stageController = useRef<AbortController | null>(null);
  const pipelineSequence = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; detailController.current?.abort(); stageController.current?.abort(); }, []);
  const canMoveLead = useCallback((lead: LeadRecord) => hasCrmPermission(context, "leads", "move", lead, selectedPipeline), [context, selectedPipeline]);
  const canArchiveLead = (lead: LeadRecord) => hasCrmPermission(context, "leads", "archive", lead, selectedPipeline);
  const canCreateLead = !!context && hasCrmPermission(context, "leads", "create");

  useEffect(() => { if (context) { void loadPipelines(); } }, [scopeKey, context]);
  useEffect(() => { if (context && !scope.ownerMembershipId) setScope((value) => ({ ...value, ownerMembershipId: context.membershipId })); }, [context]);
  useEffect(() => { if (props.resetToken) { setPipelineId(""); setDrawer({ mode: null }); setPipelineForm(null); } }, [props.resetToken]);
  useEffect(() => { setStages([]); if (pipelineId) { void loadStages(); void loadCustomFields(); } return () => stageController.current?.abort(); }, [pipelineId]);
  useEffect(() => { setLeadPage(1); setSelectedLeadIds([]); }, [debouncedSearch, assignedToMe]);
  useEffect(() => {
    if (!context) return;
    const url = new URL(location);
    if (url.searchParams.get("workspaceId") && url.searchParams.get("workspaceId") !== props.workspaceId) return;
    const id = url.searchParams.get("leadId");
    if (!id) { detailSequence.current += 1; detailController.current?.abort(); setDrawer((current) => current.mode === "view-lead" ? { mode: null } : current); return; }
    const sequence = ++detailSequence.current;
    detailController.current?.abort();
    const controller = new AbortController(); detailController.current = controller;
    setActionBusy("detail"); setActionError("");
    void (async () => {
      try {
        const payload = await crmGet<{ lead: LeadDetail }>(`/leads/${id}`, props.workspaceId, controller.signal);
        const lead = payload.lead;
        const known = pipelines.find((pipeline) => pipeline.id === lead.pipelineId);
        const pipeline = known ?? (await crmGet<{ pipeline: PipelineRecord }>(`/pipelines/${lead.pipelineId}`, props.workspaceId, controller.signal)).pipeline;
        if (controller.signal.aborted || sequence !== detailSequence.current) return;
        if (!pipeline?.id) throw new Error("Pipeline do lead indisponível.");
        const nextScope = containerScope(pipeline, context);
        if (scopeQuery(nextScope, context) !== scopeRef.current) setScope(nextScope);
        setPipelines((current) => current.some((item) => item.id === pipeline.id) ? current : [...current, pipeline]);
        setPipelineId(pipeline.id); setLeadPage(1); setPipelineForm(null);
        localStorage.setItem(pipelineStorageKey, pipeline.id);
        setDrawer({ mode: "view-lead", lead });
      } catch (caught) { if (!controller.signal.aborted && sequence === detailSequence.current) setActionError(errorMessage(caught)); }
      finally { if (!controller.signal.aborted && sequence === detailSequence.current) setActionBusy(""); }
    })();
    return () => controller.abort();
  }, [location, context, props.workspaceId]);

  function closeLead() {
    detailSequence.current += 1; detailController.current?.abort(); setDrawer({ mode: null }); setActionError(""); setActionBusy("");
    const url = new URL(window.location.href); if (url.searchParams.has("leadId")) { url.searchParams.delete("leadId"); commitCrmLocation(url, true); }
  }

  function changeScope(next: CrmScope) {
    closeLead(); setPendingLostMove(null); setScope(next); setPipelines([]); setPipelineId(""); setSelectedLeadIds([]); setLeadPage(1); setError(""); setSuccess("");
  }

  async function localAction(key: string, operation: () => Promise<void>) {
    if (actionBusy && key !== "detail") return;
    setActionBusy(key); setActionError("");
    try { await operation(); } catch (caught) { if (alive.current) setActionError(errorMessage(caught)); }
    finally { if (alive.current) setActionBusy(""); }
  }

  async function loadPipelines() {
    if (!context || (scope.visibility === "team" && !scope.teamId)) { setPipelines([]); setPipelineLoading(false); return; }
    const sequence = ++pipelineSequence.current;
    const requestedScope = scopeKey;
    setPipelineLoading(true);
    try {
      const payload = await crmGet<{ pipelines: PipelineRecord[] }>(`/pipelines?${scopeKey}`, props.workspaceId);
      if (!alive.current || sequence !== pipelineSequence.current || requestedScope !== scopeRef.current) return;
      const list = payload.pipelines ?? [];
      setPipelines(list);
      const saved = localStorage.getItem(`${pipelineStorageKey}.${scopeKey}`);
      setPipelineId((current) => list.some((pipeline) => pipeline.id === current) ? current : saved && list.some((pipeline) => pipeline.id === saved) ? saved : "");
    } catch (caught) { if (alive.current && sequence === pipelineSequence.current && requestedScope === scopeRef.current) setError(errorMessage(caught)); }
    finally { if (alive.current && sequence === pipelineSequence.current && requestedScope === scopeRef.current) setPipelineLoading(false); }
  }

  async function loadStages() {
    if (!pipelineId) return;
    stageController.current?.abort();
    const controller = new AbortController(); stageController.current = controller;
    try { const payload = await crmGet<{ stages: StageRecord[] }>(`/pipelines/${pipelineId}/stages`, props.workspaceId, controller.signal); if (!controller.signal.aborted && selectedPipelineRef.current === pipelineId) setStages(payload.stages.sort((a, b) => a.order - b.order)); }
    catch (caught) { if (!isAbort(caught) && !controller.signal.aborted) setError(errorMessage(caught)); }
  }

  async function loadLeads() { board.refresh(); }

  async function loadCustomFields() {
    try { const payload = await cachedCrmGet<{ fields: FieldDefinition[] }>("/fields?entity=lead", props.workspaceId); if (alive.current) setFields(payload.fields.filter(isSupportedField)); }
    catch (caught) { if (alive.current) setError(errorMessage(caught)); }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLeadPage(1); }

  function toggleLeadSort(sortBy: LeadSortKey) {
    setLeadPage(1);
    if (leadSortBy === sortBy) setLeadSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    else { setLeadSortBy(sortBy); setLeadSortDirection("asc"); }
  }

  async function exportPipeline() {
    if (!pipelineId) return;
    const response = await fetchJson(`/pipelines/${pipelineId}/export.csv`, { workspaceId: props.workspaceId });
    if (!response.ok) { setError(t("error.export_pipeline")); return; }
    const pipeline = pipelines.find((item) => item.id === pipelineId);
    downloadBlob(await response.blob(), `${pipeline?.name ?? "pipeline"}.csv`);
  }

  async function importPipeline(file?: File) {
    if (!file || !pipelineId) return;
    setError("");
    setSuccess("");
    const csv = await file.text();
    const headers = getCsvHeaders(csv);
    if (headers.length === 0) { setError(t("import.no_headers")); return; }
    setPipelineImport({ csv, headers });
  }

  async function submitPipelineImport(csv: string) {
    if (!pipelineId) return;
    const response = await fetchJson(`/pipelines/${pipelineId}/import`, { body: { csv }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setError(getApiErrorMessage(result)); return; }
    setSuccess(`${t("import.finished")}: ${result.created ?? 0} ${t("common.created")}, ${result.skipped ?? 0} skipped, ${result.failed ?? 0} ${t("common.failed")}`);
    setPipelineImport(null);
    await loadLeads();
    if (importInputRef.current) importInputRef.current.value = "";
  }

  async function openLead(leadId: string) {
    openCrmRecord("lead", leadId, props.workspaceId);
  }

  async function archiveLead(leadId: string, confirmed = false) {
    const lead = board.find(leadId) ?? (drawer.lead?.id === leadId ? drawer.lead : undefined);
    if (!lead || !canArchiveLead(lead) || board.busy.has(leadId)) return false;
    if (!confirmed && !confirm(t("lead.confirm_archive"))) return false;
    const requestKey = currentKeyRef.current;
    try {
      await board.mutate(leadId, (before) => before, async (before) => { await crmWrite(`/leads/${leadId}`, props.workspaceId, "DELETE"); return before; }, lead);
      if (requestKey !== currentKeyRef.current) return true;
      board.replace(board.find(leadId) ?? lead, undefined);
      setSuccess(t("lead.deleted"));
      if (drawer.lead?.id === leadId) closeLead();
      return true;
    } catch (caught) { setActionError(errorMessage(caught)); return false; }
  }

  async function deleteSelectedLeads() {
    if (selectedLeadIds.length === 0) return;
    if (!confirm(`${t("common.delete_selected")} (${selectedLeadIds.length})?`)) return;
    const results = await Promise.all(selectedLeadIds.map(async (id) => ({ id, ok: await archiveLead(id, true) })));
    setSelectedLeadIds(results.filter((result) => !result.ok).map((result) => result.id));
    setSuccess(`${results.filter((result) => result.ok).length} arquivados; ${results.filter((result) => !result.ok).length} não arquivados.`);
  }

  async function moveSelectedLeads(stageId: string) {
    if (!stageId || selectedLeadIds.length === 0) return;
    await requestLeadMove(selectedLeadIds, stageId);
  }

  async function deleteAllPipelineLeads() {
    const pipeline = pipelines.find((item) => item.id === pipelineId);
    if (!pipelineId || !pipeline || !context?.isAdmin || !hasCrmPermission(context, "leads", "archive")) return;
    const confirmation = window.prompt(`Type DELETE to archive all ${leadTotal} cards in ${pipeline.name}.`);
    if (confirmation !== "DELETE") return;
    const response = await fetchJson(`/pipelines/${pipelineId}/leads`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) { setError(getApiErrorMessage(result)); return; }
    board.refresh();
    setSelectedLeadIds([]);
    setSuccess(`Archived ${result.deleted ?? 0} cards from ${pipeline.name}`);
    await loadPipelines();
  }

  async function createLead(payload: Record<string, unknown>) {
    await crmWrite("/leads", props.workspaceId, "POST", payload);
    setDrawer({ mode: null });
    setSuccess(t("lead.created"));
    await loadLeads();
  }

  async function submitLead(payload: Record<string, unknown>, leadId?: string) {
    if (!canCreateLead || !selectedPipeline || leadId) throw new Error("Sem permissão para criar lead neste pipeline.");
    const stage = stageMap[String(payload.stageId)];
    if (!stage) throw new Error("Selecione uma etapa válida.");
    if (stage.type === "won") { setPendingWonCreate(payload); return; }
    if (stage.type === "lost") {
      const reason = window.prompt(t("lead.lost_reason_required"))?.trim();
      if (!reason) throw new Error("Informe o motivo da perda.");
      payload = { ...payload, lostReason: reason };
    }
    await createLead(payload);
  }

  async function moveLead(leadId: string, stageId: string, lostReason?: string) {
    const lead = board.find(leadId) ?? (drawer.lead?.id === leadId ? drawer.lead : undefined);
    const stage = stageMap[stageId];
    if (!lead || !stage || lead.pipelineId !== pipelineId || lead.stageId === stageId || !canMoveLead(lead) || board.busy.has(leadId)) return false;
    const requestKey = currentKeyRef.current;
    const optimistic = { ...lead, stageId, status: ["won", "lost", "archived"].includes(stage.type) ? stage.type : "open", lostReason: stage.type === "lost" ? lostReason : null };
    setDrawer((current) => current.lead?.id === leadId ? { ...current, lead: { ...current.lead, ...optimistic } } : current);
    try {
      const saved = await board.mutate(leadId, (before) => ({ ...before, ...optimistic }), async () => (await crmWrite<{ lead: LeadRecord }>(`/leads/${leadId}/move`, props.workspaceId, "POST", { stageId, ...(lostReason ? { lostReason } : {}) })).lead, lead);
      if (requestKey === currentKeyRef.current && saved) { setDrawer((current) => current.lead?.id === leadId ? { ...current, lead: { ...current.lead, ...saved } } : current); setSuccess(t("lead.moved")); }
      return true;
    } catch (caught) {
      if (requestKey === currentKeyRef.current) { setDrawer((current) => current.lead?.id === leadId ? { ...current, lead: { ...current.lead, ...lead } } : current); setActionError(errorMessage(caught)); }
      return false;
    }
  }

  async function requestLeadMove(ids: string[], stageId: string, lostReason?: string) {
    const stage = stageMap[stageId];
    const valid = ids.filter((id) => { const lead = board.find(id) ?? (drawer.lead?.id === id ? drawer.lead : undefined); return lead && lead.stageId !== stageId && lead.pipelineId === pipelineId && canMoveLead(lead) && !board.busy.has(id); });
    if (!stage || !valid.length) return;
    if (stage.type === "lost" && !lostReason?.trim()) { setPendingLostMove({ leadIds: valid, stageId }); return; }
    if (stage.type === "won") { setPendingWonMove({ leadIds: valid, stageId }); return; }
    const results = await Promise.all(valid.map(async (id) => ({ id, ok: await moveLead(id, stageId, lostReason?.trim()) })));
    setSelectedLeadIds((current) => current.filter((id) => !results.some((result) => result.id === id && result.ok)));
  }

  async function confirmWonMove() {
    const pending = pendingWonMove;
    if (!pending) return;
    setPendingWonMove(null);
    const results = await Promise.all(pending.leadIds.map(async (id) => ({ id, ok: await moveLead(id, pending.stageId) })));
    setSelectedLeadIds((current) => current.filter((id) => !results.some((result) => result.id === id && result.ok)));
  }

  async function confirmWonCreate() {
    const payload = pendingWonCreate;
    if (!payload) return;
    setPendingWonCreate(null);
    await createLead(payload);
  }

  async function handleModalMove(stageId: string, lostReason?: string) {
    if (!drawer.lead) return;
    await requestLeadMove([drawer.lead.id], stageId, lostReason);
  }

  async function handleModalUpdate(payload: Record<string, unknown>) {
    const lead = drawer.lead;
    if (!lead || !hasCrmPermission(context, "leads", "update", lead, selectedPipeline)) throw new Error("Sem permissão para editar este lead.");
    if ("stageId" in payload || "status" in payload || "pipelineId" in payload) throw new Error("Use a ação Mover para alterar a etapa.");
    if (payload.ownerMembershipId && context && selectedPipeline && !eligibleAssignees(directory, selectedPipeline, context).some((member) => member.id === payload.ownerMembershipId)) throw new Error("O responsável precisa ter acesso ao pipeline.");
    const requestKey = currentKeyRef.current;
    const saved = await board.mutate(lead.id, (before) => ({ ...before, ...payload } as LeadRecord), async () => (await crmWrite<{ lead: LeadRecord }>(`/leads/${lead.id}`, props.workspaceId, "PATCH", payload)).lead, lead);
    if (requestKey === currentKeyRef.current && saved) setDrawer((current) => current.lead?.id === lead.id ? { ...current, lead: { ...current.lead, ...saved } } : current);
  }

  async function handleLeadFieldCreated() {
    await loadCustomFields();
  }

  async function handleAiApplied() {
    const lead = drawer.lead; const requestKey = currentKeyRef.current;
    if (!lead) return;
    const result = await crmGet<{ lead: LeadDetail }>(`/leads/${lead.id}`, props.workspaceId);
    if (requestKey === currentKeyRef.current) {
      setDrawer((current) => current.lead?.id === lead.id ? { ...current, lead: result.lead } : current);
      board.refresh();
    }
  }

  async function handleModalArchive() {
    if (drawer.lead) await archiveLead(drawer.lead.id);
  }

  async function confirmLostMove(reason: string) {
    if (!pendingLostMove) return;
    await requestLeadMove(pendingLostMove.leadIds, pendingLostMove.stageId, reason);
    setPendingLostMove(null);
  }

  async function saveStage(payload: Record<string, unknown>, stageId?: string) {
    if (!selectedPipeline?.canManage) throw new Error("Sem permissão para administrar etapas.");
    const url = stageId ? `/stages/${stageId}` : `/pipelines/${pipelineId}/stages`;
    const response = await fetchJson(url, { body: payload, csrf: true, method: stageId ? "PATCH" : "POST", workspaceId: props.workspaceId });
    const result = await response.json();
    if (!response.ok) throw new Error(getApiErrorMessage(result));
    setSuccess(stageId ? t("stage.updated") : t("stage.created"));
    await loadStages();
  }

  async function deleteStage(stageId: string) {
    if (!selectedPipeline?.canManage) throw new Error("Sem permissão para administrar etapas.");
    if (!confirm(t("stage.remove_confirm"))) return;
    const response = await fetchJson(`/stages/${stageId}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) throw new Error(getApiErrorMessage(await response.json()));
    setSuccess(t("stage.removed"));
    await loadStages();
  }

  const canArchiveWorkspaceLeads = !!context?.isAdmin && hasCrmPermission(context, "leads", "archive");
  const currentPipeline = pipelines.find((pipeline) => pipeline.id === pipelineId);
  const leadTotalPages = Math.max(1, Math.ceil(leadTotal / leadPageSize));
  const firstLeadNumber = leads.length ? (leadPage - 1) * leadPageSize + 1 : 0;
  const lastLeadNumber = Math.min((leadPage - 1) * leadPageSize + leads.length, leadTotal);

  async function openPipeline(pipeline: PipelineRecord) {
    closeLead();
    localStorage.setItem(pipelineStorageKey, pipeline.id);
    localStorage.setItem(`${pipelineStorageKey}.${scopeKey}`, pipeline.id);
    setLeadPage(1);
    setSelectedLeadIds([]);
    setPipelineId(pipeline.id);
    setDrawer({ mode: null });
    setPipelineForm(null);
    const url = new URL(window.location.href); url.searchParams.set("pipelineId", pipeline.id); commitCrmLocation(url, true);
  }

  async function openPipelineForm(pipeline?: PipelineRecord) {
    if (!context || (pipeline ? !pipeline.canManage && !(pipeline.legacyAccess && context.isAdmin) : context.roleKey === "viewer")) return;
    setScopeDraft(pipeline ? containerScope(pipeline, context) : defaultCreateScope(scope, context));
    setActionError("");
    await loadCustomFields();
    if (!pipeline) { setPipelineForm({ stages: defaultStageDrafts() }); return; }
    const response = await fetchJson(`/pipelines/${pipeline.id}/stages`, { workspaceId: props.workspaceId });
    const payload = await response.json();
    if (!response.ok) throw new Error(getApiErrorMessage(payload));
    setPipelineForm({ pipeline, stages: payload.stages ?? [] });
  }

  async function savePipelineForm(payload: { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string; stages: Array<Partial<StageRecord> & { name: string }> }, pipeline?: PipelineRecord) {
    if (!context || !scopeDraft || !canCreateInScope(scopeDraft, context) || (pipeline && !pipeline.canManage && !(pipeline.legacyAccess && context.isAdmin))) throw new Error("Sem permissão para administrar este público.");
    if (pipeline?.legacyAccess && !context.isAdmin) throw new Error("Somente administradores podem classificar o acesso legado.");
    const result = await crmWrite<{ pipeline: PipelineRecord }>(pipeline ? `/pipelines/${pipeline.id}` : "/pipelines", props.workspaceId, pipeline ? "PATCH" : "POST", { color: payload.color, description: payload.description, icon: payload.icon, ...(context.isAdmin ? { isDefault: payload.isDefault } : {}), name: payload.name, ...scopePayload(scopeDraft, context) });
    const savedPipeline = pipeline ? { ...pipeline, ...result.pipeline } : result.pipeline;
    // Retain the created id on a partial stage failure so retry cannot create a duplicate pipeline.
    setPipelineForm({ pipeline: savedPipeline, stages: payload.stages });
    for (const [index, stage] of payload.stages.entries()) {
      if (!stage.name?.trim()) continue;
      const body = { color: stage.color, name: stage.name.trim(), order: (index + 1) * 10, probability: stage.probability ?? undefined, type: stage.type ?? "open" };
      const stageResponse = await fetchJson(stage.id ? `/stages/${stage.id}` : `/pipelines/${savedPipeline.id}/stages`, { body, csrf: true, method: stage.id ? "PATCH" : "POST", workspaceId: props.workspaceId });
      if (!stageResponse.ok) throw new Error(getApiErrorMessage(await stageResponse.json()));
      if (!stage.id) { const created = (await stageResponse.json()).stage as StageRecord; stage.id = created.id; }
    }
    for (const removed of pipelineForm?.stages ?? []) if (removed.id && !removed.isProtected && !payload.stages.some((stage) => stage.id === removed.id)) await crmWrite(`/stages/${removed.id}`, props.workspaceId, "DELETE");
    setPipelineForm(null);
    setScope(scopeDraft);
    setPipelines((current) => [...current.filter((item) => item.id !== savedPipeline.id), savedPipeline]);
    localStorage.setItem(pipelineStorageKey, savedPipeline.id);
    localStorage.setItem(`${pipelineStorageKey}.${scopeQuery(scopeDraft, context)}`, savedPipeline.id);
    setPipelineId(savedPipeline.id);
    if (scopeQuery(scopeDraft, context) === scopeKey) await loadPipelines();
    await loadStages();
  }

  async function deletePipeline(pipeline: PipelineRecord) {
    if (pipeline.isDefault || !pipeline.canManage) return;
    if (!confirm(`${t("pipeline.delete_confirm")} ${pipeline.name}`)) return;
    const response = await fetchJson(`/pipelines/${pipeline.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) throw new Error(getApiErrorMessage(await response.json()));
    if (pipelineId === pipeline.id) { localStorage.removeItem(pipelineStorageKey); setPipelineId(""); }
    await loadPipelines();
  }

  if (!context) return <div className="space-y-3"><PageHeader title="Pipelines" />{contextError ? <Alert tone="danger">{contextError}<Button onClick={retryContext}>Tentar novamente</Button></Alert> : <p role="status">Carregando contexto do CRM…</p>}</div>;

  const scopeSelector = <ScopeSelector context={context} directory={directory} value={scope} onChange={changeScope} assignedToMe={assignedToMe} onAssignedToMeChange={setAssignedToMe} />;

  if (pipelineForm && scopeDraft) {
    return <ScopedPipelineForm key={pipelineForm.pipeline?.id ?? "new"} initial={pipelineForm.pipeline} initialStages={pipelineForm.stages ?? []} canSetDefault={context.isAdmin} scopeEditor={<ContainerScopeFields context={context} directory={directory} value={scopeDraft} onChange={setScopeDraft} />} onCancel={() => { setPipelineForm(null); setActionError(""); }} onSubmit={(payload) => savePipelineForm(payload, pipelineForm.pipeline)} />;
  }

  if (!pipelineId) {
    return <div className="space-y-4">{scopeSelector}{pipelineLoading ? <p role="status" className="text-sm text-text-muted">Carregando pipelines…</p> : null}{actionError ? <Alert tone="danger">{actionError}</Alert> : null}<PipelineManagementPageV2 canCreate={context.roleKey !== "viewer"} busy={!!actionBusy} pipelines={pipelines} error={error} success={success} onCreate={() => void localAction("pipeline", () => openPipelineForm())} onDelete={(pipeline) => void localAction("pipeline", () => deletePipeline(pipeline))} onEdit={(pipeline) => void localAction("pipeline", () => openPipelineForm(pipeline))} onOpen={(pipeline) => void openPipeline(pipeline)} /></div>;
  }

  return (
    <div className="space-y-6">
      {scopeSelector}
      <PageHeader
        description={`${leadTotal} ${t("common.leads")}${leadTotal !== leads.length ? ` (${leads.length} loaded)` : ""}`}
        eyebrow="Pipeline"
        title={currentPipeline?.name ?? "Pipeline"}
        actions={<><Button onClick={() => { closeLead(); localStorage.removeItem(`${pipelineStorageKey}.${scopeKey}`); setPipelineId(""); }}>{t("common.all_pipelines")}</Button><Select aria-label="Pipeline" className="max-w-full font-medium" value={pipelineId} onChange={(event) => { const pipeline = pipelines.find((item) => item.id === event.target.value); if (pipeline) void openPipeline(pipeline); }}>{pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}</Select>{currentPipeline?.canManage ? <><Button disabled={!!actionBusy} onClick={() => void localAction("pipeline", () => openPipelineForm(currentPipeline))}>{t("common.edit")}</Button><Button onClick={() => setDrawer({ mode: "stage-settings" })}>{t("stage.settings")}</Button></> : null}<Button disabled={board.busy.size > 0 || board.refreshing} onClick={board.refresh}>Atualizar</Button></>}
      />
      {currentPipeline ? <ContainerAccessInfo container={currentPipeline} isAdmin={context.isAdmin} onClassify={() => void localAction("pipeline", () => openPipelineForm(currentPipeline))} /> : null}

      {viewMode === "kanban" ? <PipelineKpis active pipelineId={pipelineId} query={kpiQuery} refreshToken={board.items} workspaceId={props.workspaceId} /> : null}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <form className="flex w-full gap-2 sm:w-auto" onSubmit={handleSearch}><Input className="min-w-0 flex-1 sm:w-56" value={search} placeholder={t("common.search_leads")} onChange={(e) => setSearch(e.target.value)} /><Button type="submit">{t("common.search")}</Button></form>
          {viewMode === "list" && selectedLeadIds.some((id) => { const lead = board.find(id); return lead && canArchiveLead(lead); }) ? <Button variant="danger" disabled={board.busy.size > 0} onClick={() => void deleteSelectedLeads()}>{t("common.delete_selected")} ({selectedLeadIds.length})</Button> : null}
          {viewMode === "list" && selectedLeadIds.some((id) => { const lead = board.find(id); return lead && canMoveLead(lead); }) ? <select aria-label="Mover selecionados" disabled={board.busy.size > 0} className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue="" onChange={(event) => { const stageId = event.target.value; event.target.value = ""; void moveSelectedLeads(stageId); }}><option value="" disabled>Move selected...</option>{stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select> : null}
          {leadTotal > 0 && canArchiveWorkspaceLeads ? <Button className="hidden md:inline-flex" variant="dangerSecondary" onClick={() => void deleteAllPipelineLeads()}>Delete all cards</Button> : null}
          <Tabs<ViewMode> value={viewMode} items={[{ label: t("common.kanban"), value: "kanban" }, { label: t("common.list"), value: "list" }]} onChange={(value) => { setViewMode(value); if (value === "kanban") setSelectedLeadIds([]); }} />
          <input ref={importInputRef} className="hidden" accept=".csv,text/csv" type="file" onChange={(event) => void importPipeline(event.currentTarget.files?.[0])} />
          {canCreateLead && currentPipeline?.canManage ? <Button disabled={!!actionBusy} onClick={() => importInputRef.current?.click()}>{t("common.import_csv")}</Button> : null}
          <Button disabled={!!actionBusy} onClick={() => void localAction("export", exportPipeline)}>{t("common.export_csv")}</Button>
          {context.roleKey !== "viewer" ? <Button disabled={!!actionBusy} onClick={() => void localAction("pipeline", () => openPipelineForm())}>{t("pipe.create")}</Button> : null}
          {canCreateLead ? <Button variant="primary" disabled={!stages.length} onClick={() => setDrawer({ mode: "create-lead" })}>+ {t("lead.create")}</Button> : null}
        </div>
      </div>

      {error ? <Banner tone="danger">{error}</Banner> : null}{actionError ? <Banner tone="danger">{actionError}</Banner> : null}{success ? <Banner>{success}</Banner> : null}{loading || board.refreshing || actionBusy === "detail" ? <p role="status" className="text-sm text-text-muted">{actionBusy === "detail" ? "Abrindo lead…" : t("common.loading_leads")}</p> : null}

      {viewMode === "list" ? <Pagination firstItem={firstLeadNumber} lastItem={lastLeadNumber} page={leadPage} pageSize={leadPageSize} pageSizeOptions={[25, 50]} totalItems={leadTotal} totalPages={leadTotalPages} onPageChange={(page) => { setSelectedLeadIds([]); setLeadPage(page); }} onPageSizeChange={(pageSize) => { setLeadPageSize(pageSize); setLeadPage(1); }} /> : null}

      {viewMode === "kanban" ? (
        <CrmBoard columns={columns} buckets={board.buckets} busy={board.busy} errors={board.entityErrors} canMove={canMoveLead} getColumn={(lead) => lead.stageId} getTitle={(lead) => lead.title} onMove={(id, stageId) => void requestLeadMove([id], stageId)} onOpen={(id) => void openLead(id)} onLoadMore={(id) => void board.loadMore(id)} showMoveSelect={false} renderCard={(lead) => <LeadCardContent directory={directory} lead={lead} />} />
      ) : (
        <div className="space-y-2">{board.buckets.list?.error ? <Alert tone="danger">{board.buckets.list.error}<Button onClick={() => void board.loadMore("list")}>Tentar novamente</Button></Alert> : null}{Object.entries(board.entityErrors).filter(([, message]) => message).map(([id, message]) => <Alert tone="danger" key={id}>{message}</Alert>)}<LeadListViewV2 canArchive={canArchiveLead} leads={leads} selectedIds={selectedLeadIds} sortBy={leadSortBy} sortDirection={leadSortDirection} stages={stageMap} onSelectAll={(ids, checked) => setSelectedLeadIds((current) => checked ? Array.from(new Set([...current, ...ids])) : current.filter((id) => !ids.includes(id)))} onSort={toggleLeadSort} onToggleSelect={(id) => setSelectedLeadIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])} onView={openLead} onArchive={archiveLead} /></div>
      )}

      {drawer?.mode === "view-lead" && drawer.lead && drawer.lead.pipelineId === pipelineId ? <LeadDetailModal {...{ canEdit: hasCrmPermission(context, "leads", "update", drawer.lead, currentPipeline), canMove: canMoveLead(drawer.lead), canArchive: canArchiveLead(drawer.lead), canManageFields: context.isAdmin, confirmMovesInParent: true }} key={drawer.lead.id} lead={drawer.lead} stages={stages} stageMap={stageMap} fields={fields.filter((field) => !fieldVisibilityPipelineId(field) || fieldVisibilityPipelineId(field) === drawer.lead!.pipelineId)} workspaceId={props.workspaceId} onClose={closeLead} onMove={handleModalMove} onUpdate={handleModalUpdate} onFieldCreated={handleLeadFieldCreated} onAiApplied={handleAiApplied} onArchive={handleModalArchive} /> : null}
      {drawer?.mode === "create-lead" ? <LeadCreateModal stages={stages} pipelineId={pipelineId} pipeline={currentPipeline} context={context} directory={directory} workspaceId={props.workspaceId} onClose={() => setDrawer({ mode: null })} onSubmit={(payload) => submitLead(payload)} /> : null}
      {(drawer?.mode === "edit-lead") ? <LeadFormDrawer lead={drawer?.lead} fields={fields} stages={stages} pipelineId={pipelineId} workspaceId={props.workspaceId} onClose={() => setDrawer({ mode: null })} onSubmit={submitLead} /> : null}
      {drawer?.mode === "stage-settings" && currentPipeline?.canManage ? <StageSettingsModal stages={stages} onClose={() => setDrawer({ mode: null })} onDelete={deleteStage} onSave={saveStage} /> : null}
      {pipelineImport ? <div>{actionError ? <Alert tone="danger">{actionError}</Alert> : null}<PipelineImportModal draft={pipelineImport} fields={fields.filter((field) => !fieldVisibilityPipelineId(field) || fieldVisibilityPipelineId(field) === pipelineId)} onClose={() => setPipelineImport(null)} onImport={(csv) => void localAction("import", () => submitPipelineImport(csv))} /></div> : null}
      {pendingLostMove ? <LostReasonModal stageName={stageMap[pendingLostMove.stageId]?.name ?? t("stage.lost_label")} onCancel={() => setPendingLostMove(null)} onConfirm={(reason) => void confirmLostMove(reason)} /> : null}
      {pendingWonMove ? <WonConfirmModal count={pendingWonMove.leadIds.length} stageName={stageMap[pendingWonMove.stageId]?.name} onCancel={() => setPendingWonMove(null)} onConfirm={() => void confirmWonMove()} /> : null}
      {pendingWonCreate ? <WonConfirmModal count={1} stageName={stageMap[String(pendingWonCreate.stageId)]?.name} onCancel={() => setPendingWonCreate(null)} onConfirm={() => void confirmWonCreate()} /> : null}
    </div>
  );
}

function ScopedPipelineForm(props: { initial?: PipelineRecord; initialStages: Array<Partial<StageRecord> & { name: string }>; scopeEditor: ReactNode; canSetDefault: boolean; onCancel: () => void; onSubmit: (payload: { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string; stages: Array<Partial<StageRecord> & { name: string }> }) => Promise<void> }) {
  const [name, setName] = useState(props.initial?.name ?? "");
  const [description, setDescription] = useState(props.initial?.description ?? "");
  const [color, setColor] = useState(props.initial?.color ?? "#0f172a");
  const [icon, setIcon] = useState(props.initial?.icon ?? "");
  const [isDefault, setIsDefault] = useState(!!props.initial?.isDefault);
  const [stages, setStages] = useState(props.initialStages.length ? props.initialStages : defaultStageDrafts());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  function reorder(index: number, direction: number) {
    const next = [...stages]; const item = next.splice(index, 1)[0];
    if (item) next.splice(index + direction, 0, item);
    setStages(next.map((stage, order) => ({ ...stage, order: (order + 1) * 10 })));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busyRef.current) return;
    busyRef.current = true; setSaving(true); setError("");
    try { await props.onSubmit({ color, description, icon, isDefault, name: name.trim(), stages }); }
    catch (caught) { setError(errorMessage(caught)); }
    finally { busyRef.current = false; setSaving(false); }
  }
  return <form className="space-y-5 pb-16" onSubmit={(event) => void save(event)}>
    <PageHeader title={props.initial ? "Editar pipeline" : "Criar pipeline"} description="Configure público, acesso e etapas. Won e Lost mantêm seu comportamento de encerramento." actions={<><Button disabled={saving} onClick={props.onCancel}>{t("common.cancel")}</Button><Button type="submit" variant="primary" disabled={saving || !name.trim()}>{saving ? t("common.saving") : t("common.save")}</Button></>} />
    {error ? <Alert tone="danger">{error}</Alert> : null}
    <fieldset disabled={saving} className="space-y-5">
      <section className="grid gap-4 rounded-panel border bg-surface-panel p-4 sm:grid-cols-2"><label className="text-sm">Nome<Input className="mt-1" value={name} required onChange={(event) => setName(event.target.value)} /></label><label className="text-sm">Descrição<Input className="mt-1" value={description} onChange={(event) => setDescription(event.target.value)} /></label><label className="text-sm">Cor<Input className="mt-1 h-10" type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label><label className="text-sm">Ícone<Input className="mt-1" value={icon} onChange={(event) => setIcon(event.target.value)} /></label>{props.canSetDefault ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} />Pipeline padrão do workspace</label> : null}</section>
      {props.scopeEditor}
      {props.initial?.legacyAccess ? <Alert tone="info">Ao salvar o público, os cards deste pipeline passam a herdar o acesso escolhido. Revise os responsáveis antes de confirmar.</Alert> : null}
      <section className="space-y-3 rounded-panel border bg-surface-panel p-4"><div className="flex items-center justify-between"><h3 className="font-semibold">Etapas</h3><Button onClick={() => setStages((current) => [...current, { name: "", type: "open", order: (current.length + 1) * 10 }])}>Adicionar etapa</Button></div>{stages.map((stage, index) => <StageEditorCardV2 key={stage.id ?? `draft-${index}`} stage={stage} index={index} canMoveUp={index > 0} canMoveDown={index < stages.length - 1} onMoveUp={() => reorder(index, -1)} onMoveDown={() => reorder(index, 1)} onRemove={() => { if (!stage.isProtected) setStages((current) => current.filter((_, position) => position !== index)); }} onUpdate={(patch) => setStages((current) => current.map((item, position) => position === index ? { ...item, ...patch } : item))} />)}</section>
    </fieldset>
  </form>;
}

function PipelineManagementPageV2(props: { busy: boolean; canCreate: boolean; error: string; onCreate: () => void; onDelete: (pipeline: PipelineRecord) => void; onEdit: (pipeline: PipelineRecord) => void; onOpen: (pipeline: PipelineRecord) => void; pipelines: PipelineRecord[]; success: string }) {
  return (
    <div className="space-y-6">
      <PageHeader
        description="Manage your commercial flows before opening the board."
        eyebrow="CRM"
        title="Pipelines"
        actions={props.canCreate ? <Button variant="primary" disabled={props.busy} onClick={props.onCreate}>Create Pipeline</Button> : undefined}
      />

      {props.error ? <Banner tone="danger">{props.error}</Banner> : null}
      {props.success ? <Banner>{props.success}</Banner> : null}

      {props.pipelines.length === 0 ? (
        <EmptyState action={props.canCreate ? <Button variant="primary" disabled={props.busy} onClick={props.onCreate}>Create Pipeline</Button> : undefined} description="Nenhum pipeline disponível neste público. Selecione outro público ou crie seu pipeline pessoal." title="Nenhum pipeline" />
      ) : (
        <div className="overflow-x-auto rounded-panel border border-surface-border bg-surface-panel shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted">
              <tr>
                <th className="px-4 py-3">Pipeline</th>
                <th className="px-4 py-3">Cards</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Default</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {props.pipelines.map((pipeline) => (
                <tr className="hover:bg-surface-canvas" key={pipeline.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-semibold text-white" style={{ backgroundColor: pipeline.color ?? "#0f172a" }}>
                        {pipeline.icon || pipeline.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-medium text-text-primary">{pipeline.name}</div>
                        <div className="text-xs text-text-muted">{pipeline.legacyAccess ? "Acesso legado — classificação pendente" : pipeline.visibility === "personal" ? "Pessoal · Visível para você e administradores" : pipeline.visibility === "team" ? "Time" : "Geral"}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-text-muted">{pipeline.leadCount ?? 0}</td>
                  <td className="px-4 py-3 text-text-muted">{pipeline.createdAt ? new Date(pipeline.createdAt).toLocaleDateString() : "-"}</td>
                  <td className="px-4 py-3">{pipeline.isDefault ? <Badge tone="info">Default</Badge> : <span className="text-text-subtle">-</span>}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="primary" onClick={() => props.onOpen(pipeline)}>Open</Button>
                      {pipeline.canManage ? <><Button size="sm" disabled={props.busy} onClick={() => props.onEdit(pipeline)}>{t("common.edit")}</Button><Button size="sm" variant="dangerSecondary" disabled={pipeline.isDefault || props.busy} onClick={() => props.onDelete(pipeline)}>{t("common.delete")}</Button></> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function PipelineManagementPage(props: { error: string; onCreate: () => void; onDelete: (pipeline: PipelineRecord) => void; onEdit: (pipeline: PipelineRecord) => void; onOpen: (pipeline: PipelineRecord) => void; pipelines: PipelineRecord[]; success: string }) {
  return <div className="space-y-6"><div className="flex items-start justify-between gap-4"><div><h2 className="text-2xl font-semibold tracking-tight">Pipelines</h2><p className="mt-1 text-sm text-text-muted">Manage your commercial flows before opening the board.</p></div><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white" type="button" onClick={props.onCreate}>Create Pipeline</button></div>{props.error ? <Banner tone="danger">{props.error}</Banner> : null}{props.success ? <Banner>{props.success}</Banner> : null}<div className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm"><table className="w-full text-left text-sm"><thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr><th className="px-4 py-3">Pipeline</th><th className="px-4 py-3">Cards</th><th className="px-4 py-3">Created</th><th className="px-4 py-3">Default</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-surface-border">{props.pipelines.map((pipeline) => <tr className="hover:bg-surface-canvas" key={pipeline.id}><td className="px-4 py-3"><div className="flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-semibold text-white" style={{ backgroundColor: pipeline.color ?? "#0f172a" }}>{pipeline.icon || pipeline.name.charAt(0).toUpperCase()}</div><div><div className="font-medium text-text-primary">{pipeline.name}</div><div className="text-xs text-text-muted">{pipeline.key}</div></div></div></td><td className="px-4 py-3 text-text-muted">{pipeline.leadCount ?? 0}</td><td className="px-4 py-3 text-text-muted">{pipeline.createdAt ? new Date(pipeline.createdAt).toLocaleDateString() : "-"}</td><td className="px-4 py-3">{pipeline.isDefault ? <span className="rounded-full bg-blue-100 px-2 py-1 text-xs font-medium text-blue-700">Default</span> : <span className="text-text-subtle">-</span>}</td><td className="px-4 py-3 text-right"><div className="flex justify-end gap-2"><button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => props.onOpen(pipeline)}>Open</button><button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => props.onEdit(pipeline)}>Edit</button><button className="rounded border px-3 py-1 text-xs text-red-600 disabled:opacity-40" disabled={pipeline.isDefault} type="button" onClick={() => props.onDelete(pipeline)}>Delete</button></div></td></tr>)}</tbody></table>{props.pipelines.length === 0 ? <div className="p-8 text-center text-sm text-text-muted">No pipelines yet. Create your first pipeline.</div> : null}</div></div>;
}

/*
function LegacyPipelineFormScreen(props: { fields: FieldDefinition[]; initial?: PipelineRecord; initialStages: StageRecord[]; onCancel: () => void; onCreateField: () => Promise<void>; onSubmit: (payload: { color?: string; icon?: string; isDefault?: boolean; name: string; stages: Array<Partial<StageRecord> & { name: string }> }) => Promise<void>; workspaceId: string }) {
  const [name, setName] = useState(props.initial?.name ?? "");
  const [color, setColor] = useState(props.initial?.color ?? "#0f172a");
  const [icon, setIcon] = useState(props.initial?.icon ?? "");
  const [isDefault, setIsDefault] = useState(Boolean(props.initial?.isDefault));
  const [stages, setStages] = useState<Array<Partial<StageRecord> & { name: string }>>(props.initialStages.length ? props.initialStages : defaultStageDrafts());
  const [fieldDraft, setFieldDraft] = useState({ dataType: "text", label: "", key: "", stageIds: [] as string[], options: "" });
  const [saving, setSaving] = useState(false);
  function updateStage(index: number, patch: Partial<StageRecord>) { setStages(stages.map((stage, i) => i === index ? { ...stage, ...patch } : stage)); }
  function moveStage(index: number, direction: -1 | 1) { const nextIndex = index + direction; if (nextIndex < 0 || nextIndex >= stages.length) return; const next = [...stages]; const [stage] = next.splice(index, 1); if (!stage) return; next.splice(nextIndex, 0, stage); setStages(next.map((item, orderIndex) => ({ ...item, order: (orderIndex + 1) * 10 }))); }
  async function createField() { const key = normalizeFieldKey(fieldDraft.key || fieldDraft.label); if (!fieldDraft.label.trim() || !key) return; const needsOptions = fieldDraft.dataType === "select" || fieldDraft.dataType === "multi_select"; const options = fieldDraft.options.split("\n").flatMap((line) => line.split(",")).map((item) => item.trim()).filter(Boolean); if (needsOptions && options.length === 0) return; const response = await fetchJson("/fields", { body: { dataType: fieldDraft.dataType, entityType: "lead", key, label: fieldDraft.label.trim(), options: needsOptions ? options : undefined, visibilityRules: { pipelineId: props.initial?.id ?? null, stageIds: fieldDraft.stageIds } }, csrf: true, method: "POST", workspaceId: props.workspaceId }); if (response.ok) { setFieldDraft({ dataType: "text", label: "", key: "", stageIds: [], options: "" }); await props.onCreateField(); } }
  return <div className="space-y-6"><div className="flex items-start justify-between"><div><h2 className="text-2xl font-semibold tracking-tight">{props.initial ? "Edit Pipeline" : "Create Pipeline"}</h2><p className="mt-1 text-sm text-text-muted">Configure stages and pipeline-specific fields.</p></div><div className="flex gap-2"><button className="rounded-lg border px-4 py-2 text-sm" type="button" onClick={props.onCancel}>Cancel</button><button className="rounded-lg bg-action px-4 py-2 text-sm text-white disabled:opacity-50" disabled={saving || !name.trim()} type="button" onClick={async () => { setSaving(true); await props.onSubmit({ color, icon, isDefault, name, stages }); setSaving(false); }}>{saving ? "Saving..." : "Save Pipeline"}</button></div></div><section className="rounded-panel border border-surface-border bg-surface-panel p-5 shadow-sm"><h3 className="font-semibold">Details</h3><div className="mt-4 grid grid-cols-4 gap-3"><label className="col-span-2 text-sm"><span className="font-medium text-text-primary">Name</span><input className="mt-1 w-full rounded-lg border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} /></label><label className="text-sm"><span className="font-medium text-text-primary">Color</span><input className="mt-1 h-10 w-full rounded-lg border" type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label><label className="text-sm"><span className="font-medium text-text-primary">Icon</span><input className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="$, CRM, ⚡" value={icon} onChange={(e) => setIcon(e.target.value)} /></label><label className="col-span-4 flex items-center gap-2 text-sm"><input checked={isDefault} type="checkbox" onChange={(e) => setIsDefault(e.target.checked)} /> Mark as default pipeline</label></div></section><section className="rounded-panel border border-surface-border bg-surface-panel p-5 shadow-sm"><div className="flex items-center justify-between"><h3 className="font-semibold">Stages</h3><button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => setStages([...stages, { name: "New stage", order: (stages.length + 1) * 10, type: "open" }])}>+ Add stage</button></div><div className="mt-4 space-y-2">{stages.map((stage, index) => <div className="grid grid-cols-[48px_1fr_100px_110px_130px_80px] gap-2 rounded-lg border p-3" key={stage.id ?? index}><input className="rounded border px-2 py-1 text-sm" type="number" value={stage.order ?? (index + 1) * 10} onChange={(e) => updateStage(index, { order: Number(e.target.value) })} /><input className="rounded border px-2 py-1 text-sm" value={stage.name} onChange={(e) => updateStage(index, { name: e.target.value })} /><input className="h-9 rounded border" type="color" value={stage.color ?? "#94a3b8"} onChange={(e) => updateStage(index, { color: e.target.value })} /><input className="rounded border px-2 py-1 text-sm" placeholder="Probability" type="number" value={stage.probability ?? ""} onChange={(e) => updateStage(index, { probability: e.target.value ? Number(e.target.value) : undefined })} /><select className="rounded border px-2 py-1 text-sm" value={stage.type ?? "open"} onChange={(e) => updateStage(index, { type: e.target.value })}><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select><button className="rounded border px-2 py-1 text-xs text-red-600" type="button" onClick={() => setStages(stages.filter((_, i) => i !== index))}>Remove</button></div>)}</div></section><section className="rounded-panel border border-surface-border bg-surface-panel p-5 shadow-sm"><h3 className="font-semibold">Pipeline card fields</h3><p className="mt-1 text-sm text-text-muted">Fields can be global to this pipeline or visible only in selected stages.</p><div className="mt-4 grid grid-cols-[1fr_1fr_140px_1fr_auto] gap-2"><input className="rounded border px-2 py-1 text-sm" placeholder="Field label" value={fieldDraft.label} onChange={(e) => setFieldDraft({ ...fieldDraft, label: e.target.value })} /><input className="rounded border px-2 py-1 text-sm" placeholder="field_key" value={fieldDraft.key} onChange={(e) => setFieldDraft({ ...fieldDraft, key: e.target.value })} /><select className="rounded border px-2 py-1 text-sm" value={fieldDraft.dataType} onChange={(e) => setFieldDraft({ ...fieldDraft, dataType: e.target.value })}><option value="text">Text</option><option value="textarea">Text area</option><option value="number">Number</option><option value="currency">Currency</option><option value="boolean">Check</option><option value="date">Date</option><option value="datetime">Date/time</option><option value="select">Select</option><option value="multi_select">Multi select</option><option value="email">Email</option><option value="phone">Phone</option><option value="url">URL</option></select><select className="rounded border px-2 py-1 text-sm" multiple value={fieldDraft.stageIds} onChange={(e) => setFieldDraft({ ...fieldDraft, stageIds: Array.from(e.currentTarget.selectedOptions).map((o) => o.value) })}>{stages.filter((stage) => stage.id).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select><button className="rounded bg-action px-3 py-1 text-xs text-white" type="button" onClick={() => void createField()}>Create</button>{(fieldDraft.dataType === "select" || fieldDraft.dataType === "multi_select") ? <textarea className="col-span-5 rounded border px-2 py-1 text-sm" placeholder="Options separated by comma or line" rows={2} value={fieldDraft.options} onChange={(e) => setFieldDraft({ ...fieldDraft, options: e.target.value })} /> : null}</div><div className="mt-4 grid grid-cols-2 gap-2 text-sm">{props.fields.filter((field) => fieldVisibilityPipelineId(field) === props.initial?.id).map((field) => <div className="rounded border p-3" key={field.id}><div className="font-medium">{field.label}</div><div className="text-xs text-text-muted">{field.dataType} · {fieldVisibilityStages(field).length ? `${fieldVisibilityStages(field).length} stage(s)` : "all stages"}</div></div>)}</div></section></div>;
}
*/

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function PipelineFormScreen(props: { fields: FieldDefinition[]; initial?: PipelineRecord; initialStages: Array<Partial<StageRecord> & { name: string }>; onCancel: () => void; onCreateField: () => Promise<void>; onSubmit: (payload: { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string; stages: Array<Partial<StageRecord> & { name: string }> }) => Promise<void>; workspaceId: string }) {
  const [name, setName] = useState(props.initial?.name ?? "");
  const [description, setDescription] = useState(props.initial?.description ?? "");
  const [color, setColor] = useState(props.initial?.color ?? "#0f172a");
  const [icon, setIcon] = useState(props.initial?.icon ?? "");
  const [isDefault, setIsDefault] = useState(Boolean(props.initial?.isDefault));
  const [stages, setStages] = useState<Array<Partial<StageRecord> & { name: string }>>(props.initialStages.length ? props.initialStages : defaultStageDrafts());
  const [fieldDraft, setFieldDraft] = useState({ dataType: "text", label: "", options: "", required: false, stageIds: [] as string[], visibility: "all" });
  const [saving, setSaving] = useState(false);
  const persistedStages = stages.filter((stage) => stage.id);
  const pipelineFields = props.initial ? props.fields.filter((field) => fieldVisibilityPipelineId(field) === props.initial?.id) : [];

  function updateStage(index: number, patch: Partial<StageRecord>) { setStages(stages.map((stage, i) => i === index ? { ...stage, ...patch } : stage)); }
  async function savePipeline() { setSaving(true); await props.onSubmit({ color, description, icon, isDefault, name, stages }); setSaving(false); }
  async function createField() {
    const key = normalizeFieldKey(fieldDraft.label);
    if (!props.initial?.id || !fieldDraft.label.trim() || !key) return;
    const needsOptions = fieldDraft.dataType === "select" || fieldDraft.dataType === "multi_select";
    const options = fieldDraft.options.split("\n").flatMap((line) => line.split(",")).map((item) => item.trim()).filter(Boolean);
    if (needsOptions && options.length === 0) return;
    const response = await fetchJson("/fields", { body: { dataType: fieldDraft.dataType, entityType: "lead", isRequired: fieldDraft.required, key, label: fieldDraft.label.trim(), options: needsOptions ? options : undefined, visibilityRules: { pipelineId: props.initial.id, stageIds: fieldDraft.visibility === "selected" ? fieldDraft.stageIds : [] } }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (response.ok) { setFieldDraft({ dataType: "text", label: "", options: "", required: false, stageIds: [], visibility: "all" }); await props.onCreateField(); }
  }

  return <div className="pb-24"><div className="sticky top-0 z-10 -mx-2 border-b border-surface-border bg-surface-canvas px-2 py-4 backdrop-blur"><div className="flex items-start justify-between gap-4"><div><button className="mb-3 text-sm text-text-muted hover:text-text-primary" type="button" onClick={props.onCancel}>Back to pipelines</button><h2 className="text-2xl font-semibold tracking-tight">{props.initial ? "Edit Pipeline" : "Create Pipeline"}</h2><p className="mt-1 max-w-2xl text-sm text-text-muted">Build the flow your team will use to qualify, negotiate, win, or lose leads. Start with basic information, then define stages and the fields shown inside each lead card.</p></div><div className="flex shrink-0 gap-2"><button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm" type="button" onClick={props.onCancel}>Cancel</button><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving || !name.trim()} type="button" onClick={savePipeline}>{saving ? "Saving..." : "Save Pipeline"}</button></div></div></div><div className="mt-6 space-y-6"><section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm"><div className="flex items-start gap-4"><StepBadge>1</StepBadge><div className="flex-1"><h3 className="text-lg font-semibold">Basic pipeline information</h3><p className="mt-1 text-sm text-text-muted">This is how the pipeline appears in the pipeline list and board selector.</p><div className="mt-5 grid gap-4 lg:grid-cols-4"><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Pipeline name</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="Sales, Renewals, Partnerships" value={name} onChange={(e) => setName(e.target.value)} /></label><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Short description</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="Used by the sales team to manage new opportunities" value={description} onChange={(e) => setDescription(e.target.value)} /></label><label className="text-sm"><span className="font-medium text-text-primary">Pipeline color</span><div className="mt-1 flex items-center gap-2"><input className="h-10 w-12 rounded-lg border border-surface-border" type="color" value={color} onChange={(e) => setColor(e.target.value)} /><input className="w-full rounded-lg border border-surface-border px-3 py-2 font-mono text-sm" value={color} onChange={(e) => setColor(e.target.value)} /></div></label><label className="text-sm"><span className="font-medium text-text-primary">Icon</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="Sales, $, CRM" value={icon} onChange={(e) => setIcon(e.target.value)} /></label><label className="flex items-center gap-3 rounded-lg border border-surface-border bg-surface-canvas px-4 py-3 text-sm lg:col-span-2"><input checked={isDefault} type="checkbox" onChange={(e) => setIsDefault(e.target.checked)} /><span><span className="block font-medium text-text-primary">Make this the default pipeline</span><span className="text-xs text-text-muted">Use this as the main pipeline for this workspace.</span></span></label></div></div></div></section><section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm"><div className="flex items-start justify-between gap-4"><div className="flex items-start gap-4"><StepBadge>2</StepBadge><div><h3 className="text-lg font-semibold">Pipeline stages</h3><p className="mt-1 max-w-2xl text-sm text-text-muted">Stages represent the steps a lead moves through inside this pipeline. Keep them clear and ordered from first contact to final outcome.</p></div></div><button className="rounded-lg border border-surface-border px-3 py-2 text-sm" type="button" onClick={() => setStages([...stages, { color: "#94a3b8", name: "New stage", order: (stages.length + 1) * 10, probability: 10, type: "open" }])}>Add stage</button></div><div className="mt-5 space-y-4">{stages.map((stage, index) => <StageEditorCard key={stage.id ?? index} index={index} stage={stage} onRemove={() => setStages(stages.filter((_, i) => i !== index))} onUpdate={(patch) => updateStage(index, patch)} />)}</div></section><section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm"><div className="flex items-start gap-4"><StepBadge>3</StepBadge><div className="flex-1"><h3 className="text-lg font-semibold">Card fields</h3><p className="mt-1 max-w-2xl text-sm text-text-muted">Create the extra fields that appear inside the opened lead card. Use visibility to show a field in every stage or only when it becomes relevant.</p>{!props.initial ? <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Save the pipeline first. After stages exist, you can add fields such as Proposal value for Proposal or Loss reason for Lost.</div> : <div className="mt-5 space-y-5"><div className="grid gap-4 rounded-xl border border-surface-border bg-surface-canvas p-4 lg:grid-cols-4"><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Field name</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" placeholder="Proposal value, Loss reason, Contract URL" value={fieldDraft.label} onChange={(e) => setFieldDraft({ ...fieldDraft, label: e.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Field type</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={fieldDraft.dataType} onChange={(e) => setFieldDraft({ ...fieldDraft, dataType: e.target.value })}>{fieldTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="flex items-end gap-2 pb-2 text-sm"><input checked={fieldDraft.required} type="checkbox" onChange={(e) => setFieldDraft({ ...fieldDraft, required: e.target.checked })} /> Required field</label><div className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Where this field appears</span><div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="flex items-center gap-2 rounded-lg border border-surface-border bg-surface-panel px-3 py-2"><input checked={fieldDraft.visibility === "all"} name="fieldVisibility" type="radio" onChange={() => setFieldDraft({ ...fieldDraft, stageIds: [], visibility: "all" })} /> All stages</label><label className="flex items-center gap-2 rounded-lg border border-surface-border bg-surface-panel px-3 py-2"><input checked={fieldDraft.visibility === "selected"} name="fieldVisibility" type="radio" onChange={() => setFieldDraft({ ...fieldDraft, visibility: "selected" })} /> Selected stages only</label></div></div>{fieldDraft.visibility === "selected" ? <label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Choose stages</span><select className="mt-1 h-28 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" multiple value={fieldDraft.stageIds} onChange={(e) => setFieldDraft({ ...fieldDraft, stageIds: Array.from(e.currentTarget.selectedOptions).map((option) => option.value) })}>{persistedStages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select><span className="mt-1 block text-xs text-text-muted">Hold Ctrl or Cmd to select more than one stage.</span></label> : null}{(fieldDraft.dataType === "select" || fieldDraft.dataType === "multi_select") ? <label className="text-sm lg:col-span-4"><span className="font-medium text-text-primary">Choices</span><textarea className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" placeholder="One option per line" value={fieldDraft.options} onChange={(e) => setFieldDraft({ ...fieldDraft, options: e.target.value })} /></label> : null}<div className="lg:col-span-4"><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white" type="button" onClick={createField}>Add card field</button></div></div>{pipelineFields.length ? <div><h4 className="text-sm font-semibold text-text-primary">Fields already added</h4><div className="mt-2 grid gap-2 md:grid-cols-2">{pipelineFields.map((field) => { const stageIds = fieldVisibilityStages(field); return <div className="rounded-lg border border-surface-border p-3 text-sm" key={field.id}><div className="font-medium text-text-primary">{field.label}</div><div className="mt-1 text-xs text-text-muted">{fieldTypeOptions.find((option) => option.value === field.dataType)?.label ?? field.dataType} · {field.isRequired ? "Required" : "Optional"} · {stageIds.length ? `Only in ${stageIds.map((id) => stages.find((stage) => stage.id === id)?.name).filter(Boolean).join(", ")}` : "All stages"}</div></div>; })}</div></div> : null}</div>}</div></div></section></div></div>;
}

function StageEditorCard(props: { index: number; onRemove: () => void; onUpdate: (patch: Partial<StageRecord>) => void; stage: Partial<StageRecord> & { name: string } }) {
  const stage = props.stage;
  return <div className="rounded-xl border border-surface-border bg-surface-canvas p-4"><div className="mb-4 flex items-center justify-between"><div className="flex items-center gap-3"><div className="h-4 w-4 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} /><div><div className="text-sm font-semibold text-text-primary">Stage {props.index + 1}</div><div className="text-xs text-text-muted">{stage.type === "won" ? "Final successful outcome" : stage.type === "lost" ? "Final lost outcome" : stage.type === "archived" ? "Final archived outcome" : "Active lead step"}</div></div></div><button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-red-600 disabled:cursor-not-allowed disabled:opacity-40" disabled={stage.isProtected} type="button" onClick={props.onRemove}>{stage.isProtected ? "Protected" : "Remove"}</button></div><div className="grid gap-3 lg:grid-cols-5"><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Stage name</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={stage.name} onChange={(e) => props.onUpdate({ name: e.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Order in flow</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" type="number" value={stage.order ?? (props.index + 1) * 10} onChange={(e) => props.onUpdate({ order: Number(e.target.value) })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Stage color</span><input className="mt-1 h-10 w-full rounded-lg border border-surface-border bg-surface-panel" type="color" value={stage.color ?? "#94a3b8"} onChange={(e) => props.onUpdate({ color: e.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Closing probability</span><div className="mt-1 flex items-center rounded-lg border border-surface-border bg-surface-panel"><input className="w-full rounded-lg px-3 py-2" type="number" min={0} max={100} value={stage.probability ?? ""} onChange={(e) => props.onUpdate({ probability: Number(e.target.value) })} /><span className="pr-3 text-sm text-text-muted">%</span></div></label><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Stage type</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={stage.type ?? "open"} onChange={(e) => props.onUpdate({ type: e.target.value })} disabled={stage.isProtected}><option value="open">Open - lead is still active</option><option value="won">Won - lead was successfully closed</option><option value="lost">Lost - lead did not close</option><option value="archived">Archived - item was closed without loss</option></select></label></div></div>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function PipelineFormScreenV2(props: { fields: FieldDefinition[]; initial?: PipelineRecord; initialStages: Array<Partial<StageRecord> & { name: string }>; onCancel: () => void; onCreateField: () => Promise<void>; onSubmit: (payload: { color?: string; description?: string; icon?: string; isDefault?: boolean; name: string; stages: Array<Partial<StageRecord> & { name: string }> }) => Promise<void>; workspaceId: string }) {
  const [name, setName] = useState(props.initial?.name ?? "");
  const [description, setDescription] = useState(props.initial?.description ?? "");
  const [color, setColor] = useState(props.initial?.color ?? "#0f172a");
  const [icon, setIcon] = useState(props.initial?.icon ?? "");
  const [isDefault, setIsDefault] = useState(Boolean(props.initial?.isDefault));
  const [stages, setStages] = useState<Array<Partial<StageRecord> & { name: string }>>((props.initialStages.length ? props.initialStages : defaultStageDrafts()).map((stage, index) => ({ ...stage, order: stage.order ?? (index + 1) * 10 })));
  const [saving, setSaving] = useState(false);

  function setOrderedStages(next: Array<Partial<StageRecord> & { name: string }>) { setStages(next.map((stage, index) => ({ ...stage, order: (index + 1) * 10 }))); }
  function updateStage(index: number, patch: Partial<StageRecord>) { setStages(stages.map((stage, i) => i === index ? { ...stage, ...patch } : stage)); }
  function moveStage(index: number, direction: -1 | 1) { const nextIndex = index + direction; if (nextIndex < 0 || nextIndex >= stages.length) return; const next = [...stages]; const [stage] = next.splice(index, 1); if (!stage) return; next.splice(nextIndex, 0, stage); setOrderedStages(next); }
  async function savePipeline() { setSaving(true); await props.onSubmit({ color, description, icon, isDefault, name, stages }); setSaving(false); }

  return <div className="space-y-6 pb-24"><div className="flex items-start justify-between gap-4"><div><button className="mb-3 text-sm text-text-muted hover:text-text-primary" type="button" onClick={props.onCancel}>Back to pipelines</button><h2 className="text-2xl font-semibold tracking-tight">{props.initial ? "Edit Pipeline" : "Create Pipeline"}</h2><p className="mt-1 max-w-2xl text-sm text-text-muted">Configure the pipeline and reorder stages visually. Won and Lost can be moved, but their outcome behavior remains protected.</p></div><div className="flex shrink-0 gap-2"><button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm" type="button" onClick={props.onCancel}>Cancel</button><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving || !name.trim()} type="button" onClick={savePipeline}>{saving ? "Saving..." : "Save Pipeline"}</button></div></div><section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm"><h3 className="text-lg font-semibold">Basic pipeline information</h3><div className="mt-5 grid gap-4 lg:grid-cols-4"><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Pipeline name</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="Sales, Follow Up, Re-engagement" value={name} onChange={(event) => setName(event.target.value)} /></label><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Short description</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={description} onChange={(event) => setDescription(event.target.value)} /></label><label className="text-sm"><span className="font-medium text-text-primary">Pipeline color</span><input className="mt-1 h-10 w-full rounded-lg border border-surface-border" type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label><label className="text-sm"><span className="font-medium text-text-primary">Icon</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="Sales, $, CRM" value={icon} onChange={(event) => setIcon(event.target.value)} /></label><label className="flex items-center gap-3 rounded-lg border border-surface-border bg-surface-canvas px-4 py-3 text-sm lg:col-span-2"><input checked={isDefault} type="checkbox" onChange={(event) => setIsDefault(event.target.checked)} /><span><span className="block font-medium text-text-primary">Make this the default pipeline</span><span className="text-xs text-text-muted">Use this as the main pipeline for this workspace.</span></span></label></div></section><section className="rounded-panel border border-surface-border bg-surface-panel p-6 shadow-sm"><div className="flex items-start justify-between gap-4"><div><h3 className="text-lg font-semibold">Pipeline stages</h3><p className="mt-1 max-w-2xl text-sm text-text-muted">Use Up and Down to place every stage in the right order. Protected stages cannot be deleted, but they can be moved.</p></div><button className="rounded-lg border border-surface-border px-3 py-2 text-sm" type="button" onClick={() => setOrderedStages([...stages, { color: "#94a3b8", name: "New stage", probability: 10, type: "open" }])}>Add stage</button></div><div className="mt-5 space-y-3">{stages.map((stage, index) => <StageEditorCardV2 canMoveDown={index < stages.length - 1} canMoveUp={index > 0} index={index} key={stage.id ?? index} stage={stage} onMoveDown={() => moveStage(index, 1)} onMoveUp={() => moveStage(index, -1)} onRemove={() => setOrderedStages(stages.filter((_, i) => i !== index))} onUpdate={(patch) => updateStage(index, patch)} />)}</div></section></div>;
}

function StageEditorCardV2(props: { canMoveDown: boolean; canMoveUp: boolean; index: number; onMoveDown: () => void; onMoveUp: () => void; onRemove: () => void; onUpdate: (patch: Partial<StageRecord>) => void; stage: Partial<StageRecord> & { name: string } }) {
  const stage = props.stage;
  return <div className="rounded-xl border border-surface-border bg-surface-canvas p-4"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><div className="h-4 w-4 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} /><div><div className="text-sm font-semibold text-text-primary">Stage {props.index + 1}: {stage.name}</div><div className="text-xs text-text-muted">{stage.type === "won" ? "Final successful outcome" : stage.type === "lost" ? "Final lost outcome" : stage.type === "archived" ? "Final archived outcome" : "Active lead step"}</div></div></div><div className="flex flex-wrap gap-2"><button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-xs disabled:opacity-40" disabled={!props.canMoveUp} type="button" onClick={props.onMoveUp}>Up</button><button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-xs disabled:opacity-40" disabled={!props.canMoveDown} type="button" onClick={props.onMoveDown}>Down</button><button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-xs text-red-600 disabled:cursor-not-allowed disabled:opacity-40" disabled={stage.isProtected} type="button" onClick={props.onRemove}>{stage.isProtected ? "Protected" : "Remove"}</button></div></div><div className="grid gap-3 lg:grid-cols-5"><label className="text-sm lg:col-span-2"><span className="font-medium text-text-primary">Stage name</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={stage.name} onChange={(event) => props.onUpdate({ name: event.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Order</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" readOnly value={stage.order ?? (props.index + 1) * 10} /></label><label className="text-sm"><span className="font-medium text-text-primary">Color</span><input className="mt-1 h-10 w-full rounded-lg border border-surface-border bg-surface-panel" type="color" value={stage.color ?? "#94a3b8"} onChange={(event) => props.onUpdate({ color: event.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Probability</span><input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" max={100} min={0} type="number" value={stage.probability ?? 0} onChange={(event) => props.onUpdate({ probability: Number(event.target.value) })} /></label></div><div className="mt-3 grid gap-3 md:grid-cols-3"><label className="text-sm"><span className="font-medium text-text-primary">Type</span><select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2" value={stage.type ?? "open"} onChange={(event) => props.onUpdate({ type: event.target.value })} disabled={stage.isProtected}><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option><option value="archived">Archived</option></select></label></div></div>;
}

function PipelineImportModal(props: { draft: CsvImportDraft; fields: FieldDefinition[]; onClose: () => void; onImport: (csv: string) => void }) {
  const targets = [
    { key: "title", label: "Card title", required: true },
    { key: "stage", label: "Pipeline stage" },
    { key: "status", label: t("common.status") },
    { key: "value", label: t("common.value") },
    { key: "currency", label: t("common.currency") },
    { key: "source", label: t("common.source") },
    { key: "acquired_at", label: "Original acquisition date (ISO 8601)" },
    { key: "created_at", label: "Original card creation date (ISO 8601)" },
    { key: "updated_at", label: "Original update date (provenance)" },
    { key: "closed_at", label: "Original commercial closing date" },
    { key: "record_kind", label: "Record kind (opportunity/customer)" },
    { key: "description", label: t("common.description") },
    { key: "lost_reason", label: t("lead.lost_reason_label") },
    { key: "owner", label: t("common.owner") },
    { key: "contact_id", label: "Contact ID" },
    { key: "contact_name", label: "Contact full name" },
    { key: "contact_first_name", label: "Contact first name" },
    { key: "contact_last_name", label: "Contact last name" },
    { key: "contact_email", label: "Contact email" },
    { key: "contact_phone", label: "Contact phone" },
    { key: "contact_address", label: "Contact address" },
    { key: "contact_city", label: "Contact city" },
    { key: "contact_state", label: "Contact state" },
    { key: "contact_zip", label: "Contact ZIP/postal code" },
    { key: "contact_country", label: "Contact country" },
    { key: "organization_id", label: "Organization ID" },
    { key: "organization_name", label: "Organization name" },
    { key: "tags", label: t("common.tags") },
  ];
  const customTargets = props.fields.filter((field) => !field.isSystem).map((field) => ({ key: `custom:${field.key}`, label: `Field: ${field.label}` }));
  const allTargets = [...targets, ...customTargets];
  const [mapping, setMapping] = useState<Record<string, string>>(() => Object.fromEntries(allTargets.map((target) => [target.key, guessHeader(target.key, target.label, props.draft.headers)])));

  function handleImport() {
    if (!mapping.title) { alert(t("pipeline.import_map_title_required")); return; }
    props.onImport(mapCsvForPipelineImport(props.draft.csv, mapping, props.fields));
  }

  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50"><section className="flex h-[88vh] w-[90vw] flex-col overflow-hidden rounded-2xl bg-surface-panel shadow-2xl"><div className="flex items-start justify-between gap-4 border-b border-surface-border px-6 py-5"><div><h3 className="text-xl font-semibold text-text-primary">{t("pipeline.import_title")}</h3><p className="mt-1 text-sm text-text-muted">{t("pipeline.import_description")}</p></div><button className="rounded-lg border px-3 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button></div><div className="flex-1 overflow-y-auto p-6"><div className="grid gap-3 md:grid-cols-2">{allTargets.map((target) => <label className="rounded-lg border border-surface-border p-3 text-sm" key={target.key}><span className="font-medium text-text-primary">{target.label}{"required" in target && target.required ? " *" : ""}</span><select className="mt-2 w-full rounded-lg border border-surface-border px-3 py-2" value={mapping[target.key] ?? ""} onChange={(event) => setMapping({ ...mapping, [target.key]: event.target.value })}><option value="">{t("common.do_not_import")}</option>{props.draft.headers.map((header) => <option key={header} value={header}>{header}</option>)}</select></label>)}</div></div><div className="flex justify-end gap-2 border-t border-surface-border px-6 py-4"><button className="rounded-lg border px-4 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.cancel")}</button><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white" type="button" onClick={handleImport}>{t("pipeline.import_mapped")}</button></div></section></div>;
}

function StepBadge(props: { children: ReactNode }) { return <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-action text-sm font-semibold text-white">{props.children}</div>; }

const fieldTypeOptions = [
  { label: "Short text", value: "text" },
  { label: "Long text", value: "textarea" },
  { label: "Number", value: "number" },
  { label: "Currency", value: "currency" },
  { label: "Yes / No", value: "boolean" },
  { label: "Date", value: "date" },
  { label: "Date and time", value: "datetime" },
  { label: "Single choice", value: "select" },
  { label: "Multiple choices", value: "multi_select" },
  { label: "Email", value: "email" },
  { label: "Phone", value: "phone" },
  { label: "Website URL", value: "url" },
];

function defaultStageDrafts(): Array<Partial<StageRecord> & { name: string }> { return [{ name: "New", order: 10, type: "open", probability: 10 }, { name: "Contacted", order: 20, type: "open", probability: 30 }, { name: "Won", order: 90, type: "won", probability: 100 }, { name: "Lost", order: 100, type: "lost", probability: 0 }]; }

function fieldVisibilityPipelineId(field: FieldDefinition) { const rules = field.visibilityRules as Record<string, unknown> | undefined; return typeof rules?.pipelineId === "string" ? rules.pipelineId : null; }
function fieldVisibilityStages(field: FieldDefinition) { const rules = field.visibilityRules as Record<string, unknown> | undefined; return Array.isArray(rules?.stageIds) ? rules.stageIds.map(String) : []; }
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function isFieldVisibleForLead(field: FieldDefinition, lead: LeadDetail) { const pipelineId = fieldVisibilityPipelineId(field); const stageIds = fieldVisibilityStages(field); return (!pipelineId || pipelineId === lead.pipelineId) && (stageIds.length === 0 || stageIds.includes(lead.stageId)); }
function normalizeFieldKey(value: string) { return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9]/, "field_$&"); }

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function KanbanBoard(props: { draggedLead: string | null; leads: LeadRecord[]; onArchive: (id: string) => void; onDragStart: (id: string) => void; onDrop: (stageId: string, lostReason?: string) => void; onView: (id: string) => void; stageMap: Record<string, StageRecord>; stages: StageRecord[] }) {
  return (
    <div className="flex max-h-[calc(100vh-220px)] min-h-[360px] gap-4 overflow-x-auto pb-4">
      {props.stages.map((stage) => {
        const stageLeads = props.leads.filter((l) => l.stageId === stage.id);
        return (
          <div key={stage.id} className="flex max-h-full w-72 shrink-0 flex-col rounded-panel border border-surface-border bg-surface-panel shadow-sm" onDragOver={(e) => e.preventDefault()} onDrop={() => { if (props.draggedLead) props.onDrop(stage.id); }}>
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex items-center gap-2"><div className="h-3 w-3 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} /><span className="text-sm font-semibold">{stage.name}</span><span className="rounded-full bg-surface-panel-muted px-2 py-0.5 text-xs">{stageLeads.length}</span></div>
              {stage.isProtected ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-700">{stage.type === "won" ? t("stage.won_label") : stage.type === "archived" ? t("stage.archived_label") : t("stage.lost_label")}</span> : null}
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {stageLeads.length === 0 ? <div className="rounded-lg border border-dashed p-4 text-center text-xs text-text-subtle">{t("common.drop_leads_here")}</div> : null}
              {stageLeads.map((lead) => (
                <div key={lead.id} className="cursor-pointer rounded-lg border bg-surface-panel p-3 shadow-sm hover:shadow-md" draggable onClick={() => props.onView(lead.id)} onDragStart={() => props.onDragStart(lead.id)}>
                  <div className="flex items-start justify-between gap-2"><button className="text-left text-sm font-medium hover:underline" type="button" onClick={(event) => { event.stopPropagation(); props.onView(lead.id); }}>{lead.title}</button><span className="shrink-0 text-xs text-text-muted">{formatCurrency(lead)}</span></div>
                  {lead.primaryContact ? <div className="mt-1 text-xs text-text-muted">{displayName(lead.primaryContact)}{lead.primaryContact.email ? ` · ${lead.primaryContact.email}` : ""}</div> : null}
                  {lead.organization?.name ? <div className="text-xs text-text-muted">{lead.organization.name}</div> : null}
                  {lead.valueAmount ? <div className="mt-1 text-sm font-semibold text-emerald-700">{formatCurrency(lead)}</div> : null}
                  {lead.source ? <div className="mt-1 text-xs text-text-muted">{t("common.source")}: {lead.source}</div> : null}
                  <TagsInline tags={lead.tags} />
                  <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                    <span>{stage.name}</span>
                    <span>{shortId(lead.ownerMembershipId)}</span>
                  </div>
                  <div className="mt-2 flex gap-2 border-t pt-2">
                    <button className="text-xs text-text-muted hover:text-text-primary" type="button" onClick={(event) => { event.stopPropagation(); props.onView(lead.id); }}>{t("common.view")}</button>
                    <button className="text-xs text-red-600 hover:text-red-700" type="button" onClick={(event) => { event.stopPropagation(); props.onArchive(lead.id); }}>{t("common.archive")}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LegacyLeadListView(props: { leads: LeadRecord[]; onArchive: (id: string) => void; onSelectAll: (checked: boolean) => void; onToggleSelect: (id: string) => void; onView: (id: string) => void; selectedIds: string[]; stages: Record<string, StageRecord> }) {
  if (props.leads.length === 0) return <ListState title={t("common.no_leads_yet")} description={t("common.no_leads_description")} />;
  return <div className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm"><table className="w-full text-left text-sm"><thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr><th className="px-4 py-3"><input checked={props.selectedIds.length === props.leads.length && props.leads.length > 0} type="checkbox" onChange={(event) => props.onSelectAll(event.target.checked)} /></th><th className="px-4 py-3">{t("common.title")}</th><th className="px-4 py-3">{t("common.contact")}</th><th className="px-4 py-3">{t("common.organization")}</th><th className="px-4 py-3">Tags</th><th className="px-4 py-3">{t("common.stage")}</th><th className="px-4 py-3">{t("common.value")}</th><th className="px-4 py-3">{t("common.source")}</th><th className="px-4 py-3">{t("common.status")}</th><th className="px-4 py-3 text-right">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{props.leads.map((lead) => <tr key={lead.id} className="hover:bg-surface-canvas"><td className="px-4 py-3"><input checked={props.selectedIds.includes(lead.id)} type="checkbox" onChange={() => props.onToggleSelect(lead.id)} /></td><td className="px-4 py-3"><button className="font-medium hover:underline" type="button" onClick={() => props.onView(lead.id)}>{lead.title}</button></td><td className="px-4 py-3 text-text-muted">{lead.primaryContact ? displayName(lead.primaryContact) : "-"}</td><td className="px-4 py-3 text-text-muted">{lead.organization?.name ?? "-"}</td><td className="px-4 py-3"><TagsInline tags={lead.tags} /></td><td className="px-4 py-3">{props.stages[lead.stageId]?.name ?? "-"}</td><td className="px-4 py-3 text-text-muted">{formatCurrency(lead)}</td><td className="px-4 py-3 text-text-muted">{lead.source ?? "-"}</td><td className="px-4 py-3"><StatusBadge status={lead.status} /></td><td className="px-4 py-3 text-right"><RowActions onView={() => props.onView(lead.id)} onArchive={() => props.onArchive(lead.id)} /></td></tr>)}</tbody></table></div>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LeadListView(props: { leads: LeadRecord[]; onArchive: (id: string) => void; onSelectAll: (ids: string[], checked: boolean) => void; onToggleSelect: (id: string) => void; onView: (id: string) => void; selectedIds: string[]; stages: Record<string, StageRecord>; total: number }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => { setPage(1); }, [props.leads.length, pageSize]);
  if (props.leads.length === 0) return <ListState title={t("common.no_leads_yet")} description={t("common.no_leads_description")} />;
  const totalPages = Math.max(1, Math.ceil(props.leads.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageLeads = props.leads.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pageIds = pageLeads.map((lead) => lead.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => props.selectedIds.includes(id));
  return <div className="overflow-hidden rounded-panel border border-surface-border bg-surface-panel shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b bg-surface-canvas px-4 py-3 text-sm"><span className="text-text-muted">Showing {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, props.leads.length)} of {props.total} ({props.leads.length} loaded)</span><div className="flex items-center gap-2"><label className="text-xs text-text-muted">Rows</label><select className="rounded border border-surface-border bg-surface-panel px-2 py-1 text-xs" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>{[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select><button className="rounded border px-2 py-1 text-xs disabled:opacity-40" disabled={currentPage <= 1} type="button" onClick={() => setPage((value) => Math.max(1, value - 1))}>Prev</button><span className="text-xs text-text-muted">{currentPage}/{totalPages}</span><button className="rounded border px-2 py-1 text-xs disabled:opacity-40" disabled={currentPage >= totalPages} type="button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Next</button></div></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr><th className="px-4 py-3"><input checked={allPageSelected} type="checkbox" onChange={(event) => props.onSelectAll(pageIds, event.target.checked)} /></th><th className="px-4 py-3">{t("common.title")}</th><th className="px-4 py-3">{t("common.contact")}</th><th className="px-4 py-3">{t("common.organization")}</th><th className="px-4 py-3">Tags</th><th className="px-4 py-3">{t("common.stage")}</th><th className="px-4 py-3">{t("common.value")}</th><th className="px-4 py-3">{t("common.source")}</th><th className="px-4 py-3">{t("common.status")}</th><th className="px-4 py-3 text-right">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-surface-border">{pageLeads.map((lead) => <tr key={lead.id} className="hover:bg-surface-canvas"><td className="px-4 py-3"><input checked={props.selectedIds.includes(lead.id)} type="checkbox" onChange={() => props.onToggleSelect(lead.id)} /></td><td className="px-4 py-3"><button className="font-medium hover:underline" type="button" onClick={() => props.onView(lead.id)}>{lead.title}</button></td><td className="px-4 py-3 text-text-muted">{lead.primaryContact ? displayName(lead.primaryContact) : "-"}</td><td className="px-4 py-3 text-text-muted">{lead.organization?.name ?? "-"}</td><td className="px-4 py-3"><TagsInline tags={lead.tags} /></td><td className="px-4 py-3">{props.stages[lead.stageId]?.name ?? "-"}</td><td className="px-4 py-3 text-text-muted">{formatCurrency(lead)}</td><td className="px-4 py-3 text-text-muted">{lead.source ?? "-"}</td><td className="px-4 py-3"><StatusBadge status={lead.status} /></td><td className="px-4 py-3 text-right"><RowActions onView={() => props.onView(lead.id)} onArchive={() => props.onArchive(lead.id)} /></td></tr>)}</tbody></table></div></div>;
}

function LeadListViewV2(props: { canArchive: (lead: LeadRecord) => boolean; leads: LeadRecord[]; onArchive: (id: string) => void; onSelectAll: (ids: string[], checked: boolean) => void; onSort: (sortBy: LeadSortKey) => void; onToggleSelect: (id: string) => void; onView: (id: string) => void; selectedIds: string[]; sortBy: LeadSortKey; sortDirection: SortDirection; stages: Record<string, StageRecord> }) {
  if (props.leads.length === 0) return <ListState title={t("common.no_leads_yet")} description={t("common.no_leads_description")} />;
  const pageIds = props.leads.map((lead) => lead.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => props.selectedIds.includes(id));
  const sortMark = (key: LeadSortKey) => props.sortBy === key ? (props.sortDirection === "asc" ? " ↑" : " ↓") : "";
  const SortHeader = (headerProps: { align?: "left" | "right"; children: ReactNode; sortBy: LeadSortKey }) => (
    <th className={`px-4 py-3 ${headerProps.align === "right" ? "text-right" : ""}`}>
      <button className="font-semibold uppercase tracking-wide hover:text-text-primary" type="button" onClick={() => props.onSort(headerProps.sortBy)}>
        {headerProps.children}{sortMark(headerProps.sortBy)}
      </button>
    </th>
  );

  return (
    <div className="rounded-panel border border-surface-border bg-surface-panel shadow-sm">
      <div className="divide-y divide-surface-border md:hidden">
        {props.leads.map((lead) => (
          <article className="p-4" key={lead.id}>
            <div className="flex items-start gap-3">
              <input
                className="mt-1"
                checked={props.selectedIds.includes(lead.id)}
                type="checkbox"
                onChange={() => props.onToggleSelect(lead.id)}
              />
              <div className="min-w-0 flex-1">
                <button
                  className="block max-w-full truncate text-left font-semibold text-text-primary"
                  type="button"
                  onClick={() => props.onView(lead.id)}
                >
                  {lead.title}
                </button>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={lead.status} />
                  <span className="rounded-full bg-surface-panel-muted px-2 py-1 text-xs font-medium text-text-muted">
                    {props.stages[lead.stageId]?.name ?? "-"}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-sm text-text-muted">
                  <p className="truncate">{lead.primaryContact ? displayName(lead.primaryContact) : "-"}</p>
                  {lead.organization?.name ? <p className="truncate">{lead.organization.name}</p> : null}
                  <p className="font-medium text-text-primary">{formatCurrency(lead)}</p>
                  {lead.source ? <p className="truncate">{t("common.source")}: {lead.source}</p> : null}
                  {lead.updatedAt ? <p className="text-xs text-text-muted">Updated {new Date(lead.updatedAt).toLocaleDateString()}</p> : null}
                </div>
                <TagsInline tags={lead.tags} />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <RowActions canArchive={props.canArchive(lead)} onView={() => props.onView(lead.id)} onArchive={() => props.onArchive(lead.id)} />
            </div>
          </article>
        ))}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-surface-canvas text-xs uppercase tracking-wide text-text-muted">
            <tr>
              <th className="px-4 py-3">
                <input checked={allPageSelected} type="checkbox" onChange={(event) => props.onSelectAll(pageIds, event.target.checked)} />
              </th>
              <SortHeader sortBy="title">{t("common.title")}</SortHeader>
              <SortHeader sortBy="contact">{t("common.contact")}</SortHeader>
              <SortHeader sortBy="organization">{t("common.organization")}</SortHeader>
              <SortHeader sortBy="tags">Tags</SortHeader>
              <SortHeader sortBy="stage">{t("common.stage")}</SortHeader>
              <SortHeader sortBy="value">{t("common.value")}</SortHeader>
              <SortHeader sortBy="source">{t("common.source")}</SortHeader>
              <SortHeader sortBy="status">{t("common.status")}</SortHeader>
              <SortHeader sortBy="updatedAt">Updated</SortHeader>
              <th className="px-4 py-3 text-right">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {props.leads.map((lead) => (
              <tr key={lead.id} className="hover:bg-surface-canvas">
                <td className="px-4 py-3">
                  <input checked={props.selectedIds.includes(lead.id)} type="checkbox" onChange={() => props.onToggleSelect(lead.id)} />
                </td>
                <td className="px-4 py-3"><button className="font-medium hover:underline" type="button" onClick={() => props.onView(lead.id)}>{lead.title}</button></td>
                <td className="px-4 py-3 text-text-muted">{lead.primaryContact ? displayName(lead.primaryContact) : "-"}</td>
                <td className="px-4 py-3 text-text-muted">{lead.organization?.name ?? "-"}</td>
                <td className="px-4 py-3"><TagsInline tags={lead.tags} /></td>
                <td className="px-4 py-3">{props.stages[lead.stageId]?.name ?? "-"}</td>
                <td className="px-4 py-3 text-text-muted">{formatCurrency(lead)}</td>
                <td className="px-4 py-3 text-text-muted">{lead.source ?? "-"}</td>
                <td className="px-4 py-3"><StatusBadge status={lead.status} /></td>
                <td className="px-4 py-3 text-text-muted">{lead.updatedAt ? new Date(lead.updatedAt).toLocaleDateString() : "-"}</td>
                <td className="px-4 py-3 text-right"><RowActions canArchive={props.canArchive(lead)} onView={() => props.onView(lead.id)} onArchive={() => props.onArchive(lead.id)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LostReasonModal(props: { onCancel: () => void; onConfirm: (reason: string) => void; stageName: string }) {
  const [reason, setReason] = useState("");
  const trimmed = reason.trim();
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4"><section className="w-full max-w-lg rounded-[24px] bg-surface-panel p-6 shadow-2xl"><div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-red-500">{props.stageName}</p><h2 className="mt-2 text-xl font-semibold text-text-primary">{t("lead.lost_reason_modal_title")}</h2><p className="mt-2 text-sm text-text-muted">{t("lead.lost_reason_modal_description")}</p></div><label className="block text-sm"><span className="font-medium text-text-primary">{t("lead.lost_reason_label")}</span><textarea className="mt-1 min-h-28 w-full rounded-xl border border-surface-border px-3 py-2" autoFocus value={reason} onChange={(event) => setReason(event.target.value)} /></label><div className="mt-5 flex justify-end gap-2"><button className="rounded-xl border px-4 py-2 text-sm" type="button" onClick={props.onCancel}>{t("common.cancel")}</button><button className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={!trimmed} type="button" onClick={() => props.onConfirm(trimmed)}>{t("common.confirm_lost")}</button></div></section></div>;
}

/** Styled confirmation for closing opportunities as won — same pattern as the lost modal, without a reason field. */
function WonConfirmModal(props: { count: number; onCancel: () => void; onConfirm: () => void; stageName?: string }) {
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4"><section className="w-full max-w-lg rounded-[24px] bg-surface-panel p-6 shadow-2xl"><div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-500">{props.stageName || "WON"}</p><h2 className="mt-2 text-xl font-semibold text-text-primary">{t("lead.mark_as_won")}</h2><p className="mt-2 text-sm text-text-muted">{t("lead.won_modal_description")}{props.count > 1 ? ` (${props.count})` : ""}</p></div><div className="mt-5 flex justify-end gap-2"><button className="rounded-xl border px-4 py-2 text-sm" type="button" onClick={props.onCancel}>{t("common.cancel")}</button><button autoFocus className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" type="button" onClick={props.onConfirm}>{t("common.confirm_won")}</button></div></section></div>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LeadDetailDrawer(props: { fields: FieldDefinition[]; lead: LeadDetail; onClose: () => void; onEdit: () => void; onMove: (stageId: string, lostReason?: string) => void; stageMap: Record<string, StageRecord>; stages: StageRecord[]; workspaceId: string }) {
  const [moveStageId, setMoveStageId] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [movementLoading, setMovementLoading] = useState(false);

  async function handleMove() {
    if (!moveStageId) return;
    const stage = props.stageMap[moveStageId];
    if (!stage) return;
    if (stage.type === "lost" && !lostReason) { alert(t("lead.lost_reason_required")); return; }
    if (stage.type === "won" && !confirm(t("lead.mark_as_won"))) return;
    setMovementLoading(true);
    props.onMove(moveStageId, stage.type === "lost" ? lostReason : undefined);
  }

  const lead = props.lead;
  return <Drawer title={t("lead.detail")} onClose={props.onClose}><div className="space-y-6">
    <dl className="grid grid-cols-2 gap-3 text-sm"><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.title")}</dt><dd className="mt-1 font-medium">{lead.title}</dd></div><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.stage")}</dt><dd className="mt-1 font-medium"><StatusBadge status={lead.status} /> {props.stageMap[lead.stageId]?.name}</dd></div><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.value")}</dt><dd className="mt-1 font-medium">{formatCurrency(lead)}</dd></div><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.source")}</dt><dd className="mt-1 font-medium">{lead.source ?? "-"}</dd></div><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.owner")}</dt><dd className="mt-1 font-medium">{shortId(lead.ownerMembershipId)}</dd></div><div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("lead.created_by")}</dt><dd className="mt-1 font-medium">{lead.createdBy?.name ?? lead.createdBy?.email ?? "-"}</dd></div>{lead.lostReason ? <div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("lead.lost_reason_label")}</dt><dd className="mt-1 font-medium">{lead.lostReason}</dd></div> : null}</dl>
    {lead.description ? <div className="rounded-lg border border-surface-border p-3 text-sm"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.description")}</dt><dd className="mt-1">{lead.description}</dd></div> : null}
    {(lead.primaryContact || lead.organization) ? <section className="rounded-lg border border-surface-border p-4"><h3 className="text-sm font-semibold">{t("common.contacts")}</h3><div className="mt-3 space-y-2 text-sm">{lead.primaryContact ? <div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("lead.primary_contact")}</dt><dd className="mt-1 font-medium">{displayName(lead.primaryContact)}</dd><dd className="text-xs text-text-muted">{lead.primaryContact.email}{lead.primaryContact.phone ? ` · ${lead.primaryContact.phone}` : ""}</dd></div> : null}{lead.organization ? <div className="rounded-lg border border-surface-border p-3"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("lead.organization")}</dt><dd className="mt-1 font-medium">{lead.organization.name ?? "-"}</dd><dd className="text-xs text-text-muted">{lead.organization.primaryEmail}{lead.organization.domain ? ` · ${lead.organization.domain}` : ""}</dd></div> : null}</div></section> : null}
    {lead.tags && lead.tags.length > 0 ? <div className="rounded-lg border border-surface-border p-3 text-sm"><dt className="text-xs uppercase tracking-wide text-text-muted">{t("common.tags")}</dt><dd className="mt-2"><TagsInline tags={lead.tags} /></dd></div> : null}
    <CustomFieldSection fields={props.fields} values={lead.customFields} />
    <section className="rounded-lg border border-surface-border p-4"><h3 className="text-sm font-semibold">{t("lead.move")}</h3><div className="mt-3 flex items-center gap-2"><select className="rounded-lg border px-3 py-2 text-sm" value={moveStageId} onChange={(e) => setMoveStageId(e.target.value)}><option value="">{t("lead.select_stage")}</option>{props.stages.filter((s) => s.id !== lead.stageId).map((s) => <option key={s.id} value={s.id}>{s.name}{s.isProtected ? ` (${t(`stage.${s.type}_label`)})` : ""}</option>)}</select><button className="rounded-lg bg-action px-4 py-2 text-sm text-white" disabled={!moveStageId || movementLoading} type="button" onClick={handleMove}>{t("common.move")}</button></div>{props.stageMap[moveStageId]?.type === "lost" ? <input className="mt-2 w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("lead.lost_reason_required")} value={lostReason} onChange={(e) => setLostReason(e.target.value)} /> : null}</section>
    {lead.movements && lead.movements.length > 0 ? <section className="rounded-lg border border-surface-border p-4"><h3 className="text-sm font-semibold">{t("lead.movement_history")}</h3><div className="mt-2 space-y-2 text-sm">{lead.movements.slice(0, 20).map((m) => <div className="flex items-center gap-2" key={m.id}><span className="text-xs text-text-muted">{new Date(m.movedAt).toLocaleString()}</span><span className="text-xs">{m.fromStageId ? props.stageMap[m.fromStageId]?.name ?? "-" : "-"}</span><span className="text-xs">→</span><span className="text-xs">{m.toStageId ? props.stageMap[m.toStageId]?.name ?? "-" : "-"}</span></div>)}</div></section> : null}
    <div className="flex gap-2"><button className="rounded-lg border px-4 py-2 text-sm" type="button" onClick={props.onEdit}>{t("common.edit")}</button><FuturePlaceholders /></div>
  </div></Drawer>;
}

function LeadFormDrawer(props: { fields: FieldDefinition[]; lead?: LeadDetail; onClose: () => void; onSubmit: (payload: Record<string, unknown>, leadId?: string) => Promise<void>; pipelineId: string; stages: StageRecord[]; workspaceId: string }) {
  const lead = props.lead;
  const [tags, setTags] = useState<string[]>(lead?.tags ?? []);
  const [selectedStageId, setSelectedStageId] = useState(lead?.stageId ?? props.stages[0]?.id ?? "");
  const [contactSearch, setContactSearch] = useState("");
  const [contactResults, setContactResults] = useState<ContactSummary[]>([]);
  const [selectedContact, setSelectedContact] = useState<ContactSummary | null>(lead?.primaryContact ?? null);
  const [orgSearch, setOrgSearch] = useState("");
  const [orgResults, setOrgResults] = useState<OrganizationSummary[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<OrganizationSummary | null>(lead?.organization ?? null);
  const [showContactSearch, setShowContactSearch] = useState(false);
  const [showOrgSearch, setShowOrgSearch] = useState(false);
  const [creatingContact, setCreatingContact] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgDomain, setNewOrgDomain] = useState("");
  const [newOrgEmail, setNewOrgEmail] = useState("");
  const [newOrgPhone, setNewOrgPhone] = useState("");

  useEffect(() => {
    if (!contactSearch.trim()) { setContactResults([]); return; }
    const timer = setTimeout(async () => {
      const r = await fetchJson(`/contacts?type=person&search=${encodeURIComponent(contactSearch)}&limit=10`, { workspaceId: props.workspaceId });
      if (r.ok) { const d = await r.json(); setContactResults((d.contacts ?? []).map((c: { contact: ContactSummary }) => c.contact)); }
    }, 250);
    return () => clearTimeout(timer);
  }, [contactSearch, props.workspaceId]);

  useEffect(() => {
    if (!orgSearch.trim()) { setOrgResults([]); return; }
    const timer = setTimeout(async () => {
      const r = await fetchJson(`/organizations?search=${encodeURIComponent(orgSearch)}&limit=10`, { workspaceId: props.workspaceId });
      if (r.ok) { const d = await r.json(); setOrgResults(d.organizations ?? []); }
    }, 250);
    return () => clearTimeout(timer);
  }, [orgSearch, props.workspaceId]);

  async function handleCreateContact() {
    if (!newContactName.trim()) return;
    const body: Record<string, unknown> = { firstName: newContactName.trim(), type: "person" };
    if (newContactEmail.trim()) body.primaryEmail = newContactEmail.trim();
    if (newContactPhone.trim()) body.primaryPhone = newContactPhone.trim();
    const response = await fetchJson("/contacts", { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (!response.ok) return;
    const created = (await response.json()).contact;
    setSelectedContact(created);
    setCreatingContact(false);
    setNewContactName("");
    setNewContactEmail("");
    setNewContactPhone("");
  }

  async function handleCreateOrg() {
    if (!newOrgName.trim()) return;
    const body: Record<string, unknown> = { name: newOrgName.trim() };
    if (newOrgDomain.trim()) body.domain = newOrgDomain.trim();
    if (newOrgEmail.trim()) body.primaryEmail = newOrgEmail.trim();
    if (newOrgPhone.trim()) body.primaryPhone = newOrgPhone.trim();
    const response = await fetchJson("/organizations", { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (!response.ok) return;
    const created = (await response.json()).organization;
    setSelectedOrg(created);
    setCreatingOrg(false);
    setNewOrgName("");
    setNewOrgDomain("");
    setNewOrgEmail("");
    setNewOrgPhone("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = removeEmptyValues({
      contactLinks: selectedContact ? [{ contactId: selectedContact.id, role: "primary" }] : [],
      customFields: collectCustomFields(form, props.fields),
      description: stringValue(form, "description"),
      organizationId: selectedOrg?.id,
      pipelineId: props.pipelineId,
      primaryContactId: selectedContact?.id,
      source: stringValue(form, "source") || undefined,
      stageId: selectedStageId,
      tags,
      title: stringValue(form, "title"),
      valueAmount: stringValue(form, "valueAmount") || undefined,
      valueCurrency: stringValue(form, "valueCurrency") || "BRL",
    });
    await props.onSubmit(payload, lead?.id);
  }

  return <Drawer title={lead ? t("lead.edit") : t("lead.create")} onClose={props.onClose}><form className="space-y-5" onSubmit={handleSubmit}>
    <div className="grid grid-cols-2 gap-3">
      <Field name="title" label={`${t("common.title")} *`} defaultValue={lead?.title} required />
      <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.stage")} *</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={selectedStageId} onChange={(e) => setSelectedStageId(e.target.value)}>{props.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    </div>
    <Field label={t("common.description")} name="description" defaultValue={lead?.description} />
    <section className="rounded-lg border border-surface-border p-3">
      <h3 className="mb-2 text-sm font-semibold">{t("lead.primary_contact")}</h3>
      {selectedContact ? (
        <div className="mb-2 flex items-center justify-between rounded bg-surface-canvas px-3 py-2 text-sm">
          <span>{displayName(selectedContact) || selectedContact.email || selectedContact.id.slice(0, 8)}</span>
          <button className="text-xs text-red-600" type="button" onClick={() => { setSelectedContact(null); }}>{t("common.remove")}</button>
        </div>
      ) : null}
      {!selectedContact ? (
        <div>
          {creatingContact ? (
            <div className="space-y-2 rounded-lg border bg-surface-canvas p-3">
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.name")} value={newContactName} onChange={(e) => setNewContactName(e.target.value)} autoFocus />
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.email")} value={newContactEmail} onChange={(e) => setNewContactEmail(e.target.value)} />
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.phone")} value={newContactPhone} onChange={(e) => setNewContactPhone(e.target.value)} />
              <div className="flex gap-2">
                <button className="rounded bg-blue-600 px-3 py-1 text-xs text-white" type="button" onClick={handleCreateContact} disabled={!newContactName.trim()}>{t("common.save")}</button>
                <button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => { setCreatingContact(false); setNewContactName(""); setNewContactEmail(""); setNewContactPhone(""); }}>{t("common.cancel")}</button>
              </div>
            </div>
          ) : showContactSearch ? (
            <div className="relative">
              <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.search_contacts")} value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} autoFocus />
              <div className="mt-1 max-h-40 overflow-auto rounded-lg border bg-surface-panel shadow-sm">
                {contactResults.map((c) => (
                  <button className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas" key={c.id} type="button" onClick={() => { setSelectedContact(c); setContactSearch(""); setContactResults([]); setShowContactSearch(false); }}>
                    {displayName(c) || c.email || c.id.slice(0, 8)}
                  </button>
                ))}
                {contactSearch.trim() && !contactResults.some((ch) => displayName(ch).toLowerCase() === contactSearch.trim().toLowerCase()) ? (
                  <button className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-blue-600" type="button" onClick={() => { setNewContactName(contactSearch.trim()); setContactSearch(""); setShowContactSearch(false); setCreatingContact(true); }}>
                    + {t("common.create_contact")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <button className="rounded border px-3 py-1 text-xs text-blue-600" type="button" onClick={() => setShowContactSearch(true)}>
              + {t("common.search_contacts")}
            </button>
          )}
        </div>
      ) : null}
    </section>
    <section className="rounded-lg border border-surface-border p-3">
      <h3 className="mb-2 text-sm font-semibold">{t("lead.organization")}</h3>
      {selectedOrg ? (
        <div className="mb-2 flex items-center justify-between rounded bg-surface-canvas px-3 py-2 text-sm">
          <span>{selectedOrg.name ?? selectedOrg.primaryEmail ?? selectedOrg.id.slice(0, 8)}</span>
          <button className="text-xs text-red-600" type="button" onClick={() => { setSelectedOrg(null); }}>{t("common.remove")}</button>
        </div>
      ) : null}
      {!selectedOrg ? (
        <div>
          {creatingOrg ? (
            <div className="space-y-2 rounded-lg border bg-surface-canvas p-3">
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.name")} value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} autoFocus />
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder="Domain" value={newOrgDomain} onChange={(e) => setNewOrgDomain(e.target.value)} />
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.email")} value={newOrgEmail} onChange={(e) => setNewOrgEmail(e.target.value)} />
              <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.phone")} value={newOrgPhone} onChange={(e) => setNewOrgPhone(e.target.value)} />
              <div className="flex gap-2">
                <button className="rounded bg-blue-600 px-3 py-1 text-xs text-white" type="button" onClick={handleCreateOrg} disabled={!newOrgName.trim()}>{t("common.save")}</button>
                <button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => { setCreatingOrg(false); setNewOrgName(""); setNewOrgDomain(""); setNewOrgEmail(""); setNewOrgPhone(""); }}>{t("common.cancel")}</button>
              </div>
            </div>
          ) : showOrgSearch ? (
            <div className="relative">
              <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.search_organizations")} value={orgSearch} onChange={(e) => setOrgSearch(e.target.value)} autoFocus />
              <div className="mt-1 max-h-40 overflow-auto rounded-lg border bg-surface-panel shadow-sm">
                {orgResults.map((org) => (
                  <button className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas" key={org.id} type="button" onClick={() => { setSelectedOrg(org); setOrgSearch(""); setOrgResults([]); setShowOrgSearch(false); }}>
                    {org.name ?? org.primaryEmail ?? org.id.slice(0, 8)}
                  </button>
                ))}
                {orgSearch.trim() && !orgResults.some((o) => o.name === orgSearch.trim()) ? (
                  <button className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-blue-600" type="button" onClick={() => { setNewOrgName(orgSearch.trim()); setOrgSearch(""); setShowOrgSearch(false); setCreatingOrg(true); }}>
                    + {t("common.create_organization")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <button className="rounded border px-3 py-1 text-xs text-blue-600" type="button" onClick={() => setShowOrgSearch(true)}>
              + {t("common.search_organizations")}
            </button>
          )}
        </div>
      ) : null}
    </section>
    <div className="grid grid-cols-3 gap-3">
      <Field label={t("common.value")} name="valueAmount" defaultValue={lead?.valueAmount ?? ""} type="number" placeholder="0.00" />
      <label className="block text-sm"><span className="font-medium text-text-primary">Currency</span><Select className="mt-1" defaultValue={lead?.valueCurrency ?? "BRL"} name="valueCurrency"><option>BRL</option><option>USD</option><option>EUR</option></Select></label>
      <Field label={t("common.source")} name="source" defaultValue={lead?.source} placeholder="Website, referral..." />
    </div>
    <LeadTagsPicker tags={tags} workspaceId={props.workspaceId} onChange={setTags} />
    <CustomFieldInputs fields={props.fields} values={lead?.customFields} />
    <Button className="w-full" variant="primary" type="submit">{lead ? t("common.save") : t("lead.create")}</Button>
  </form></Drawer>;
}

function StageSettingsModal(props: { onClose: () => void; onDelete: (stageId: string) => Promise<void>; onSave: (payload: Record<string, unknown>, stageId?: string) => Promise<void>; stages: StageRecord[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  async function handleEditSubmit(stageId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await props.onSave(removeEmptyValues({ color: stringValue(form, "color") || undefined, name: stringValue(form, "name"), order: Number(stringValue(form, "order")) || undefined, probability: Number(stringValue(form, "probability")) || undefined }), stageId);
    setEditing(null);
  }

  return <LargeModal title={t("stage.settings")} onClose={props.onClose}><div className="space-y-6">
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) { void props.onSave({ name: newName.trim() }); setNewName(""); } }}><Input className="min-w-0 flex-1" placeholder={t("stage.name")} value={newName} onChange={(e) => setNewName(e.target.value)} /><Button variant="primary" type="submit">{t("stage.create")}</Button></form>
    <div className="space-y-3">{props.stages.map((stage) => editing === stage.id ? <form className="grid grid-cols-3 gap-2 rounded-lg border p-3" key={stage.id} onSubmit={(e) => void handleEditSubmit(stage.id, e)}><input className="rounded border px-2 py-1 text-sm" defaultValue={stage.name} name="name" /><input className="rounded border px-2 py-1 text-sm" defaultValue={stage.order} name="order" type="number" /><input className="rounded border px-2 py-1 text-sm" defaultValue={stage.color ?? ""} name="color" placeholder="#color" /><input className="rounded border px-2 py-1 text-sm" defaultValue={stage.probability ?? ""} name="probability" type="number" min="0" max="100" placeholder="%" /><div className="col-span-3 flex gap-2"><button className="rounded bg-action px-3 py-1 text-sm text-white" type="submit">{t("common.save")}</button><button className="rounded border px-3 py-1 text-sm" type="button" onClick={() => setEditing(null)}>{t("common.cancel")}</button></div></form> : <div className="flex items-center justify-between rounded-lg border p-3 text-sm" key={stage.id}><div><div className="flex items-center gap-2"><div className="h-3 w-3 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} /><span className="font-medium">{stage.name}</span><span className="text-xs text-text-muted">{t("stage.order")} {stage.order}</span>{stage.isProtected ? <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-700">{stage.type}</span> : null}</div><span className="mt-1 text-xs text-text-muted">key: {stage.key} · {t("stage.probability")}: {stage.probability ?? "-"}%</span></div><div className="flex gap-2"><button className="rounded border px-3 py-1 text-xs" disabled={stage.isProtected ? true : undefined} type="button" onClick={() => setEditing(stage.id)}>{t("common.edit")}</button><button className="rounded border px-3 py-1 text-xs text-red-600" disabled={stage.isProtected} type="button" onClick={() => void props.onDelete(stage.id)}>{t("common.remove")}</button></div></div>)}</div>
  </div></LargeModal>;
}

function LeadTagsPicker(props: { tags: string[]; workspaceId: string; onChange: (tags: string[]) => void }) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => { const t = setTimeout(() => { void loadTags(); }, 200); return () => clearTimeout(t); }, [query]);
  async function loadTags() {
    const response = await fetchJson(`/leads/tags${query ? `?search=${encodeURIComponent(query)}` : ""}`, { workspaceId: props.workspaceId });
    if (response.ok) setSuggestions(((await response.json()).tags ?? []).map((item: { tag: string }) => item.tag));
  }
  function addTag(tag: string) { const clean = tag.trim(); if (clean && !props.tags.includes(clean)) props.onChange([...props.tags, clean]); setQuery(""); }
  return <section className="text-sm"><h3 className="mb-1 font-medium text-text-primary">Tags</h3><div className="rounded-lg border border-surface-border p-2"><div className="mb-2 flex flex-wrap gap-1">{props.tags.map((tag) => <span className="inline-flex items-center gap-1 rounded-full bg-surface-panel-muted px-2 py-1 text-xs" key={tag}>{tag}<button className="text-text-subtle hover:text-red-600" type="button" onClick={() => props.onChange(props.tags.filter((t) => t !== tag))}>x</button></span>)}</div><input className="w-full px-1 py-1 outline-none" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(query); } }} placeholder="Search or create tag" />{query ? <div className="mt-2 space-y-1 border-t pt-2">{suggestions.filter((t) => !props.tags.includes(t)).slice(0, 6).map((tag) => <button className="block w-full rounded px-2 py-1 text-left hover:bg-surface-canvas" key={tag} type="button" onClick={() => addTag(tag)}>{tag}</button>)}{!suggestions.includes(query.trim()) ? <button className="block w-full rounded border border-dashed px-2 py-1 text-left font-medium" type="button" onClick={() => addTag(query)}>+ Create tag "{query.trim()}"</button> : null}</div> : null}</div></section>;
}

function TagsInline(props: { tags?: string[] }) {
  if (!props.tags || props.tags.length === 0) return null;
  return <div className="mt-1 flex flex-wrap gap-1">{props.tags.slice(0, 4).map((tag) => { const p = parseTag(tag); return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-white" key={tag} style={{ backgroundColor: p.color }}>{p.name}</span>; })}</div>;
}

/** Compact closed-card body: value, up to two tags (+overflow), source badge and owner initials. */
function LeadCardContent(props: { directory: CrmMember[]; lead: LeadRecord }) {
  const lead = props.lead;
  const owner = props.directory.find((member) => member.id === lead.ownerMembershipId);
  const ownerName = owner?.userName || owner?.userEmail || "";
  return (
    <>
      {lead.valueAmount ? <p className="text-[13px] font-semibold text-success">{formatCurrency(lead)}</p> : <p className="text-[13px] font-medium text-text-subtle">—</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <LeadCardTags tags={lead.tags} />
        {lead.source ? <span className="inline-flex max-w-[9rem] items-center truncate rounded-full border border-surface-border bg-surface-canvas px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-text-muted" title={lead.source}>{lead.source}</span> : null}
        {ownerName ? <span className="ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-panel-muted text-[9px] font-semibold text-text-muted" title={ownerName}>{initials(ownerName)}</span> : null}
      </div>
    </>
  );
}

function LeadCardTags(props: { tags?: string[] }) {
  const tags = props.tags ?? [];
  if (!tags.length) return null;
  const visible = tags.slice(0, 2);
  const rest = tags.length - visible.length;
  return (
    <>
      {visible.map((tag) => {
        const parsed = parseTag(tag);
        const color = parsed.color || "#64748b";
        return <span className="inline-flex max-w-[8.5rem] items-center truncate rounded-full px-2 py-0.5 text-[10px] font-semibold" key={tag} style={{ backgroundColor: color, color: chipTextColor(color) }}>{parsed.name}</span>;
      })}
      {rest > 0 ? <span className="rounded-full border border-surface-border px-1.5 py-0.5 text-[10px] font-medium text-text-muted">+{rest}</span> : null}
    </>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

function CustomFieldSection(props: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  const f = props.fields.filter((field) => !field.isSystem);
  if (f.length === 0) return null;
  return <section className="rounded-lg border border-surface-border p-4"><h3 className="mb-3 text-sm font-semibold">Custom fields</h3><dl className="grid grid-cols-2 gap-3 text-sm">{f.map((field) => <div className="rounded-lg border border-surface-border p-3" key={field.id}><dt className="text-xs uppercase tracking-wide text-text-muted">{field.label}</dt><dd className="mt-1 font-medium">{renderCustomValue(field, props.values?.[field.key])}</dd></div>)}</dl></section>;
}

function CustomFieldInputs(props: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  const f = props.fields.filter((field) => !field.isSystem);
  if (f.length === 0) return null;
  return <section><h3 className="mb-2 text-sm font-semibold">Custom fields</h3><div className="grid grid-cols-2 gap-3">{f.map((field) => <CustomFieldInput key={field.id} field={field} value={props.values?.[field.key]} />)}</div></section>;
}

function CustomFieldInput(props: { field: FieldDefinition; value: unknown }) {
  const name = `custom:${props.field.key}`;
  if (props.field.dataType === "boolean") return <label className="mt-6 flex items-center gap-2 text-sm"><input defaultChecked={props.value === true} name={name} type="checkbox" /> {props.field.label}</label>;
  if (props.field.dataType === "select") return <label className="block text-sm"><span className="font-medium text-text-primary">{props.field.label}</span><Select className="mt-1" defaultValue={String(props.value ?? "")} name={name}>{fieldOptions(props.field).map((opt) => <option key={opt} value={opt}>{opt}</option>)}</Select></label>;
  return <Field label={props.field.label} name={name} defaultValue={props.value == null ? "" : String(props.value)} type={props.field.dataType === "number" ? "number" : props.field.dataType === "date" ? "date" : "text"} />;
}

function StatusBadge(props: { status: string }) {
  const tones: Record<string, "danger" | "info" | "neutral" | "success"> = { archived: "neutral", lost: "danger", open: "info", won: "success" };
  return <Badge tone={tones[props.status] ?? "neutral"}>{props.status}</Badge>;
}

function Field(props: { defaultValue?: string | null; label: string; name: string; placeholder?: string; required?: boolean; type?: string }) {
  return <label className="block text-sm"><span className="font-medium text-text-primary">{props.label}</span><Input className="mt-1" defaultValue={props.defaultValue ?? ""} name={props.name} placeholder={props.placeholder} required={props.required} type={props.type ?? "text"} /></label>;
}

function Drawer(props: { children: ReactNode; onClose: () => void; title: string }) {
  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><aside className="h-full w-full max-w-3xl overflow-auto bg-surface-panel p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{props.title}</h2><Button size="sm" onClick={props.onClose}>{t("common.close")}</Button></div>{props.children}</aside></div>;
}

function LargeModal(props: { children: ReactNode; onClose: () => void; title: string }) {
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-6"><section className="flex h-[90vh] w-[90vw] flex-col overflow-hidden rounded-2xl bg-surface-panel shadow-2xl"><div className="flex items-center justify-between border-b px-8 py-5"><h2 className="text-xl font-semibold text-text-primary">{props.title}</h2><Button size="sm" onClick={props.onClose}>{t("common.close")}</Button></div><div className="flex-1 overflow-auto p-8">{props.children}</div></section></div>;
}

function RowActions(props: { canArchive?: boolean; onArchive: () => void; onView: () => void }) {
  return <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={props.onView}>{t("common.view")}</Button>{props.canArchive !== false ? <Button size="sm" variant="dangerSecondary" onClick={props.onArchive}>{t("common.delete")}</Button> : null}</div>;
}

function ListState(props: { description: string; title: string }) {
  return <EmptyState description={props.description} title={props.title} />;
}

function Banner(props: { children: ReactNode; tone?: "danger" }) {
  return <Alert tone={props.tone === "danger" ? "danger" : "success"}>{props.children}</Alert>;
}

function FuturePlaceholders() {
  return <div className="mt-6 grid grid-cols-3 gap-3 text-sm"><div className="rounded-lg border border-dashed p-3 text-text-muted">Activities placeholder</div><div className="rounded-lg border border-dashed p-3 text-text-muted">Timeline placeholder</div></div>;
}

const fieldTypes = ["text", "textarea", "number", "currency", "boolean", "date", "datetime", "select", "multi_select", "email", "phone", "url"];

function stringValue(form: FormData, key: string): string { return String(form.get(key) ?? "").trim(); }
function removeEmptyValues(input: Record<string, unknown>) { return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== "")); }
function collectCustomFields(form: FormData, fields: FieldDefinition[]): Record<string, unknown> { const v: Record<string, unknown> = {}; for (const f of fields) { const k = `custom:${f.key}`; if (f.dataType === "boolean") v[f.key] = form.get(k) === "on"; else { const val = stringValue(form, k); if (val) v[f.key] = f.dataType === "number" ? Number(val) : val; } } return v; }
function fieldOptions(field?: FieldDefinition | null) { return Array.isArray(field?.options) ? field.options.map(String) : []; }
function isSupportedField(field: FieldDefinition) { return fieldTypes.includes(field.dataType); }
function renderCustomValue(field: FieldDefinition, value: unknown) { if (field.dataType === "boolean") return value === true ? t("common.yes") : t("common.no"); if (field.dataType === "date" && typeof value === "string") return new Date(value).toLocaleDateString(); return String(value ?? "-"); }
function formatCurrency(lead: LeadRecord) { if (!lead.valueAmount) return "-"; try { return `${Number(lead.valueAmount).toLocaleString("pt-BR", { style: "currency", currency: lead.valueCurrency ?? "BRL" })}`; } catch { return `${lead.valueAmount} ${lead.valueCurrency ?? ""}`; } }
function shortId(id?: string | null) { return id ? id.slice(0, 8) : "-"; }
function downloadBlob(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url); }
function getApiErrorMessage(payload: unknown) { if (payload && typeof payload === "object") { const message = "message" in payload ? String((payload as { message?: unknown }).message) : undefined; if (message === "lost_reason_required") return t("lead.lost_reason_required"); if (message) return message; if ("error" in payload) return String((payload as { error?: unknown }).error); } return t("error.request_failed"); }

function getCsvHeaders(csv: string) { return parseCsvRows(csv)[0] ?? []; }

function mapCsvForPipelineImport(csv: string, mapping: Record<string, string>, fields: FieldDefinition[]) {
  const rows = parseCsvRows(csv);
  const headers = rows.shift() ?? [];
  const standardHeaders = ["title", "stage", "status", "value", "currency", "source", "acquired_at", "created_at", "updated_at", "closed_at", "record_kind", "description", "lost_reason", "owner", "contact_id", "contact_name", "contact_first_name", "contact_last_name", "contact_email", "contact_phone", "contact_address", "contact_city", "contact_state", "contact_zip", "contact_country", "organization_id", "organization_name", "tags", "custom_fields"];
  const headerIndex = Object.fromEntries(headers.map((header, index) => [header, index]));
  const customFields = fields.filter((field) => !field.isSystem);
  const outputRows = rows.filter((row) => row.some((cell) => cell.trim())).map((row) => {
    const custom: Record<string, unknown> = {};
    for (const field of customFields) {
      const source = mapping[`custom:${field.key}`];
      const value = source ? row[headerIndex[source] ?? -1]?.trim() : "";
      if (value) custom[field.key] = field.dataType === "number" || field.dataType === "currency" ? Number(value) : value;
    }
    return standardHeaders.map((target) => target === "custom_fields" ? JSON.stringify(custom) : getMappedValue(row, headerIndex, mapping[target]));
  });
  return [standardHeaders, ...outputRows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function getMappedValue(row: string[], headerIndex: Record<string, number>, source?: string) { return source ? row[headerIndex[source] ?? -1] ?? "" : ""; }
function guessHeader(key: string, label: string, headers: string[]) { const aliases: Record<string, string[]> = { contact_address: ["contact_address", "address", "street", "street_address", "service_address", "endereco"], contact_city: ["contact_city", "city", "cidade"], contact_country: ["contact_country", "country", "pais"], contact_email: ["contact_email", "email", "person_email", "client_email"], contact_first_name: ["contact_first_name", "first_name", "firstname", "nome"], contact_id: ["contact", "contact_id", "person_id"], contact_last_name: ["contact_last_name", "last_name", "lastname", "sobrenome"], contact_name: ["contact_name", "person", "person_name", "client", "client_name", "customer", "customer_name", "nome_cliente"], contact_phone: ["contact_phone", "phone", "telefone", "person_phone", "client_phone"], contact_state: ["contact_state", "state", "province", "estado"], contact_zip: ["contact_zip", "zip", "zip_code", "postal_code", "postcode", "cep"], currency: ["currency", "value_currency"], description: ["description", "notes"], lost_reason: ["lost_reason", "loss_reason"], organization_id: ["organization_id", "company_id"], organization_name: ["organization", "organization_name", "company", "company_name", "empresa"], owner: ["owner", "owner_id", "owner_membership_id"], source: ["source", "origin"], stage: ["stage", "column", "pipeline_stage"], status: ["status", "lead_status"], tags: ["tags", "tag"], title: ["title", "card_title", "name", "lead", "opportunity", "deal", "job", "project"], value: ["value", "amount", "deal_value", "value_amount"] }; const customKey = key.replace(/^custom:/, ""); const normalized = headers.map((header) => ({ header, value: normalizeCsvKey(header) })); const candidates = [customKey, `custom:${customKey}`, `custom_${customKey}`, label, ...(aliases[key] ?? [])].map(normalizeCsvKey); return normalized.find((item) => candidates.includes(item.value))?.header ?? ""; }
function normalizeCsvKey(value: string) { return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
function escapeCsvCell(value: unknown) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
function parseCsvRows(input: string): string[][] { const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false; for (let index = 0; index < input.length; index += 1) { const char = input[index]; const next = input[index + 1]; if (char === '"' && quoted && next === '"') { cell += '"'; index += 1; continue; } if (char === '"') { quoted = !quoted; continue; } if (char === "," && !quoted) { row.push(cell); cell = ""; continue; } if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && next === "\n") index += 1; row.push(cell); rows.push(row); row = []; cell = ""; continue; } cell += char; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; }
