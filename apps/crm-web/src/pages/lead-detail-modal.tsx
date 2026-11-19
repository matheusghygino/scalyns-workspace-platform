import { displayName, fetchJson, parseTag, t } from "@scalyns/sdk";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { AttachmentPanel } from "../components/attachment-panel";
import { CRM_NAVIGATION_EVENT, openCrmRecord } from "../navigation-events";
import { AiLeadPanel } from "./ai/ai-lead-panel";
import { LeadServiceHistory } from "./lead-service-history";

interface LinkedActivity { dueAt?: string | null; id: string; leadId?: string | null; status: string; title: string; type: string }

interface ContactSummary { email?: string | null; firstName?: string | null; fullName?: string | null; id: string; lastName?: string | null; phone?: string | null }
interface ContactRecord { firstName?: string | null; fullName?: string | null; id?: string; lastName?: string | null; organizationId?: string | null; primaryEmail?: string | null; primaryPhone?: string | null }
interface OrganizationSummary { customFields?: Record<string, unknown>; domain?: string | null; emails?: EmailRow[]; id: string; name?: string | null; phones?: PhoneRow[]; primaryEmail?: string | null; primaryPhone?: string | null }
interface EmailRow { email: string; isPrimary?: boolean; label?: string | null }
interface PhoneRow { isPrimary?: boolean; label?: string | null; phone: string }
interface StageRecord { color?: string | null; id: string; isProtected?: boolean; key: string; name: string; order: number; probability?: number | null; type: string }
interface FieldDefinition { dataType: string; description?: string | null; id: string; isRequired?: boolean; isSystem?: boolean; key: string; label: string; options?: unknown; order?: number; visibilityRules?: Record<string, unknown> }
interface PipelineTagOption { color: string; id: string; name: string; tag: string }
interface LeadSourceOption { id: string; name: string }
interface LeadNote { body: string; createdAt?: string; id: string; updatedAt?: string }
interface LeadDetail {
  scheduledAt?: string | null; scheduledSource?: string | null; firstServiceAt?: string | null; lastServiceAt?: string | null; nextServiceAt?: string | null; completedServiceCount?: number; recordKind?: string; originOpportunityId?: string | null;
  closedAt?: string | null; createdAt?: string; customFields?: Record<string, unknown>; description?: string | null; id: string;
  lostReason?: string | null; organization?: OrganizationSummary | null; organizationId?: string | null; ownerMembershipId?: string | null;
  pipelineId: string; primaryContact?: ContactSummary | null; primaryContactId?: string | null; source?: string | null; stageId: string;
  status: string; tags?: string[]; title: string; updatedAt?: string; valueAmount?: string | null; valueCurrency?: string;
  createdBy?: { name?: string | null; email?: string | null } | null;
  contactLinks?: Array<{ contactId: string; role: string }>; movements?: Array<{ id: string; fromStageId?: string | null; toStageId?: string | null; fromStatus?: string | null; toStatus?: string | null; movedAt: string }>;
  notes?: LeadNote[];
}

interface Props {
  fields: FieldDefinition[];
  lead: LeadDetail;
  onArchive: (id: string) => void;
  onClose: () => void;
  onFieldCreated: () => Promise<void>;
  onAiApplied?: () => Promise<void>;
  onMove: (stageId: string, lostReason?: string) => Promise<void>;
  onUpdate: (payload: Record<string, unknown>) => Promise<void>;
  stageMap: Record<string, StageRecord>;
  stages: StageRecord[];
  workspaceId: string;
}

export function LeadDetailModal(props: Props) {
  const [movementLoading, setMovementLoading] = useState(false);
  const [contactDetail, setContactDetail] = useState<ContactDetail | null>(null);
  const [orgDetail, setOrgDetail] = useState<OrganizationRecord | null>(null);
  const [orgExpanded, setOrgExpanded] = useState(false);
  const [tags, setTags] = useState<string[]>(props.lead.tags ?? []);
  const [tagQuery, setTagQuery] = useState("");
  const [tagSuggestions, setTagSuggestions] = useState<PipelineTagOption[]>([]);
  const [sourceOptions, setSourceOptions] = useState<LeadSourceOption[]>([]);
  const [editingSource, setEditingSource] = useState<LeadSourceOption | null>(null);
  const [tagListOpen, setTagListOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<PipelineTagOption | null>(null);
  const [tagColor, setTagColor] = useState("#3b82f6");
  const [showTagColorPicker, setShowTagColorPicker] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [managingFields, setManagingFields] = useState(false);
  const [savingLeadFields, setSavingLeadFields] = useState(false);
  const [notes, setNotes] = useState<LeadNote[]>(props.lead.notes ?? []);
  const [linkedActivities, setLinkedActivities] = useState<LinkedActivity[]>([]);
  const [savingNote, setSavingNote] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [leadDraft, setLeadDraft] = useState({ description: props.lead.description ?? "", source: props.lead.source ?? "", valueAmount: props.lead.valueAmount ?? "", valueCurrency: props.lead.valueCurrency ?? "BRL", scheduledAt: localSchedule(props.lead.scheduledAt) });
  const [customDraft, setCustomDraft] = useState<Record<string, unknown>>(props.lead.customFields ?? {});
  const [creatingField, setCreatingField] = useState(false);
  const [fieldDraft, setFieldDraft] = useState({ dataType: "text", label: "", options: "", stageIds: [] as string[], visibility: "current" });
  const [fieldEdits, setFieldEdits] = useState<Record<string, { dataType: string; label: string; options: string; stageIds: string[]; visibility: string }>>({});
  const overlayRef = useRef<HTMLDivElement>(null);
  const presetColors = ["#ef4444", "#f59e0b", "#3b82f6", "#10b981", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#84cc16"];

  const lead = props.lead;

  useEffect(() => {
    setTags(lead.tags ?? []);
    setLeadDraft({ description: lead.description ?? "", source: lead.source ?? "", valueAmount: lead.valueAmount ?? "", valueCurrency: lead.valueCurrency ?? "BRL", scheduledAt: localSchedule(lead.scheduledAt) });
    setCustomDraft(lead.customFields ?? {});
    setNotes(lead.notes ?? []);
  }, [lead.id, lead.tags]);

  useEffect(() => {
    let active = true;
    setLinkedActivities([]);
    void fetchJson(`/leads/${lead.id}/activities`, { workspaceId: props.workspaceId }).then(async (response) => {
      if (!active || !response.ok) return;
      const payload = await response.json() as { activities?: LinkedActivity[] };
      if (active) setLinkedActivities(payload.activities ?? []);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [lead.id, props.workspaceId]);

  function openCreateActivity() {
    const url = new URL(window.location.href);
    url.searchParams.set("page", "activities");
    url.searchParams.set("leadId", lead.id);
    url.searchParams.set("createActivity", "1");
    window.history.pushState(null, "", url);
    window.dispatchEvent(new CustomEvent(CRM_NAVIGATION_EVENT, { detail: { href: url.href } }));
  }

  useEffect(() => {
    let active = true;
    void loadSources().then((sources) => { if (active && sources) setSourceOptions(sources); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.workspaceId]);

  async function loadSources(): Promise<LeadSourceOption[] | null> {
    const response = await fetchJson("/leads/sources", { workspaceId: props.workspaceId }).catch(() => null);
    if (!response?.ok) return null;
    return (await response.json()).sources ?? [];
  }

  function mergeSourceOption(current: LeadSourceOption[], source: LeadSourceOption) {
    const without = current.filter((item) => item.id !== source.id && item.name.toLowerCase() !== source.name.toLowerCase());
    return [...without, source].sort((a, b) => a.name.localeCompare(b.name));
  }

  async function createSource(raw: string): Promise<LeadSourceOption | null> {
    const name = raw.trim();
    if (!name) return null;
    const response = await fetchJson("/leads/sources", { body: { name }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (!response.ok) return null;
    const created = (await response.json()).source as LeadSourceOption;
    setSourceOptions((current) => mergeSourceOption(current, created));
    return created;
  }

  async function createAndSelectSource(raw: string) {
    const created = await createSource(raw);
    if (created) setLeadDraft((draft) => ({ ...draft, source: created.name }));
  }

  async function saveSourceEdit(option: LeadSourceOption, name: string) {
    const clean = name.trim();
    if (!clean) return;
    const response = await fetchJson(`/leads/sources/${option.id}`, { body: { name: clean }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    if (!response.ok) return;
    const updated = (await response.json()).source as LeadSourceOption;
    setSourceOptions((current) => mergeSourceOption(current.filter((item) => item.id !== option.id), updated));
    setLeadDraft((draft) => ({ ...draft, source: draft.source === option.name ? updated.name : draft.source }));
    setEditingSource(null);
  }

  async function deleteSource(option: LeadSourceOption) {
    if (!confirm(`${t("lead.source_confirm_delete")} "${option.name}"?`)) return;
    const response = await fetchJson(`/leads/sources/${option.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) return;
    setSourceOptions((current) => current.filter((item) => item.id !== option.id));
  }

  useEffect(() => {
    if (!tagListOpen && !tagQuery.trim()) { setTagSuggestions([]); return; }
    const timer = setTimeout(async () => {
      const query = tagQuery.trim() ? `?search=${encodeURIComponent(tagQuery)}` : "";
      const response = await fetchJson(`/leads/tags${query}`, { workspaceId: props.workspaceId });
      if (response.ok) setTagSuggestions((await response.json()).tags ?? []);
    }, 200);
    return () => clearTimeout(timer);
  }, [tagListOpen, tagQuery, props.workspaceId]);

  useEffect(() => {
    setContactDetail(null);
    setOrgDetail(null);
    if (lead.primaryContactId) {
      fetchJson(`/contacts/${lead.primaryContactId}`, { workspaceId: props.workspaceId })
        .then(async (r) => { if (r.ok) setContactDetail((await r.json()).contact); })
        .catch(() => {});
    }
  }, [lead.primaryContactId, props.workspaceId]);

  const linkedOrganization = lead.organization ?? contactDetail?.organization ?? null;
  const linkedOrganizationId = lead.organizationId ?? contactDetail?.contact?.organizationId ?? linkedOrganization?.id ?? null;

  useEffect(() => {
    setOrgDetail(null);
    if (linkedOrganizationId) {
      fetchJson(`/organizations/${linkedOrganizationId}`, { workspaceId: props.workspaceId })
        .then(async (r) => { if (r.ok) setOrgDetail((await r.json()).organization); })
        .catch(() => {});
    }
  }, [linkedOrganizationId, props.workspaceId]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) { if (e.key === "Escape") props.onClose(); }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [props.onClose]);

  const currentStage = props.stageMap[lead.stageId];
  const sortedStages = [...props.stages].sort((a, b) => a.order - b.order);
  const currentStageIndex = sortedStages.findIndex((s) => s.id === lead.stageId);
  const nextStage = currentStageIndex < sortedStages.length - 1 ? sortedStages[currentStageIndex + 1] : null;
  const prevStage = currentStageIndex > 0 ? sortedStages[currentStageIndex - 1] : null;
  const visibleFields = props.fields.filter((field) => isFieldVisibleForStage(field, lead.pipelineId, lead.stageId));
  const primaryContact = lead.primaryContact ?? contactSummaryFromDetail(contactDetail);

  async function handleMove(stageId: string) {
    if (movementLoading) return;
    const stage = props.stageMap[stageId];
    if (!stage) return;
    if (stage.type === "won" && !confirm(t("lead.mark_as_won"))) return;
    setMovementLoading(true);
    await props.onMove(stageId);
    setMovementLoading(false);
  }

  function handleOverlayClick(e: React.MouseEvent) { if (e.target === overlayRef.current) props.onClose(); }

  function addTag(raw: string, color?: string) {
    const clean = raw.trim();
    if (!clean) return;
    const tag = color && color !== "#94a3b8" ? `${clean}::${color}` : clean;
    if (!tags.includes(tag)) setTags([...tags, tag]);
    setTagQuery("");
  }

  async function createAndAddTag(raw: string, color: string) {
    const clean = raw.trim();
    if (!clean) return;
    const response = await fetchJson("/leads/tags", { body: { name: clean, color }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (response.ok) {
      const payload = await response.json();
      addTag(payload.tag?.tag ?? `${clean}::${color}`);
      return;
    }
    addTag(clean, color);
  }

  async function savePipelineTagEdit(option: PipelineTagOption, input: { color: string; name: string }) {
    const name = input.name.trim();
    if (!name) return;
    const color = input.color;
    const response = await fetchJson(`/leads/tags/${option.id}`, { body: { name: name.trim(), color }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    if (!response.ok) return;
    const updated = (await response.json()).tag as PipelineTagOption;
    setTagSuggestions(tagSuggestions.map((item) => item.id === option.id ? updated : item));
    const next = tags.map((tag) => parseTag(tag).name === option.name ? updated.tag : tag);
    setTags(next);
    setEditingTag(null);
    await saveTags(next);
  }

  async function deletePipelineTag(option: PipelineTagOption) {
    if (!confirm(`Delete pipeline tag "${option.name}"? Existing cards keep their current tag until removed.`)) return;
    const response = await fetchJson(`/leads/tags/${option.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (response.ok) setTagSuggestions(tagSuggestions.filter((item) => item.id !== option.id));
  }

  async function saveTags(nextTags = tags) {
    setSavingTags(true);
    await props.onUpdate({ tags: nextTags });
    setSavingTags(false);
  }

  async function saveLeadFields() {
    setSavingLeadFields(true);
    const savedSource = leadDraft.source.trim();
    if (savedSource && !sourceOptions.some((item) => item.name.toLowerCase() === savedSource.toLowerCase())) {
      await createSource(savedSource);
    }
    await props.onUpdate({ customFields: customDraft, description: leadDraft.description.trim() || undefined, source: savedSource || undefined, valueAmount: leadDraft.valueAmount.trim() || undefined, valueCurrency: leadDraft.valueCurrency, ...(lead.scheduledSource !== "jobber" ? { scheduledAt: leadDraft.scheduledAt ? new Date(leadDraft.scheduledAt).toISOString() : null } : {}) });
    setSavingLeadFields(false);
  }

  async function createCustomField() {
    const key = normalizeFieldKey(fieldDraft.label);
    if (!fieldDraft.label.trim() || !key) return;
    const options = fieldDraft.options.split("\n").flatMap((line) => line.split(",")).map((option) => option.trim()).filter(Boolean);
    const needsOptions = fieldDraft.dataType === "select" || fieldDraft.dataType === "multi_select";
    if (needsOptions && options.length === 0) return;
    const stageIds = fieldDraft.visibility === "all" ? [] : fieldDraft.visibility === "current" ? [lead.stageId] : fieldDraft.stageIds;
    const response = await fetchJson("/fields", { body: { dataType: fieldDraft.dataType, entityType: "lead", key, label: fieldDraft.label.trim(), options: needsOptions ? options : undefined, visibilityRules: { pipelineId: lead.pipelineId, stageIds } }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (!response.ok) return;
    setFieldDraft({ dataType: "text", label: "", options: "", stageIds: [], visibility: "current" });
    setCreatingField(false);
    await props.onFieldCreated();
  }

  function editDraftFor(field: FieldDefinition) {
    const existing = fieldEdits[field.id];
    if (existing) return existing;
    const stageIds = fieldVisibilityStages(field);
    return { dataType: field.dataType, label: field.label, options: fieldOptions(field).join("\n"), stageIds, visibility: stageIds.length ? "selected" : "all" };
  }

  function updateFieldDraft(field: FieldDefinition, patch: Partial<{ dataType: string; label: string; options: string; stageIds: string[]; visibility: string }>) {
    setFieldEdits({ ...fieldEdits, [field.id]: { ...editDraftFor(field), ...patch } });
  }

  async function saveFieldDefinition(field: FieldDefinition) {
    const draft = editDraftFor(field);
    const needsOptions = draft.dataType === "select" || draft.dataType === "multi_select";
    const options = draft.options.split("\n").flatMap((line) => line.split(",")).map((option) => option.trim()).filter(Boolean);
    if (!draft.label.trim() || (needsOptions && options.length === 0)) return;
    const response = await fetchJson(`/fields/${field.id}`, { body: { dataType: draft.dataType, label: draft.label.trim(), options: needsOptions ? options : undefined, visibilityRules: { pipelineId: lead.pipelineId, stageIds: draft.visibility === "selected" ? draft.stageIds : [] } }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    if (!response.ok) return;
    await props.onFieldCreated();
  }

  async function deleteFieldDefinition(field: FieldDefinition) {
    if (!confirm(`Delete field "${field.label}"? Existing values will stop appearing on cards.`)) return;
    const response = await fetchJson(`/fields/${field.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) return;
    await props.onFieldCreated();
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = String(form.get("body") ?? "").trim();
    if (!body) return;
    setSavingNote(true);
    const response = await fetchJson(`/leads/${lead.id}/notes`, { body: { body }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    setSavingNote(false);
    if (!response.ok) return;
    const payload = await response.json();
    setNotes([payload.note, ...notes]);
    event.currentTarget.reset();
  }

  async function saveNote(note: LeadNote, body: string) {
    const clean = body.trim();
    if (!clean) return;
    setSavingNote(true);
    const response = await fetchJson(`/lead-notes/${note.id}`, { body: { body: clean }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSavingNote(false);
    if (!response.ok) return;
    const payload = await response.json();
    setNotes(notes.map((item) => item.id === note.id ? payload.note : item));
    setEditingNoteId(null);
  }

  async function deleteNote(note: LeadNote) {
    if (!confirm(t("lead.note_confirm_delete"))) return;
    const previous = notes;
    setNotes(notes.filter((item) => item.id !== note.id));
    const response = await fetchJson(`/lead-notes/${note.id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
    if (!response.ok) setNotes(previous);
  }

  return (
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40" onClick={handleOverlayClick}>
      <div className="flex h-[90vh] w-[92vw] overflow-hidden rounded-2xl bg-surface-panel shadow-2xl">
        {/* Left column - Contact/Org */}
        <div className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-surface-border bg-surface-canvas">
          <div className="sticky top-0 border-b bg-surface-panel px-5 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text-primary">{t("lead.primary_contact")}</h2>
              <button className="rounded-lg border px-3 py-1 text-xs text-text-muted hover:bg-surface-canvas" type="button" onClick={props.onClose}>ESC</button>
            </div>
          </div>
          <div className="flex-1 space-y-4 p-5">
            {primaryContact ? (
              <ContactCard contact={primaryContact} detail={contactDetail} workspaceId={props.workspaceId} onUpdated={setContactDetail} />
            ) : lead.primaryContactId ? (
              <p className="text-sm text-text-muted">{t("common.loading")}</p>
            ) : (
              <EmptyContactCard workspaceId={props.workspaceId} onCreated={async (detail) => { setContactDetail(detail); const id = detail.contact?.id; if (id) await props.onUpdate({ contactLinks: [{ contactId: id, role: "primary" }], primaryContactId: id }); }} />
            )}

            {linkedOrganization ? (
              <OrgCard detail={orgDetail} expanded={orgExpanded} org={linkedOrganization} workspaceId={props.workspaceId} onToggle={() => setOrgExpanded(!orgExpanded)} onUpdated={setOrgDetail} />
            ) : linkedOrganizationId ? (
              <p className="text-sm text-text-muted">{t("common.loading")}</p>
            ) : (
              <EmptyOrgCard workspaceId={props.workspaceId} onCreated={async (organization) => { setOrgDetail(organization); if (organization.id) await props.onUpdate({ organizationId: organization.id }); }} />
            )}

            {/* Quick actions */}
            {(primaryContact || linkedOrganization) ? (
              <section>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">Quick Actions</h4>
                <div className="flex flex-wrap gap-2">
                  {primaryContactPhone(primaryContact, contactDetail) ? (
                    <>
                      <QuickActionButton icon={<PhoneIcon />} label={t("common.phone")} onClick={() => window.open(`tel:${primaryContactPhone(primaryContact, contactDetail)}`)} />
                      <QuickActionButton icon={<MessageIcon />} label="WhatsApp" onClick={() => window.open(`https://wa.me/${primaryContactPhone(primaryContact, contactDetail)!.replace(/[^0-9]/g, "")}`)} />
                      <QuickActionButton icon={<CopyIcon />} label="Copy" onClick={() => navigator.clipboard.writeText(primaryContactPhone(primaryContact, contactDetail)!)} />
                    </>
                  ) : null}
                  {primaryContactEmail(primaryContact, contactDetail) ? (
                    <>
                      <QuickActionButton icon={<MailIcon />} label={t("common.email")} onClick={() => window.open(`mailto:${primaryContactEmail(primaryContact, contactDetail)}`)} />
                      <QuickActionButton icon={<CopyIcon />} label="Copy" onClick={() => navigator.clipboard.writeText(primaryContactEmail(primaryContact, contactDetail)!)} />
                    </>
                  ) : null}
                  {linkedOrganization?.domain ? (
                    <QuickActionButton icon={<GlobeIcon />} label="Website" onClick={() => window.open(`https://${linkedOrganization.domain}`)} />
                  ) : null}
                </div>
              </section>
            ) : null}

          </div>
        </div>

        {/* Center column - Main content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {/* Header */}
          <div className="sticky top-0 z-10 border-b bg-surface-panel px-8 py-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <h1 className="truncate text-xl font-semibold text-text-primary">{lead.title}</h1>
                  <StatusBadge status={lead.status} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-muted">
                  {lead.organization?.name ? <span>{lead.organization.name}</span> : null}
                  <span>{currentStage?.name ?? "-"}</span>
                  {lead.valueAmount ? <span className="font-semibold text-emerald-700">{formatCurrency(lead)}</span> : null}
                  {currentStage?.probability != null ? <span>{currentStage.probability}%</span> : null}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button className="rounded-lg border px-3 py-1.5 text-sm text-red-600 hover:bg-red-50" type="button" onClick={() => { if (confirm(t("lead.confirm_archive"))) props.onArchive(lead.id); }}>{t("common.archive")}</button>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-6 p-8">
            <section className="rounded-xl border border-surface-border bg-surface-panel p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div><h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Lead fields</h3><p className="mt-1 text-xs text-text-muted">Fill these fields as the card moves through the pipeline.</p></div>
                <button className="rounded border px-3 py-1 text-xs text-text-muted" type="button" onClick={() => setManagingFields(true)}>Edit fields</button>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.value")}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" placeholder="0.00" type="number" value={leadDraft.valueAmount} onChange={(e) => setLeadDraft({ ...leadDraft, valueAmount: e.target.value })} /></label>
                  <label className="block text-sm"><span className="font-medium text-text-primary">Currency</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={leadDraft.valueCurrency} onChange={(e) => setLeadDraft({ ...leadDraft, valueCurrency: e.target.value })}><option>BRL</option><option>USD</option><option>EUR</option></select></label>
                </div>
                <label className="block text-sm"><span className="font-medium">Scheduled</span><input aria-label="Scheduled" className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" type="datetime-local" readOnly={lead.scheduledSource === "jobber"} value={leadDraft.scheduledAt} onChange={(event) => setLeadDraft({ ...leadDraft, scheduledAt: event.target.value })} /><span className="mt-1 block text-xs text-text-muted">{lead.scheduledSource === "jobber" ? "Data do serviço atualizada pelo Jobber." : "Data e hora previstas do serviço, no fuso do navegador."}</span></label>
                <SourceField options={sourceOptions} value={leadDraft.source} onChange={(source) => setLeadDraft({ ...leadDraft, source })} onCreate={(raw) => void createAndSelectSource(raw)} onDelete={(option) => void deleteSource(option)} onEdit={setEditingSource} />
                <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.description")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" rows={4} value={leadDraft.description} onChange={(e) => setLeadDraft({ ...leadDraft, description: e.target.value })} /></label>
                <LeadCustomFieldsEditor fields={visibleFields.filter((field) => field.label.toLowerCase() !== "scheduled")} values={customDraft} onChange={setCustomDraft} />
                <button className="rounded bg-action px-4 py-2 text-sm text-white disabled:opacity-50" disabled={savingLeadFields} type="button" onClick={() => void saveLeadFields()}>{savingLeadFields ? t("common.saving") : t("common.save")}</button>
              </div>
            </section>

            {/* Tags */}
            <LeadServiceHistory lead={lead} workspaceId={props.workspaceId} onChanged={props.onAiApplied} />
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.tags")}</h3>
              <EditableTags tags={tags} suggestions={tagSuggestions} query={tagQuery} color={tagColor} colors={presetColors} listOpen={tagListOpen} saving={savingTags} showColorPicker={showTagColorPicker} onQueryFocus={() => setTagListOpen(true)} onQueryBlur={() => setTimeout(() => setTagListOpen(false), 120)} onQueryChange={setTagQuery} onColorChange={setTagColor} onToggleColorPicker={() => setShowTagColorPicker(!showTagColorPicker)} onAdd={(raw, color) => addTag(raw, color)} onCreate={(raw, color) => void createAndAddTag(raw, color)} onEditTag={(tag) => setEditingTag(tag)} onDeleteTag={(tag) => void deletePipelineTag(tag)} onRemove={(tag) => { const next = tags.filter((item) => item !== tag); setTags(next); void saveTags(next); }} onSave={() => void saveTags()} />
            </section>
            {editingTag ? <TagEditModal colors={presetColors} tag={editingTag} onClose={() => setEditingTag(null)} onSave={(input) => void savePipelineTagEdit(editingTag, input)} /> : null}
            {editingSource ? <SourceEditModal source={editingSource} onClose={() => setEditingSource(null)} onSave={(name) => void saveSourceEdit(editingSource, name)} /> : null}

            {/* Timeline */}
            {lead.movements && lead.movements.length > 0 ? (
              <section className="border-t border-gray-500 pt-6">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-muted">{t("lead.movement_history")}</h3>
                <div className="relative ml-2 space-y-0">
                  <div className="absolute bottom-0 left-[7px] top-0 w-0.5 bg-surface-panel-muted" />
                  {lead.movements.slice(0, 30).map((m, i) => (
                    <div className="relative flex gap-4 pb-4" key={m.id}>
                      <div className={`relative z-10 mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 ${i === 0 ? "border-blue-500 bg-blue-100" : "border-surface-border-strong bg-surface-panel"}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-medium text-text-primary">{props.stageMap[m.fromStageId ?? ""]?.name ?? "-"}</span>
                          <span className="text-text-subtle">→</span>
                          <span className="font-medium text-text-primary">{props.stageMap[m.toStageId ?? ""]?.name ?? "-"}</span>
                        </div>
                        <p className="text-xs text-text-subtle">{new Date(m.movedAt).toLocaleString()}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="border-t border-surface-border pt-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("lead.activities")}</h3>
                <button className="rounded border px-3 py-1 text-xs text-blue-700" type="button" onClick={openCreateActivity}>+ {t("activities.new")}</button>
              </div>
              {linkedActivities.length ? <div className="space-y-2">{linkedActivities.map((activity) => <div className="flex items-center justify-between gap-3 rounded-xl border border-surface-border bg-surface-panel px-3 py-2" key={activity.id}>
                <button className="min-w-0 flex-1 text-left" type="button" onClick={() => openCrmRecord("activity", activity.id, props.workspaceId)}>
                  <span className="block truncate text-sm font-medium text-text-primary">{activity.title}</span>
                  <span className="text-xs text-text-muted">{t(`activities.type_${activity.type}`)} · {t(`activities.status_${activity.status}`)}{activity.dueAt ? ` · ${new Date(activity.dueAt).toLocaleString()}` : ""}</span>
                </button>
              </div>)}</div> : <p className="rounded-lg border border-dashed border-surface-border p-4 text-sm text-text-muted">{t("lead.no_activities")}</p>}
            </section>
            <section className="mt-6">
              <AttachmentPanel entityId={lead.id} entityType="lead" workspaceId={props.workspaceId} />
            </section>
            <LeadNotesPanel editingNoteId={editingNoteId} notes={notes} saving={savingNote} onAdd={addNote} onCancelEdit={() => setEditingNoteId(null)} onDelete={(note) => void deleteNote(note)} onEdit={setEditingNoteId} onSave={(note, body) => void saveNote(note, body)} />
            <AiLeadPanel workspaceId={props.workspaceId} leadId={lead.id} onApplied={props.onAiApplied} />
          </div>
          {managingFields ? <FieldSetupModal creating={creatingField} draft={fieldDraft} fieldEdits={fieldEdits} fields={props.fields.filter((field) => !field.isSystem)} stages={sortedStages} onCancelCreate={() => setCreatingField(false)} onClose={() => setManagingFields(false)} onCreate={() => void createCustomField()} onDelete={(field) => void deleteFieldDefinition(field)} onDraftChange={(patch) => setFieldDraft({ ...fieldDraft, ...patch })} onEditChange={updateFieldDraft} onSaveEdit={(field) => void saveFieldDefinition(field)} onStartCreate={() => setCreatingField(true)} /> : null}
        </div>

        {/* Right column - Pipeline stages */}
        <div className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-surface-border bg-surface-canvas">
          <div className="sticky top-0 border-b bg-surface-panel px-5 py-4">
            <h2 className="text-sm font-semibold text-text-primary">Pipeline</h2>
          </div>
          <div className="flex-1 space-y-3 p-5">
            {/* Current stage */}
            <div className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4">
              <div className="text-xs font-medium uppercase tracking-wide text-blue-600">{t("common.stage")}</div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: currentStage?.color ?? "#94a3b8" }} />
                <span className="text-sm font-semibold text-text-primary">{currentStage?.name ?? "-"}</span>
              </div>
              {currentStage?.probability != null ? <div className="mt-1 text-xs text-text-muted">{currentStage.probability}% probability</div> : null}
              <div className="mt-3 flex gap-2">
                {prevStage ? (
                  <button className="flex-1 rounded-lg border bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-surface-canvas disabled:opacity-30" disabled={prevStage.isProtected} type="button" onClick={() => void handleMove(prevStage.id)}>
                    ← {prevStage.name}
                  </button>
                ) : null}
                {nextStage ? (
                  <button className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50" disabled={movementLoading || nextStage.isProtected} type="button" onClick={() => void handleMove(nextStage.id)}>
                    {nextStage.name} →
                  </button>
                ) : null}
              </div>
            </div>

            {/* All stages */}
            <div className="space-y-1">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">All Stages</h4>
              {sortedStages.map((stage) => {
                const isCurrent = stage.id === lead.stageId;
                return (
                  <button
                    key={stage.id}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${isCurrent ? "bg-blue-100 font-semibold text-blue-800" : "hover:bg-surface-panel-muted text-text-primary"}`}
                    type="button"
                    onClick={() => { if (!isCurrent) void handleMove(stage.id); }}
                  >
                    <div className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} />
                    <span className="flex-1">{stage.name}</span>
                    {isCurrent ? <span className="rounded-full bg-blue-200 px-2 py-0.5 text-[10px] font-medium text-blue-700">Current</span> : null}
                    {stage.isProtected ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700">{stage.type}</span> : null}
                  </button>
                );
              })}
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

function ContactCard(props: { contact: ContactSummary; detail: ContactDetail | null; onUpdated: (detail: ContactDetail) => void; workspaceId: string }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const c = props.detail?.contact ?? props.contact;
  const address = props.detail?.addresses?.find((a) => a.isPrimary) ?? props.detail?.addresses?.[0];
  const email = primaryContactEmail(props.contact, props.detail);
  const phone = primaryContactPhone(props.contact, props.detail);
  const [draft, setDraft] = useState(() => ({ city: address?.city ?? "", country: address?.country ?? "", email: email ?? "", firstName: c.firstName ?? "", lastName: c.lastName ?? "", phone: phone ?? "", postalCode: address?.postalCode ?? "", state: address?.state ?? "", street: address?.street ?? "" }));
  useEffect(() => { setDraft({ city: address?.city ?? "", country: address?.country ?? "", email: email ?? "", firstName: c.firstName ?? "", lastName: c.lastName ?? "", phone: phone ?? "", postalCode: address?.postalCode ?? "", state: address?.state ?? "", street: address?.street ?? "" }); }, [props.detail, props.contact.id]);
  async function saveContact() {
    const contactId = props.detail?.contact?.id ?? props.contact.id;
    setSaving(true);
    const hasAddress = draft.street || draft.city || draft.state || draft.country || draft.postalCode;
    const response = await fetchJson(`/contacts/${contactId}`, { body: { addresses: hasAddress ? [{ city: draft.city || undefined, country: draft.country || undefined, isPrimary: true, label: "Primary", postalCode: draft.postalCode || undefined, state: draft.state || undefined, street: draft.street || undefined }] : [], emails: draft.email ? [{ email: draft.email, isPrimary: true, label: "work" }] : [], firstName: draft.firstName || undefined, lastName: draft.lastName || undefined, phones: draft.phone ? [{ isPrimary: true, label: "mobile", phone: draft.phone }] : [], primaryEmail: draft.email || undefined, primaryPhone: draft.phone || undefined }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSaving(false);
    if (!response.ok) return;
    const fresh = await fetchJson(`/contacts/${contactId}`, { workspaceId: props.workspaceId });
    if (fresh.ok) props.onUpdated((await fresh.json()).contact);
    setEditing(false);
  }
  return (
    <section className="space-y-3 rounded-xl border border-surface-border bg-surface-panel p-4">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Contact</h4>
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-700">
          {(displayName(c) ?? "?").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-text-primary">{displayName(c)}</div>
          {email ? <div className="truncate text-xs text-text-muted">{email}</div> : null}
          {phone ? <div className="text-xs text-text-muted">{phone}</div> : null}
        </div>
        <button className="rounded border px-2 py-1 text-xs text-text-muted" type="button" onClick={() => setEditing(!editing)}>{editing ? "Close" : t("common.edit")}</button>
      </div>
      {editing ? (
        <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3">
          <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder="First name" value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder="Last name" value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></div>
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder="Email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder="Phone" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder="Address" value={draft.street} onChange={(e) => setDraft({ ...draft, street: e.target.value })} />
          <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder="City" value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder="State" value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder="Country" value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder="Postal code" value={draft.postalCode} onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })} /></div>
          <button className="rounded bg-action px-3 py-1 text-xs text-white disabled:opacity-50" disabled={saving} type="button" onClick={() => void saveContact()}>{saving ? t("common.saving") : t("common.save")}</button>
        </div>
      ) : null}
      {props.detail ? (
        <div className="rounded-lg border border-surface-border bg-surface-canvas p-3 text-xs text-text-muted">
          <div className="space-y-1.5">
            {email ? <InfoRow icon={<MailIcon />} value={email} /> : null}
            {phone ? <InfoRow icon={<PhoneIcon />} value={phone} /> : null}
          </div>
          {(props.detail.emails && props.detail.emails.length > 1) || (props.detail.phones && props.detail.phones.length > 1) ? (
            <div className="mt-2 space-y-1 border-t pt-2">
              {props.detail.emails?.filter((e) => !e.isPrimary).slice(0, 3).map((e) => <InfoRow key={e.email} icon={<MailIcon />} value={`${e.email}${e.label ? ` (${e.label})` : ""}`} />)}
              {props.detail.phones?.filter((p) => !p.isPrimary).slice(0, 3).map((p) => <InfoRow key={p.phone} icon={<PhoneIcon />} value={`${p.phone}${p.label ? ` (${p.label})` : ""}`} />)}
            </div>
          ) : null}
          {address ? (
            <div className="mt-2 border-t pt-2">
              {address.street ? <div className="text-text-muted">{address.street}</div> : null}
              {[address.city, address.state].filter(Boolean).join(", ") ? <div>{[address.city, address.state].filter(Boolean).join(", ")}</div> : null}
              {address.postalCode ? <div>CEP: {address.postalCode}</div> : null}
              {address.country ? <div>{address.country}</div> : null}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-text-subtle italic">Loading full details...</p>
      )}
    </section>
  );
}

function LeadNotesPanel(props: { editingNoteId: string | null; notes: LeadNote[]; onAdd: (event: FormEvent<HTMLFormElement>) => void; onCancelEdit: () => void; onDelete: (note: LeadNote) => void; onEdit: (id: string) => void; onSave: (note: LeadNote, body: string) => void; saving: boolean }) {
  return (
    <section className="rounded-xl border border-surface-border bg-surface-panel p-4">
      <div className="mb-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("lead.notes")}</h3>
        <p className="mt-1 text-xs text-text-muted">{t("lead.notes_description")}</p>
      </div>
      <form className="space-y-2" onSubmit={props.onAdd}>
        <textarea className="min-h-20 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="body" placeholder={t("lead.note_placeholder")} />
        <div className="flex justify-end"><button className="rounded bg-action px-4 py-2 text-sm text-white disabled:opacity-50" disabled={props.saving} type="submit">{props.saving ? t("common.saving") : t("lead.add_note")}</button></div>
      </form>
      <div className="mt-4 space-y-3">
        {props.notes.length ? props.notes.map((note) => <LeadNoteCard editing={props.editingNoteId === note.id} key={note.id} note={note} saving={props.saving} onCancel={props.onCancelEdit} onDelete={() => props.onDelete(note)} onEdit={() => props.onEdit(note.id)} onSave={(body) => props.onSave(note, body)} />) : <p className="rounded-lg border border-dashed border-surface-border p-4 text-sm text-text-muted">{t("lead.no_notes")}</p>}
      </div>
    </section>
  );
}

function LeadNoteCard(props: { editing: boolean; note: LeadNote; onCancel: () => void; onDelete: () => void; onEdit: () => void; onSave: (body: string) => void; saving: boolean }) {
  const [draft, setDraft] = useState(props.note.body);
  useEffect(() => setDraft(props.note.body), [props.note.body, props.editing]);
  return <article className="rounded-lg border border-surface-border bg-surface-canvas p-3">{props.editing ? <div className="space-y-2"><textarea className="min-h-20 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" value={draft} onChange={(event) => setDraft(event.target.value)} /><div className="flex justify-end gap-2"><button className="rounded border px-3 py-1.5 text-xs" type="button" onClick={props.onCancel}>{t("common.cancel")}</button><button className="rounded bg-action px-3 py-1.5 text-xs text-white disabled:opacity-50" disabled={props.saving} type="button" onClick={() => props.onSave(draft)}>{t("common.save")}</button></div></div> : <><p className="whitespace-pre-wrap text-sm text-text-primary">{props.note.body}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted"><span>{formatDateTime(props.note.createdAt)}{props.note.updatedAt && props.note.updatedAt !== props.note.createdAt ? ` · ${t("lead.note_edited")}` : ""}</span><span className="flex gap-3"><button className="font-semibold text-text-muted" type="button" onClick={props.onEdit}>{t("common.edit")}</button><button className="font-semibold text-red-600" type="button" onClick={props.onDelete}>{t("common.delete")}</button></span></div></>}</article>;
}

function EmptyContactCard(props: { onCreated: (detail: ContactDetail) => Promise<void>; workspaceId: string }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<"search" | "create">("search");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Array<{ contact: ContactSummary }>>([]);
  const [draft, setDraft] = useState({ city: "", country: "", email: "", firstName: "", lastName: "", phone: "", postalCode: "", state: "", street: "" });
  useEffect(() => {
    if (!editing || mode !== "search" || !search.trim()) { setResults([]); return; }
    const timer = setTimeout(async () => {
      const response = await fetchJson(`/contacts?type=person&search=${encodeURIComponent(search)}&limit=8`, { workspaceId: props.workspaceId });
      if (response.ok) setResults((await response.json()).contacts ?? []);
    }, 250);
    return () => clearTimeout(timer);
  }, [editing, mode, search, props.workspaceId]);
  async function linkContact(contactId: string) {
    setSaving(true);
    const fresh = await fetchJson(`/contacts/${contactId}`, { workspaceId: props.workspaceId });
    setSaving(false);
    if (fresh.ok) await props.onCreated((await fresh.json()).contact);
  }
  async function createContact() {
    if (!draft.firstName.trim()) return;
    setSaving(true);
    const hasAddress = draft.street || draft.city || draft.state || draft.country || draft.postalCode;
    const response = await fetchJson("/contacts", { body: { addresses: hasAddress ? [{ city: draft.city || undefined, country: draft.country || undefined, isPrimary: true, label: "Primary", postalCode: draft.postalCode || undefined, state: draft.state || undefined, street: draft.street || undefined }] : [], emails: draft.email ? [{ email: draft.email, isPrimary: true, label: "work" }] : [], firstName: draft.firstName.trim(), lastName: draft.lastName.trim() || undefined, phones: draft.phone ? [{ isPrimary: true, label: "mobile", phone: draft.phone }] : [], primaryEmail: draft.email || undefined, primaryPhone: draft.phone || undefined, type: "person" }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const payload = await response.json();
    if (!response.ok || !payload.contact?.id) { setSaving(false); return; }
    const fresh = await fetchJson(`/contacts/${payload.contact.id}`, { workspaceId: props.workspaceId });
    setSaving(false);
    if (fresh.ok) await props.onCreated((await fresh.json()).contact);
  }
  return (
    <section className="space-y-3 rounded-xl border border-dashed border-surface-border-strong bg-surface-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.contact")}</h4>
        <span className="rounded-full bg-surface-panel-muted px-2 py-0.5 text-[10px] font-medium text-text-muted">{t("common.not_linked")}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-panel-muted text-text-subtle"><ContactIcon /></div>
        <div className="min-w-0 flex-1 text-sm font-semibold text-text-muted">{t("common.no_contact_selected")}</div>
        <button className="rounded border px-2 py-1 text-xs text-text-muted" type="button" onClick={() => setEditing(!editing)}>{editing ? t("common.close") : t("common.edit")}</button>
      </div>
      {editing ? (
        <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3">
          <div className="flex rounded-lg bg-surface-panel p-0.5 text-xs"><button className={`flex-1 rounded-md px-2 py-1 ${mode === "search" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("search")}>{t("common.link_existing")}</button><button className={`flex-1 rounded-md px-2 py-1 ${mode === "create" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("create")}>{t("common.create_new")}</button></div>
          {mode === "search" ? (
            <div className="space-y-2">
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.search_contacts")} value={search} onChange={(e) => setSearch(e.target.value)} />
              {search.trim() ? <div className="max-h-40 overflow-auto rounded border bg-surface-panel shadow-sm">{results.length ? results.map((item) => <button className="block w-full px-2 py-1.5 text-left text-xs hover:bg-surface-canvas" disabled={saving} key={item.contact.id} type="button" onClick={() => void linkContact(item.contact.id)}>{displayName(item.contact)}{item.contact.email ? ` · ${item.contact.email}` : ""}</button>) : <div className="px-2 py-2 text-xs text-text-subtle">{t("common.no_contacts_found")}</div>}</div> : null}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("contacts.first_name")} value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("contacts.last_name")} value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></div>
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.email")} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.phone")} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.address")} value={draft.street} onChange={(e) => setDraft({ ...draft, street: e.target.value })} />
              <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.city")} value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.state")} value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.country")} value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.postal_code")} value={draft.postalCode} onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })} /></div>
              <button className="rounded bg-action px-3 py-1 text-xs text-white disabled:opacity-50" disabled={saving || !draft.firstName.trim()} type="button" onClick={() => void createContact()}>{saving ? t("common.saving") : t("common.create_and_link_contact")}</button>
            </>
          )}
        </div>
      ) : null}
      <div className="rounded-lg border border-surface-border bg-surface-canvas p-3 text-xs text-text-muted">
        <div className="space-y-2">
          <PlaceholderRow label="Name" />
          <PlaceholderRow label="Email" />
          <PlaceholderRow label="Phone" />
          <PlaceholderRow label="Address" />
          <PlaceholderRow label="City / State" />
          <PlaceholderRow label="Country / Postal code" />
        </div>
      </div>
    </section>
  );
}

function InfoRow(props: { icon: ReactNode; value: string }) {
  return <div className="flex items-center gap-2"><span className="shrink-0 text-text-subtle">{props.icon}</span><span>{props.value}</span></div>;
}

function OrgCard(props: { detail: OrganizationRecord | null; expanded: boolean; onToggle: () => void; onUpdated: (org: OrganizationRecord) => void; org: OrganizationSummary; workspaceId: string }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const o = props.detail ?? props.org;
  const emails = props.detail?.emails ?? props.org.emails ?? [];
  const phones = props.detail?.phones ?? props.org.phones ?? [];
  const address = [stringCustomField(o.customFields, "address"), stringCustomField(o.customFields, "city"), stringCustomField(o.customFields, "state")].filter(Boolean).join(", ");
  const [draft, setDraft] = useState(() => ({ address: stringCustomField(o.customFields, "address"), city: stringCustomField(o.customFields, "city"), country: stringCustomField(o.customFields, "country"), domain: o.domain ?? "", email: o.primaryEmail ?? emails[0]?.email ?? "", name: o.name ?? "", phone: o.primaryPhone ?? phones[0]?.phone ?? "", postalCode: stringCustomField(o.customFields, "postalCode"), state: stringCustomField(o.customFields, "state") }));
  useEffect(() => { setDraft({ address: stringCustomField(o.customFields, "address"), city: stringCustomField(o.customFields, "city"), country: stringCustomField(o.customFields, "country"), domain: o.domain ?? "", email: o.primaryEmail ?? emails[0]?.email ?? "", name: o.name ?? "", phone: o.primaryPhone ?? phones[0]?.phone ?? "", postalCode: stringCustomField(o.customFields, "postalCode"), state: stringCustomField(o.customFields, "state") }); }, [props.detail, props.org.id]);
  async function saveOrg() {
    setSaving(true);
    const response = await fetchJson(`/organizations/${props.org.id}`, { body: { customFields: { address: draft.address || undefined, city: draft.city || undefined, country: draft.country || undefined, postalCode: draft.postalCode || undefined, state: draft.state || undefined }, domain: draft.domain || undefined, emails: draft.email ? [{ email: draft.email, isPrimary: true, label: "work" }] : [], name: draft.name, phones: draft.phone ? [{ isPrimary: true, label: "work", phone: draft.phone }] : [], primaryEmail: draft.email || undefined, primaryPhone: draft.phone || undefined }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
    setSaving(false);
    if (!response.ok) return;
    const fresh = await fetchJson(`/organizations/${props.org.id}`, { workspaceId: props.workspaceId });
    if (fresh.ok) props.onUpdated((await fresh.json()).organization);
    setEditing(false);
  }
  return (
    <section className="rounded-xl border border-surface-border bg-surface-panel p-4">
      <button className="flex w-full items-center gap-3 text-left" type="button" onClick={props.onToggle}>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-panel-muted text-sm font-semibold text-text-muted">
          {(o.name ?? "O").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.organization")}</div>
          <div className="truncate text-sm font-semibold text-text-primary">{o.name ?? "-"}</div>
          {o.primaryEmail ? <div className="truncate text-xs text-text-muted">{o.primaryEmail}</div> : null}
          {o.domain ? <div className="text-xs text-text-muted">{o.domain}</div> : null}
        </div>
        <span className="text-lg leading-none text-text-subtle">{props.expanded ? "-" : "+"}</span>
      </button>
      <div className="mt-2 flex justify-end"><button className="rounded border px-2 py-1 text-xs text-text-muted" type="button" onClick={() => setEditing(!editing)}>{editing ? t("common.close") : t("common.edit")}</button></div>
      {editing ? (
        <div className="mt-3 space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3">
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.organization")} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.domain")} value={draft.domain} onChange={(e) => setDraft({ ...draft, domain: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.email")} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.phone")} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
          <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.address")} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
          <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.city")} value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.state")} value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.country")} value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.postal_code")} value={draft.postalCode} onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })} /></div>
          <button className="rounded bg-action px-3 py-1 text-xs text-white disabled:opacity-50" disabled={saving || !draft.name.trim()} type="button" onClick={() => void saveOrg()}>{saving ? t("common.saving") : t("common.save")}</button>
        </div>
      ) : null}
      {props.expanded ? (
        <div className="mt-3 space-y-2 border-t border-surface-border pt-3 text-xs text-text-muted">
          {o.domain ? <InfoRow icon={<GlobeIcon />} value={o.domain} /> : null}
          {o.primaryEmail ? <InfoRow icon={<MailIcon />} value={o.primaryEmail} /> : null}
          {o.primaryPhone ? <InfoRow icon={<PhoneIcon />} value={o.primaryPhone} /> : null}
          {emails.filter((email) => email.email !== o.primaryEmail).slice(0, 3).map((email) => <InfoRow icon={<MailIcon />} key={email.email} value={`${email.email}${email.label ? ` (${email.label})` : ""}`} />)}
          {phones.filter((phone) => phone.phone !== o.primaryPhone).slice(0, 3).map((phone) => <InfoRow icon={<PhoneIcon />} key={phone.phone} value={`${phone.phone}${phone.label ? ` (${phone.label})` : ""}`} />)}
          {address ? <div className="border-t border-surface-border pt-2">{address}</div> : null}
          {stringCustomField(o.customFields, "country") ? <div>{stringCustomField(o.customFields, "country")}</div> : null}
          {stringCustomField(o.customFields, "postalCode") ? <div>CEP: {stringCustomField(o.customFields, "postalCode")}</div> : null}
        </div>
      ) : null}
    </section>
  );
}

function EmptyOrgCard(props: { onCreated: (organization: OrganizationRecord) => Promise<void>; workspaceId: string }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<"search" | "create">("search");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<OrganizationRecord[]>([]);
  const [draft, setDraft] = useState({ address: "", city: "", country: "", domain: "", email: "", name: "", phone: "", postalCode: "", state: "" });
  useEffect(() => {
    if (!editing || mode !== "search" || !search.trim()) { setResults([]); return; }
    const timer = setTimeout(async () => {
      const response = await fetchJson(`/organizations?search=${encodeURIComponent(search)}&limit=8`, { workspaceId: props.workspaceId });
      if (response.ok) setResults((await response.json()).organizations ?? []);
    }, 250);
    return () => clearTimeout(timer);
  }, [editing, mode, search, props.workspaceId]);
  async function linkOrganization(organizationId: string) {
    setSaving(true);
    const fresh = await fetchJson(`/organizations/${organizationId}`, { workspaceId: props.workspaceId });
    setSaving(false);
    if (fresh.ok) await props.onCreated((await fresh.json()).organization);
  }
  async function createOrganization() {
    if (!draft.name.trim()) return;
    setSaving(true);
    const response = await fetchJson("/organizations", { body: { customFields: { address: draft.address || undefined, city: draft.city || undefined, country: draft.country || undefined, postalCode: draft.postalCode || undefined, state: draft.state || undefined }, domain: draft.domain || undefined, emails: draft.email ? [{ email: draft.email, isPrimary: true, label: "work" }] : [], name: draft.name.trim(), phones: draft.phone ? [{ isPrimary: true, label: "work", phone: draft.phone }] : [], primaryEmail: draft.email || undefined, primaryPhone: draft.phone || undefined }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const payload = await response.json();
    if (!response.ok || !payload.organization?.id) { setSaving(false); return; }
    const fresh = await fetchJson(`/organizations/${payload.organization.id}`, { workspaceId: props.workspaceId });
    setSaving(false);
    if (fresh.ok) await props.onCreated((await fresh.json()).organization);
  }
  return (
    <section className="rounded-xl border border-dashed border-surface-border-strong bg-surface-panel p-4">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-panel-muted text-sm font-semibold text-text-subtle">O</div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.organization")}</div>
          <div className="text-sm font-semibold text-text-muted">{t("common.no_organization_linked")}</div>
        </div>
        <button className="rounded border px-2 py-1 text-xs text-text-muted" type="button" onClick={() => setEditing(!editing)}>{editing ? t("common.close") : t("common.edit")}</button>
      </div>
      {editing ? (
        <div className="mt-3 space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3">
          <div className="flex rounded-lg bg-surface-panel p-0.5 text-xs"><button className={`flex-1 rounded-md px-2 py-1 ${mode === "search" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("search")}>{t("common.link_existing")}</button><button className={`flex-1 rounded-md px-2 py-1 ${mode === "create" ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setMode("create")}>{t("common.create_new")}</button></div>
          {mode === "search" ? (
            <div className="space-y-2">
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.search_organizations")} value={search} onChange={(e) => setSearch(e.target.value)} />
              {search.trim() ? <div className="max-h-40 overflow-auto rounded border bg-surface-panel shadow-sm">{results.length ? results.map((organization) => <button className="block w-full px-2 py-1.5 text-left text-xs hover:bg-surface-canvas" disabled={saving} key={organization.id} type="button" onClick={() => void linkOrganization(organization.id)}>{organization.name}{organization.domain ? ` · ${organization.domain}` : ""}</button>) : <div className="px-2 py-2 text-xs text-text-subtle">{t("common.no_organizations_found")}</div>}</div> : null}
            </div>
          ) : (
            <>
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.organization")} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.domain")} value={draft.domain} onChange={(e) => setDraft({ ...draft, domain: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.email")} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.phone")} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              <input className="w-full rounded border px-2 py-1 text-xs" placeholder={t("common.address")} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
              <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.city")} value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.state")} value={draft.state} onChange={(e) => setDraft({ ...draft, state: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.country")} value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /><input className="rounded border px-2 py-1 text-xs" placeholder={t("common.postal_code")} value={draft.postalCode} onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })} /></div>
              <button className="rounded bg-action px-3 py-1 text-xs text-white disabled:opacity-50" disabled={saving || !draft.name.trim()} type="button" onClick={() => void createOrganization()}>{saving ? t("common.saving") : t("common.create_and_link_organization")}</button>
            </>
          )}
        </div>
      ) : null}
      <div className="mt-3 rounded-lg border border-surface-border bg-surface-canvas p-3 text-xs text-text-muted">
        <div className="space-y-2">
          <PlaceholderRow label="Name" />
          <PlaceholderRow label="Domain" />
          <PlaceholderRow label="Email" />
          <PlaceholderRow label="Phone" />
          <PlaceholderRow label="Address" />
        </div>
      </div>
    </section>
  );
}

function PlaceholderRow(props: { label: string }) {
  return <div className="flex justify-between gap-3"><span>{props.label}</span><span className="text-text-subtle">-</span></div>;
}

function SourceField(props: { onChange: (value: string) => void; onCreate: (value: string) => void; onDelete: (option: LeadSourceOption) => void; onEdit: (option: LeadSourceOption) => void; options: LeadSourceOption[]; value: string }) {
  const [open, setOpen] = useState(false);
  const query = props.value.trim().toLowerCase();
  const options = props.options.filter((option) => !query || option.name.toLowerCase().includes(query));
  const isExact = props.options.some((option) => option.name.toLowerCase() === query);
  const showCreate = Boolean(props.value.trim()) && !isExact;
  return (
    <div className="relative block text-sm">
      <span className="font-medium text-text-primary">{t("common.source")}</span>
      <div className="relative mt-1">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 pr-8" placeholder={t("lead.source_placeholder")} value={props.value} onBlur={() => setTimeout(() => setOpen(false), 120)} onFocus={() => setOpen(true)} onChange={(e) => { props.onChange(e.target.value); setOpen(true); }} />
        {props.value ? <button className="absolute right-2 top-1/2 -translate-y-1/2 text-text-subtle hover:text-text-muted" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onChange(""); setOpen(true); }}>x</button> : null}
      </div>
      {open && (options.length > 0 || showCreate) ? (
        <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-surface-border bg-surface-panel p-1 shadow-lg">
          {options.map((option) => (
            <div className="flex items-center gap-1 rounded hover:bg-surface-canvas" key={option.id}>
              <button className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onChange(option.name); setOpen(false); }}>{option.name}</button>
              <button className="px-2 py-1 text-xs text-text-muted" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onEdit(option)}>{t("common.edit")}</button>
              <button className="px-2 py-1 text-xs text-red-600" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onDelete(option)}>{t("common.delete")}</button>
            </div>
          ))}
          {showCreate ? <button className="block w-full rounded border border-dashed px-2 py-1.5 text-left text-sm font-medium" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onCreate(props.value.trim()); setOpen(false); }}>+ {t("common.create")} "{props.value.trim()}"</button> : null}
        </div>
      ) : null}
    </div>
  );
}

function SourceEditModal(props: { onClose: () => void; onSave: (name: string) => void; source: LeadSourceOption }) {
  const [name, setName] = useState(props.source.name);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-6">
      <section className="w-full max-w-md rounded-2xl bg-surface-panel p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div><h3 className="text-lg font-semibold text-text-primary">{t("lead.edit_source")}</h3><p className="mt-1 text-sm text-text-muted">{t("lead.edit_source_description")}</p></div>
          <button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button>
        </div>
        <div className="space-y-4">
          <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.name")}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          <div className="flex justify-end gap-2 border-t pt-4"><button className="rounded-lg border px-4 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.cancel")}</button><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={!name.trim()} type="button" onClick={() => props.onSave(name)}>{t("lead.save_source")}</button></div>
        </div>
      </section>
    </div>
  );
}

function EditableTags(props: { color: string; colors: string[]; listOpen: boolean; onAdd: (raw: string, color?: string) => void; onColorChange: (color: string) => void; onCreate: (raw: string, color: string) => void; onDeleteTag: (tag: PipelineTagOption) => void; onEditTag: (tag: PipelineTagOption) => void; onQueryBlur: () => void; onQueryChange: (query: string) => void; onQueryFocus: () => void; onRemove: (tag: string) => void; onSave: () => void; onToggleColorPicker: () => void; query: string; saving: boolean; showColorPicker: boolean; suggestions: PipelineTagOption[]; tags: string[] }) {
  const defaults = [{ color: "#ef4444", name: "hot" }, { color: "#f59e0b", name: "warm" }, { color: "#3b82f6", name: "cold" }];
  const isDefault = (tag: PipelineTagOption) => ["hot", "warm", "cold"].includes(tag.name.toLowerCase());
  return (
    <div className="rounded-lg border border-surface-border bg-surface-panel p-3">
      <div className="mb-2 flex flex-wrap gap-1">
        {props.tags.length ? props.tags.map((tag) => <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-white" key={tag} style={{ backgroundColor: parseTag(tag).color }}>{parseTag(tag).name}<button className="text-white/70 hover:text-white" type="button" onClick={() => props.onRemove(tag)}>x</button></span>) : <span className="text-xs text-text-subtle">{t("common.no_tags_yet")}</span>}
      </div>
      <div className="flex gap-2">
        <input className="min-w-0 flex-1 rounded border px-2 py-1 text-sm" placeholder={t("common.search_or_create_tag")} value={props.query} onBlur={props.onQueryBlur} onFocus={props.onQueryFocus} onChange={(e) => props.onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); props.onAdd(props.query, props.color); } }} />
        <button className="h-8 w-8 shrink-0 rounded border" type="button" style={{ backgroundColor: props.color }} onClick={props.onToggleColorPicker} />
        <button className="rounded bg-action px-3 py-1 text-xs text-white disabled:opacity-50" disabled={props.saving} type="button" onClick={props.onSave}>{props.saving ? t("common.saving") : t("common.save")}</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">
        {defaults.map((item) => {
          const active = props.tags.some((tag) => parseTag(tag).name.toLowerCase() === item.name);
          return <button className={`rounded-full px-2.5 py-1 text-xs font-medium text-white ${active ? "opacity-50" : ""}`} disabled={active} key={item.name} style={{ backgroundColor: item.color }} type="button" onClick={() => props.onAdd(item.name, item.color)}>{item.name}</button>;
        })}
      </div>
      {props.showColorPicker ? <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">{props.colors.map((color) => <button className="h-5 w-5 rounded-full border-2" key={color} type="button" style={{ backgroundColor: color, borderColor: color === props.color ? "#000" : "transparent" }} onClick={() => { props.onColorChange(color); props.onToggleColorPicker(); }} />)}</div> : null}
      {props.listOpen ? <div className="mt-2 max-h-[108px] overflow-y-auto space-y-1 rounded border border-surface-border bg-surface-panel p-1 text-sm shadow-sm">{props.suggestions.filter((tag) => !props.tags.includes(tag.tag)).map((tag) => <div className="flex items-center gap-1 rounded hover:bg-surface-canvas" key={tag.id}><button className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onAdd(tag.tag)}><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} /><span className="truncate">{tag.name}</span></button>{!isDefault(tag) ? <button className="px-2 py-1 text-xs text-text-muted" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onEditTag(tag)}>{t("common.edit")}</button> : null}{!isDefault(tag) ? <button className="px-2 py-1 text-xs text-red-600" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onDeleteTag(tag)}>{t("common.delete")}</button> : null}</div>)}{props.suggestions.length === 0 ? <div className="px-2 py-2 text-xs text-text-subtle">{t("common.no_pipeline_tags_found")}</div> : null}{props.query.trim() && !props.suggestions.some((tag) => tag.name.toLowerCase() === props.query.trim().toLowerCase()) ? <button className="block w-full rounded border border-dashed px-2 py-1 text-left font-medium" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => props.onCreate(props.query, props.color)}>+ {t("common.create")} "{props.query.trim()}"</button> : null}</div> : null}
    </div>
  );
}

function TagEditModal(props: { colors: string[]; onClose: () => void; onSave: (input: { color: string; name: string }) => void; tag: PipelineTagOption }) {
  const [name, setName] = useState(props.tag.name);
  const [color, setColor] = useState(props.tag.color);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-6">
      <section className="w-full max-w-md rounded-2xl bg-surface-panel p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div><h3 className="text-lg font-semibold text-text-primary">{t("tags.edit_pipeline_tag")}</h3><p className="mt-1 text-sm text-text-muted">{t("tags.edit_pipeline_tag_description")}</p></div>
          <button className="rounded-lg border px-3 py-1 text-sm" type="button" onClick={props.onClose}>{t("common.close")}</button>
        </div>
        <div className="space-y-4">
          <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.name")}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          <label className="block text-sm"><span className="font-medium text-text-primary">{t("stage.color")}</span><div className="mt-1 flex items-center gap-2"><input className="h-10 w-14 rounded border" type="color" value={color} onChange={(e) => setColor(e.target.value)} /><input className="min-w-0 flex-1 rounded-lg border border-surface-border px-3 py-2" value={color} onChange={(e) => setColor(e.target.value)} /></div></label>
          <div className="flex flex-wrap gap-2">{props.colors.map((item) => <button className="h-7 w-7 rounded-full border-2" key={item} style={{ backgroundColor: item, borderColor: item === color ? "#0f172a" : "transparent" }} type="button" onClick={() => setColor(item)} />)}</div>
          <div className="flex justify-end gap-2 border-t pt-4"><button className="rounded-lg border px-4 py-2 text-sm" type="button" onClick={props.onClose}>{t("common.cancel")}</button><button className="rounded-lg bg-action px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={!name.trim() || !/^#[0-9a-f]{6}$/i.test(color)} type="button" onClick={() => props.onSave({ name, color })}>{t("tags.save_tag")}</button></div>
        </div>
      </section>
    </div>
  );
}

function FieldSetupModal(props: { creating: boolean; draft: { dataType: string; label: string; options: string; stageIds: string[]; visibility: string }; fieldEdits: Record<string, { dataType: string; label: string; options: string; stageIds: string[]; visibility: string }>; fields: FieldDefinition[]; onCancelCreate: () => void; onClose: () => void; onCreate: () => void; onDelete: (field: FieldDefinition) => void; onDraftChange: (patch: Partial<{ dataType: string; label: string; options: string; stageIds: string[]; visibility: string }>) => void; onEditChange: (field: FieldDefinition, patch: Partial<{ dataType: string; label: string; options: string; stageIds: string[]; visibility: string }>) => void; onSaveEdit: (field: FieldDefinition) => void; onStartCreate: () => void; stages: StageRecord[] }) {
  function draftFor(field: FieldDefinition) {
    const stageIds = fieldVisibilityStages(field);
    return props.fieldEdits[field.id] ?? { dataType: field.dataType, label: field.label, options: fieldOptions(field).join("\n"), stageIds, visibility: stageIds.length ? "selected" : "all" };
  }
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50"><section className="flex h-[88vh] w-[90vw] flex-col overflow-hidden rounded-2xl bg-surface-panel shadow-2xl"><div className="flex items-start justify-between gap-4 border-b border-surface-border px-6 py-5"><div><h3 className="text-xl font-semibold text-text-primary">Edit card fields</h3><p className="mt-1 text-sm text-text-muted">Create, edit, remove, and choose which stages show each input in the middle column of the card.</p></div><button className="rounded-lg border px-3 py-2 text-sm" type="button" onClick={props.onClose}>Close</button></div><div className="flex-1 space-y-5 overflow-y-auto p-6">{props.creating ? <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50 p-4"><h4 className="text-sm font-semibold text-text-primary">New card field</h4><div className="grid gap-3 md:grid-cols-3"><label className="text-sm"><span className="font-medium text-text-primary">Field name</span><input className="mt-1 w-full rounded border px-3 py-2 text-sm" placeholder="Proposal value" value={props.draft.label} onChange={(e) => props.onDraftChange({ label: e.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Field type</span><select className="mt-1 w-full rounded border px-3 py-2 text-sm" value={props.draft.dataType} onChange={(e) => props.onDraftChange({ dataType: e.target.value })}>{fieldTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="text-sm"><span className="font-medium text-text-primary">Where it appears</span><select className="mt-1 w-full rounded border px-3 py-2 text-sm" value={props.draft.visibility} onChange={(e) => props.onDraftChange({ stageIds: [], visibility: e.target.value })}><option value="current">Current stage only</option><option value="all">All stages</option><option value="selected">Selected stages</option></select></label></div>{props.draft.visibility === "selected" ? <label className="block text-sm"><span className="font-medium text-text-primary">Stages</span><select className="mt-1 h-28 w-full rounded border px-3 py-2 text-sm" multiple value={props.draft.stageIds} onChange={(e) => props.onDraftChange({ stageIds: Array.from(e.currentTarget.selectedOptions).map((option) => option.value) })}>{props.stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label> : null}{(props.draft.dataType === "select" || props.draft.dataType === "multi_select") ? <label className="block text-sm"><span className="font-medium text-text-primary">Choices</span><textarea className="mt-1 w-full rounded border px-3 py-2 text-sm" placeholder="One option per line" rows={3} value={props.draft.options} onChange={(e) => props.onDraftChange({ options: e.target.value })} /></label> : null}<div className="flex gap-2"><button className="rounded bg-action px-4 py-2 text-sm text-white" type="button" onClick={props.onCreate}>Create field</button><button className="rounded border px-4 py-2 text-sm" type="button" onClick={props.onCancelCreate}>Cancel</button></div></div> : <button className="rounded-lg border border-dashed px-4 py-3 text-sm font-medium text-text-muted hover:bg-surface-canvas" type="button" onClick={props.onStartCreate}>+ Add card field</button>}{props.fields.length ? <div className="space-y-3">{props.fields.map((field) => { const draft = draftFor(field); return <div className="space-y-3 rounded-xl border border-surface-border p-4" key={field.id}><div className="grid gap-3 md:grid-cols-3"><label className="text-sm"><span className="font-medium text-text-primary">Field name</span><input className="mt-1 w-full rounded border px-3 py-2 text-sm" value={draft.label} onChange={(e) => props.onEditChange(field, { label: e.target.value })} /></label><label className="text-sm"><span className="font-medium text-text-primary">Field type</span><select className="mt-1 w-full rounded border px-3 py-2 text-sm" value={draft.dataType} onChange={(e) => props.onEditChange(field, { dataType: e.target.value })}>{fieldTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="text-sm"><span className="font-medium text-text-primary">Where it appears</span><select className="mt-1 w-full rounded border px-3 py-2 text-sm" value={draft.visibility} onChange={(e) => props.onEditChange(field, { stageIds: [], visibility: e.target.value })}><option value="all">All stages</option><option value="selected">Selected stages</option></select></label></div>{draft.visibility === "selected" ? <label className="block text-sm"><span className="font-medium text-text-primary">Stages</span><select className="mt-1 h-28 w-full rounded border px-3 py-2 text-sm" multiple value={draft.stageIds} onChange={(e) => props.onEditChange(field, { stageIds: Array.from(e.currentTarget.selectedOptions).map((option) => option.value) })}>{props.stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label> : null}{(draft.dataType === "select" || draft.dataType === "multi_select") ? <label className="block text-sm"><span className="font-medium text-text-primary">Choices</span><textarea className="mt-1 w-full rounded border px-3 py-2 text-sm" placeholder="One option per line" rows={3} value={draft.options} onChange={(e) => props.onEditChange(field, { options: e.target.value })} /></label> : null}<div className="flex justify-end gap-2"><button className="rounded border px-3 py-2 text-sm text-red-600" type="button" onClick={() => props.onDelete(field)}>Delete</button><button className="rounded bg-action px-3 py-2 text-sm text-white" type="button" onClick={() => props.onSaveEdit(field)}>Save field</button></div></div>; })}</div> : <div className="rounded-lg border border-dashed p-8 text-center text-sm text-text-muted">No custom card fields yet.</div>}</div></section></div>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LeadCustomFieldsView(props: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  const fields = props.fields.filter((field) => !field.isSystem);
  if (fields.length === 0) return null;
  return <div className="grid grid-cols-2 gap-3">{fields.map((field) => <InfoBox key={field.id} label={field.label} value={renderCustomValue(field, props.values?.[field.key])} />)}</div>;
}

function LeadCustomFieldsEditor(props: { fields: FieldDefinition[]; onChange: (values: Record<string, unknown>) => void; values: Record<string, unknown> }) {
  const fields = props.fields.filter((field) => !field.isSystem);
  if (fields.length === 0) return null;
  function update(key: string, value: unknown) { props.onChange({ ...props.values, [key]: value }); }
  return <section className="space-y-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("fields.pipeline_fields")}</h4><div className="grid grid-cols-2 gap-3">{fields.map((field) => <CustomFieldInput field={field} key={field.id} value={props.values[field.key]} onChange={(value) => update(field.key, value)} />)}</div></section>;
}

function CustomFieldInput(props: { field: FieldDefinition; onChange: (value: unknown) => void; value: unknown }) {
  const value = props.value;
  if (props.field.dataType === "boolean") return <label className="mt-6 flex items-center gap-2 text-sm"><input checked={value === true} type="checkbox" onChange={(e) => props.onChange(e.target.checked)} /> {props.field.label}</label>;
  if (props.field.dataType === "textarea") return <label className="col-span-2 block text-sm"><span className="font-medium text-text-primary">{props.field.label}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" rows={3} value={value == null ? "" : String(value)} onChange={(e) => props.onChange(e.target.value)} /></label>;
  if (props.field.dataType === "select") return <label className="block text-sm"><span className="font-medium text-text-primary">{props.field.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={value == null ? "" : String(value)} onChange={(e) => props.onChange(e.target.value)}><option value="">{t("common.select")}</option>{fieldOptions(props.field).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
  if (props.field.dataType === "multi_select") {
    const values = Array.isArray(value) ? value.map(String) : [];
    return <label className="block text-sm"><span className="font-medium text-text-primary">{props.field.label}</span><select className="mt-1 min-h-28 w-full rounded-lg border border-surface-border px-3 py-2" multiple value={values} onChange={(e) => props.onChange(Array.from(e.currentTarget.selectedOptions).map((option) => option.value))}>{fieldOptions(props.field).map((option) => <option key={option} value={option}>{option}</option>)}</select><span className="mt-1 block text-xs text-text-subtle">{t("fields.hold_multi_select")}</span></label>;
  }
  const type = props.field.dataType === "number" || props.field.dataType === "currency" ? "number" : props.field.dataType === "date" ? "date" : props.field.dataType === "datetime" ? "datetime-local" : props.field.dataType === "email" ? "email" : props.field.dataType === "phone" ? "tel" : props.field.dataType === "url" ? "url" : "text";
  return <label className="block text-sm"><span className="font-medium text-text-primary">{props.field.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" type={type} value={value == null ? "" : String(value)} onChange={(e) => props.onChange((props.field.dataType === "number" || props.field.dataType === "currency") && e.target.value ? Number(e.target.value) : e.target.value)} /></label>;
}

function QuickActionButton(props: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button className="inline-flex items-center gap-1.5 rounded-lg border bg-surface-panel px-3 py-1.5 text-xs font-medium text-text-primary shadow-sm hover:bg-surface-canvas" type="button" onClick={props.onClick}>
      {props.icon}{props.label}
    </button>
  );
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function SidebarField(props: { label: string; value?: string | null }) {
  if (!props.value) return null;
  return <div className="flex justify-between"><dt className="text-text-muted">{props.label}</dt><dd className="font-medium text-text-primary">{props.value}</dd></div>;
}

function InfoBox(props: { label: string; value?: string | null }) {
  if (!props.value) return null;
  return <div className="rounded-lg border border-surface-border bg-surface-panel p-3"><dt className="text-xs font-medium uppercase tracking-wide text-text-muted">{props.label}</dt><dd className="mt-1 text-sm font-semibold text-text-primary">{props.value}</dd></div>;
}

function StatusBadge(props: { status: string }) {
  const colors: Record<string, string> = { open: "bg-blue-100 text-blue-700", won: "bg-emerald-100 text-emerald-700", lost: "bg-red-100 text-red-700", archived: "bg-surface-panel-muted text-text-muted" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-surface-panel-muted"}`}>{props.status}</span>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function EmptyState(props: { icon?: ReactNode; text: string }) {
  return <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-5 text-sm text-text-subtle">{props.icon}{props.text}</div>;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function ColorTag(props: { tag: string }) {
  const p = parseTag(props.tag);
  return <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-white" style={{ backgroundColor: p.color }}>{p.name}</span>;
}

function formatCurrency(lead: { valueAmount?: string | null; valueCurrency?: string }) {
  if (!lead.valueAmount) return "-";
  try { return `${Number(lead.valueAmount).toLocaleString("pt-BR", { style: "currency", currency: lead.valueCurrency ?? "BRL" })}`; } catch { return `${lead.valueAmount} ${lead.valueCurrency ?? ""}`; }
}

function formatDateTime(value?: string | null) { return value ? new Date(value).toLocaleString() : "-"; }
function localSchedule(value?: string | null) { if (!value) return ""; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function shortId(id?: string | null) { return id ? id.slice(0, 8) : "-"; }

function renderCustomValue(field: FieldDefinition, value: unknown) {
  if (field.dataType === "boolean") return value === true ? t("common.yes") : t("common.no");
  if ((field.dataType === "date" || field.dataType === "datetime") && typeof value === "string") return value ? new Date(value).toLocaleString() : "-";
  if (field.dataType === "multi_select" && Array.isArray(value)) return value.map(String).join(", ") || "-";
  return String(value ?? "-");
}

function contactSummaryFromDetail(detail: ContactDetail | null): ContactSummary | null {
  const contact = detail?.contact;
  if (!contact?.id) return null;
  return { email: contact.primaryEmail, firstName: contact.firstName, fullName: contact.fullName, id: contact.id, lastName: contact.lastName, phone: contact.primaryPhone };
}

function primaryContactEmail(summary: ContactSummary | null | undefined, detail: ContactDetail | null) {
  return detail?.contact?.primaryEmail ?? detail?.emails?.find((email) => email.isPrimary)?.email ?? detail?.emails?.[0]?.email ?? summary?.email ?? null;
}

function primaryContactPhone(summary: ContactSummary | null | undefined, detail: ContactDetail | null) {
  return detail?.contact?.primaryPhone ?? detail?.phones?.find((phone) => phone.isPrimary)?.phone ?? detail?.phones?.[0]?.phone ?? summary?.phone ?? null;
}

function stringCustomField(fields: Record<string, unknown> | undefined, key: string) {
  const value = fields?.[key];
  return typeof value === "string" ? value : "";
}

function fieldOptions(field: FieldDefinition) {
  return Array.isArray(field.options) ? field.options.map(String) : [];
}

function fieldVisibilityPipelineId(field: FieldDefinition) { const rules = field.visibilityRules as Record<string, unknown> | undefined; return typeof rules?.pipelineId === "string" ? rules.pipelineId : null; }
function fieldVisibilityStages(field: FieldDefinition) { const rules = field.visibilityRules as Record<string, unknown> | undefined; return Array.isArray(rules?.stageIds) ? rules.stageIds.map(String) : []; }
function isFieldVisibleForStage(field: FieldDefinition, pipelineId: string, stageId: string) { const fieldPipelineId = fieldVisibilityPipelineId(field); const stageIds = fieldVisibilityStages(field); return (!fieldPipelineId || fieldPipelineId === pipelineId) && (stageIds.length === 0 || stageIds.includes(stageId)); }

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

function normalizeFieldKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/* Icons */
function PhoneIcon() { return <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function MessageIcon() { return <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function MailIcon() { return <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><polyline points="22,6 12,13 2,6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function CopyIcon() { return <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function GlobeIcon() { return <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><line x1="2" y1="12" x2="22" y2="12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><path d="M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ContactIcon() { return <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="12" cy="7" r="4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>; }

/* Types */
interface ContactDetail { addresses?: Array<{ city?: string | null; country?: string | null; isPrimary?: boolean; label?: string | null; postalCode?: string | null; state?: string | null; street?: string | null }>; contact?: ContactRecord; emails?: EmailRow[]; organization?: OrganizationSummary | null; phones?: PhoneRow[]; [key: string]: unknown }
interface OrganizationRecord extends OrganizationSummary { createdBy?: { email?: string | null; id?: string; name?: string | null } | null }
