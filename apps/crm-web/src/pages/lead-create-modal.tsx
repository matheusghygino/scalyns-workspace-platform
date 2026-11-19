import { displayName, fetchJson, formatTag, parseTag, t } from "@scalyns/sdk";
import { FormEvent, useEffect, useRef, useState } from "react";
import { eligibleAssignees, type CrmContainer, type CrmContext, type CrmMember } from "../components/crm-scope";

interface StageRecord { color?: string | null; id: string; isProtected?: boolean; key: string; name: string; order: number; probability?: number | null; type: string }
interface MemberRecord { membership: { id: string }; user: { email?: string | null; id: string; name?: string | null } }
interface EmailRow { email: string; isPrimary?: boolean; label?: string | null }
interface PhoneRow { isPrimary?: boolean; label?: string | null; phone: string }
interface FieldDefinition { dataType: string; id: string; isRequired?: boolean; isSystem?: boolean; key: string; label: string; options?: unknown }
interface PipelineTagOption { color: string; id: string; name: string; tag: string }

interface Props {
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  pipelineId: string;
  stages: StageRecord[];
  workspaceId: string;
  pipeline?: CrmContainer;
  context?: CrmContext;
  directory?: CrmMember[];
}

export function LeadCreateModal(props: Props) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [selectedStageId, setSelectedStageId] = useState(props.stages[0]?.id ?? "");
  const [tags, setTags] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState("");
  const [tagSuggestions, setTagSuggestions] = useState<PipelineTagOption[]>([]);
  const [tagColor, setTagColor] = useState("#3b82f6");
  const [showTagColorPicker, setShowTagColorPicker] = useState(false);
  const [tagListOpen, setTagListOpen] = useState(false);
  const presetColors = ["#ef4444", "#f59e0b", "#3b82f6", "#10b981", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#84cc16"];
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [selectedOwner, setSelectedOwner] = useState<string>("");
  const [showOwnerSearch, setShowOwnerSearch] = useState(false);
  const [ownerSearch, setOwnerSearch] = useState("");
  const [submitError, setSubmitError] = useState("");

  /* Contact fields */
  const [contactMode, setContactMode] = useState<"search" | "create">("search");
  const [contactSearch, setContactSearch] = useState("");
  const [contactResults, setContactResults] = useState<Array<{ contact: { email?: string | null; firstName?: string | null; fullName?: string | null; id: string; lastName?: string | null } }>>([]);
  const [selectedContactId, setSelectedContactId] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [contactEmails, setContactEmails] = useState<Array<{ email: string; isPrimary: boolean }>>([]);
  const [contactPhones, setContactPhones] = useState<Array<{ phone: string; isPrimary: boolean }>>([]);
  const [contactTags] = useState<string[]>([]);
  const [orgSearch, setOrgSearch] = useState("");
  const [orgResults, setOrgResults] = useState<Array<{ id: string; name?: string | null }>>([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [selectedOrgName, setSelectedOrgName] = useState("");
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [creatingOrgError, setCreatingOrgError] = useState("");
  const [savingOrg, setSavingOrg] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgDomain, setNewOrgDomain] = useState("");
  const [newOrgEmails, setNewOrgEmails] = useState<EmailRow[]>([{ email: "", isPrimary: true, label: "work" }]);
  const [newOrgPhones, setNewOrgPhones] = useState<PhoneRow[]>([{ isPrimary: true, label: "work", phone: "" }]);
  const [newOrgAddress, setNewOrgAddress] = useState("");
  const [newOrgCity, setNewOrgCity] = useState("");
  const [newOrgState, setNewOrgState] = useState("");
  const [newOrgCountry, setNewOrgCountry] = useState("");
  const [newOrgPostalCode, setNewOrgPostalCode] = useState("");
  const [newOrgCustomFields, setNewOrgCustomFields] = useState<Record<string, unknown>>({});
  const [organizationFields, setOrganizationFields] = useState<FieldDefinition[]>([]);
  const [contactStreet, setContactStreet] = useState("");
  const [contactCity, setContactCity] = useState("");
  const [contactState, setContactState] = useState("");
  const [contactCountry, setContactCountry] = useState("");
  const [contactPostalCode, setContactPostalCode] = useState("");

  useEffect(() => {
    if (props.directory) {
      const eligible = props.context && props.pipeline ? eligibleAssignees(props.directory, props.pipeline, props.context) : props.directory;
      setMembers(eligible.map((member) => ({ membership: { id: member.id }, user: { email: member.userEmail, id: member.userId, name: member.userName } })));
      return;
    }
    fetchJson("/memberships", { workspaceId: props.workspaceId }).then(async (r) => { if (r.ok) setMembers((await r.json()).memberships ?? []); }).catch(() => {});
  }, [props.workspaceId, props.directory, props.context, props.pipeline]);

  useEffect(() => {
    if (!contactSearch.trim()) { setContactResults([]); return; }
    const t = setTimeout(async () => {
      const r = await fetchJson(`/contacts?type=person&search=${encodeURIComponent(contactSearch)}&limit=8`, { workspaceId: props.workspaceId });
      if (r.ok) { const d = await r.json(); setContactResults(d.contacts ?? []); }
    }, 250);
    return () => clearTimeout(t);
  }, [contactSearch, props.workspaceId]);

  useEffect(() => {
    if (!tagListOpen && !tagQuery.trim()) { setTagSuggestions([]); return; }
    const t = setTimeout(async () => {
      const query = tagQuery.trim() ? `?search=${encodeURIComponent(tagQuery)}` : "";
      const r = await fetchJson(`/leads/tags${query}`, { workspaceId: props.workspaceId });
      if (r.ok) setTagSuggestions((await r.json()).tags ?? []);
    }, 200);
    return () => clearTimeout(t);
  }, [tagListOpen, tagQuery, props.workspaceId]);

  useEffect(() => {
    if (!orgSearch.trim()) { setOrgResults([]); return; }
    const t = setTimeout(async () => {
      const r = await fetchJson(`/organizations?search=${encodeURIComponent(orgSearch)}&limit=8`, { workspaceId: props.workspaceId });
      if (r.ok) setOrgResults((await r.json()).organizations ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [orgSearch, props.workspaceId]);

  useEffect(() => {
    fetchJson("/fields?entity=organization", { workspaceId: props.workspaceId }).then(async (r) => {
      if (r.ok) setOrganizationFields(((await r.json()).fields ?? []).filter(isSupportedField));
    }).catch(() => {});
  }, [props.workspaceId]);

  useEffect(() => { function h(e: KeyboardEvent) { if (e.key === "Escape") props.onClose(); } document.addEventListener("keydown", h); return () => document.removeEventListener("keydown", h); }, [props.onClose]);

  function handleOverlayClick(e: React.MouseEvent) { if (e.target === overlayRef.current) props.onClose(); }

  function addTag(raw: string, color?: string) {
    const clean = raw.trim();
    if (!clean || tags.includes(clean)) return;
    const tag = color && color !== "#94a3b8" ? formatTag(clean, color) : clean;
    if (!tags.includes(tag)) setTags([...tags, tag]);
    setTagQuery("");
  }

  async function createAndAddTag(raw: string, color: string) {
    const clean = raw.trim();
    if (!clean) return;
    const response = await fetchJson("/leads/tags", { body: { name: clean, color }, csrf: true, method: "POST", workspaceId: props.workspaceId });
    if (response.ok) {
      const payload = await response.json();
      addTag(payload.tag?.tag ?? formatTag(clean, color));
    } else {
      addTag(clean, color);
    }
  }

  async function handleCreateOrg() {
    if (!newOrgName.trim()) return;
    setCreatingOrgError("");
    setSavingOrg(true);
    const emails = normalizeEmailState(newOrgEmails);
    const phones = normalizePhoneState(newOrgPhones);
    const customFields = removeEmptyValues({ ...newOrgCustomFields, address: newOrgAddress.trim(), city: newOrgCity.trim(), country: newOrgCountry.trim(), postalCode: newOrgPostalCode.trim(), state: newOrgState.trim() });
    const body = removeEmptyValues({ customFields, domain: newOrgDomain.trim() || undefined, emails, name: newOrgName.trim(), phones, primaryEmail: emails.find((email) => email.isPrimary)?.email, primaryPhone: phones.find((phone) => phone.isPrimary)?.phone });
    const r = await fetchJson("/organizations", { body, csrf: true, method: "POST", workspaceId: props.workspaceId });
    const payload = await r.json();
    setSavingOrg(false);
    if (!r.ok || payload.warning) {
      setCreatingOrgError(payload.warning === "possible_duplicate" ? "Possible duplicate organization found. Please search and select the existing organization, or change the identifier." : getApiErrorMessage(payload));
      return;
    }
    const created = payload.organization as { id: string; name: string };
    setSelectedOrgId(created.id);
    setSelectedOrgName(created.name);
    setCreatingOrg(false);
    setCreatingOrgError("");
    setNewOrgName("");
    setNewOrgDomain("");
    setNewOrgEmails([{ email: "", isPrimary: true, label: "work" }]);
    setNewOrgPhones([{ isPrimary: true, label: "work", phone: "" }]);
    setNewOrgAddress("");
    setNewOrgCity("");
    setNewOrgState("");
    setNewOrgCountry("");
    setNewOrgPostalCode("");
    setNewOrgCustomFields({});
    setOrgSearch("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    const form = new FormData(event.currentTarget);
    let contactId = selectedContactId;

    if (contactMode === "create" && firstName.trim()) {
      const primaryEmail = contactEmails.find((e) => e.isPrimary)?.email ?? contactEmails[0]?.email;
      const primaryPhone = contactPhones.find((p) => p.isPrimary)?.phone ?? contactPhones[0]?.phone;
      const hasAddress = contactStreet || contactCity || contactState || contactCountry || contactPostalCode;
      const contactBody: Record<string, unknown> = {
        addresses: hasAddress ? [{ city: contactCity || undefined, country: contactCountry || undefined, isPrimary: true, label: "Primary", postalCode: contactPostalCode || undefined, state: contactState || undefined, street: contactStreet || undefined }] : [],
        emails: contactEmails.length > 0 ? contactEmails : undefined,
        firstName: firstName.trim(),
        lastName: lastName.trim() || undefined,
        organizationId: selectedOrgId || undefined,
        phones: contactPhones.length > 0 ? contactPhones : undefined,
        primaryEmail: primaryEmail || undefined,
        primaryPhone: primaryPhone || undefined,
        tags: contactTags.length > 0 ? contactTags : undefined,
        type: "person",
      };
      const r = await fetchJson("/contacts", { body: contactBody, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const contactPayload = await r.json();
      if (contactPayload.warning === "possible_duplicate") {
        const duplicateContacts = Array.isArray(contactPayload.duplicates?.contacts) ? contactPayload.duplicates.contacts : [];
        if (duplicateContacts.length > 0) {
          setSubmitError("A similar contact already exists. Search and select the existing contact, or change the contact identifiers.");
          return;
        }

        const retry = await fetchJson("/contacts", { body: { ...contactBody, forced: true }, csrf: true, method: "POST", workspaceId: props.workspaceId });
        const retryPayload = await retry.json();
        if (!retry.ok || !retryPayload.contact?.id) {
          setSubmitError(getApiErrorMessage(retryPayload));
          return;
        }
        contactId = retryPayload.contact.id;
      } else if (!r.ok || !contactPayload.contact?.id) {
        setSubmitError(getApiErrorMessage(contactPayload));
        return;
      } else {
        contactId = contactPayload.contact.id;
      }
    }

    const payload: Record<string, unknown> = {
      contactLinks: contactId ? [{ contactId, role: "primary" }] : [],
      description: String(form.get("description") ?? "").trim() || undefined,
      pipelineId: props.pipelineId,
      primaryContactId: contactId || undefined,
      source: String(form.get("source") ?? "").trim() || undefined,
      stageId: selectedStageId,
      scheduledAt: form.get("scheduledAt") ? new Date(String(form.get("scheduledAt"))).toISOString() : undefined,
      tags,
      title: String(form.get("title") ?? "").trim(),
      valueAmount: String(form.get("valueAmount") ?? "").trim() || undefined,
      valueCurrency: String(form.get("valueCurrency") ?? "BRL").trim(),
    };
    if (selectedOwner) payload.ownerMembershipId = selectedOwner;

    await props.onSubmit(payload);
  }

  const filteredMembers = members.filter((m) => !ownerSearch || (m.user.name ?? "").toLowerCase().includes(ownerSearch.toLowerCase()) || (m.user.email ?? "").toLowerCase().includes(ownerSearch.toLowerCase()));

  return (
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40" onClick={handleOverlayClick}>
      <div className="flex h-[90vh] w-[92vw] overflow-hidden rounded-2xl bg-surface-panel shadow-2xl">
        {/* Left column - Contact */}
        <div className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-surface-border bg-surface-canvas">
          <div className="sticky top-0 border-b bg-surface-panel px-5 py-4">
            <h2 className="text-sm font-semibold text-text-primary">{t("common.contact")}</h2>
          </div>
          <div className="flex-1 space-y-4 p-5">
            <div className="flex gap-2">
              <button className={`rounded-lg px-3 py-1.5 text-xs font-medium ${contactMode === "search" ? "bg-action text-white" : "border text-text-muted"}`} type="button" onClick={() => setContactMode("search")}>{t("common.search")}</button>
              <button className={`rounded-lg px-3 py-1.5 text-xs font-medium ${contactMode === "create" ? "bg-action text-white" : "border text-text-muted"}`} type="button" onClick={() => setContactMode("create")}>{t("common.create")}</button>
            </div>

            {contactMode === "search" ? (
              <div>
                <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.search_contacts")} value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} autoFocus />
                {selectedContactId ? (
                  <div className="mt-2 flex items-center justify-between rounded bg-surface-panel px-3 py-2 text-sm shadow-sm">
                    <span className="font-medium">{contactResults.find((c) => c.contact.id === selectedContactId)?.contact.firstName ?? "Selected"}</span>
                    <button className="text-xs text-red-600" type="button" onClick={() => setSelectedContactId("")}>{t("common.remove")}</button>
                  </div>
                ) : (
                  <div>
                    {contactResults.length > 0 ? (
                      <div className="mt-2 max-h-48 overflow-auto rounded-lg border bg-surface-panel shadow-sm">
                        {contactResults.map((item) => (
                          <button className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas" key={item.contact.id} type="button" onClick={() => setSelectedContactId(item.contact.id)}>
                            {displayName(item.contact)}{item.contact.email ? ` · ${item.contact.email}` : ""}
                          </button>
                        ))}
                      </div>
                    ) : contactSearch.trim() ? (
                      <div className="mt-2 text-center text-sm text-text-subtle">
                        <p>{t("common.no_contacts_found")}</p>
                        <button className="mt-2 font-medium text-blue-600 hover:underline" type="button" onClick={() => { setFirstName(contactSearch.trim()); setContactSearch(""); setContactMode("create"); }}>+ {t("common.create")} "{contactSearch.trim()}"</button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("common.name") + " *"} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("contacts.last_name")} value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </div>
                {/* Emails */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-muted">{t("common.email_plural")}</label>
                  {contactEmails.map((item, i) => (
                    <div className="flex gap-1" key={i}>
                      <input className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" placeholder="email@exemplo.com" value={item.email} onChange={(e) => { const next = [...contactEmails]; next[i] = { ...next[i]!, email: e.target.value }; setContactEmails(next); }} />
                      <button className={`shrink-0 rounded px-2 text-xs ${item.isPrimary ? "bg-blue-100 text-blue-700" : "border text-text-subtle"}`} type="button" onClick={() => setContactEmails(contactEmails.map((e, j) => ({ ...e, isPrimary: j === i })))}>{item.isPrimary ? "P" : "S"}</button>
                      <button className="shrink-0 text-xs text-red-500" type="button" onClick={() => setContactEmails(contactEmails.filter((_, j) => j !== i))}>x</button>
                    </div>
                  ))}
                  <button className="text-xs text-blue-600 hover:underline" type="button" onClick={() => setContactEmails([...contactEmails, { email: "", isPrimary: contactEmails.length === 0 }])}>{t("common.add_email")}</button>
                </div>
                {/* Phones */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-muted">{t("common.phone_plural")}</label>
                  {contactPhones.map((item, i) => (
                    <div className="flex gap-1" key={i}>
                      <input className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" placeholder="+55 11 99999-0000" value={item.phone} onChange={(e) => { const next = [...contactPhones]; next[i] = { ...next[i]!, phone: e.target.value }; setContactPhones(next); }} />
                      <button className={`shrink-0 rounded px-2 text-xs ${item.isPrimary ? "bg-blue-100 text-blue-700" : "border text-text-subtle"}`} type="button" onClick={() => setContactPhones(contactPhones.map((p, j) => ({ ...p, isPrimary: j === i })))}>{item.isPrimary ? "P" : "S"}</button>
                      <button className="shrink-0 text-xs text-red-500" type="button" onClick={() => setContactPhones(contactPhones.filter((_, j) => j !== i))}>x</button>
                    </div>
                  ))}
                  <button className="text-xs text-blue-600 hover:underline" type="button" onClick={() => setContactPhones([...contactPhones, { phone: "", isPrimary: contactPhones.length === 0 }])}>{t("common.add_phone")}</button>
                </div>
                {/* Organization */}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-muted">{t("common.organization")}</label>
                  {creatingOrg ? (
                    <div className="space-y-3 rounded-lg border bg-surface-canvas p-3">
                      {creatingOrgError ? <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">{creatingOrgError}</div> : null}
                      <input className="w-full rounded border px-2 py-1 text-sm" placeholder={`${t("common.organization")} *`} value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} autoFocus />
                      <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.domain")} value={newOrgDomain} onChange={(e) => setNewOrgDomain(e.target.value)} />

                      <section className="space-y-2">
                        <div className="flex items-center justify-between"><label className="text-xs font-medium text-text-muted">{t("common.email_plural")}</label><button className="text-xs text-blue-600" type="button" onClick={() => setNewOrgEmails([...newOrgEmails, { email: "", isPrimary: false, label: "work" }])}>+ {t("common.create")}</button></div>
                        {newOrgEmails.map((item, i) => (
                          <div className="grid grid-cols-[1fr_70px_26px_18px] gap-1" key={i}>
                            <input className="min-w-0 rounded border px-2 py-1 text-xs" placeholder="email@example.com" value={item.email} onChange={(e) => { const next = [...newOrgEmails]; next[i] = { ...next[i]!, email: e.target.value }; setNewOrgEmails(next); }} />
                            <select className="rounded border px-1 py-1 text-xs" value={item.label ?? "work"} onChange={(e) => { const next = [...newOrgEmails]; next[i] = { ...next[i]!, label: e.target.value }; setNewOrgEmails(next); }}><option>work</option><option>billing</option><option>other</option></select>
                            <button className={`rounded border text-[10px] ${item.isPrimary ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setNewOrgEmails(newOrgEmails.map((email, j) => ({ ...email, isPrimary: j === i })))}>P</button>
                            <button className="text-xs text-red-500" type="button" onClick={() => setNewOrgEmails(newOrgEmails.filter((_, j) => j !== i))}>x</button>
                          </div>
                        ))}
                      </section>

                      <section className="space-y-2">
                        <div className="flex items-center justify-between"><label className="text-xs font-medium text-text-muted">{t("common.phone_plural")}</label><button className="text-xs text-blue-600" type="button" onClick={() => setNewOrgPhones([...newOrgPhones, { isPrimary: false, label: "work", phone: "" }])}>+ {t("common.create")}</button></div>
                        {newOrgPhones.map((item, i) => (
                          <div className="grid grid-cols-[1fr_70px_26px_18px] gap-1" key={i}>
                            <input className="min-w-0 rounded border px-2 py-1 text-xs" placeholder={t("common.phone")} value={item.phone} onChange={(e) => { const next = [...newOrgPhones]; next[i] = { ...next[i]!, phone: e.target.value }; setNewOrgPhones(next); }} />
                            <select className="rounded border px-1 py-1 text-xs" value={item.label ?? "work"} onChange={(e) => { const next = [...newOrgPhones]; next[i] = { ...next[i]!, label: e.target.value }; setNewOrgPhones(next); }}><option>work</option><option>mobile</option><option>whatsapp</option><option>other</option></select>
                            <button className={`rounded border text-[10px] ${item.isPrimary ? "bg-action text-white" : "text-text-muted"}`} type="button" onClick={() => setNewOrgPhones(newOrgPhones.map((phone, j) => ({ ...phone, isPrimary: j === i })))}>P</button>
                            <button className="text-xs text-red-500" type="button" onClick={() => setNewOrgPhones(newOrgPhones.filter((_, j) => j !== i))}>x</button>
                          </div>
                        ))}
                      </section>

                      <section className="space-y-2">
                        <label className="text-xs font-medium text-text-muted">{t("common.address")}</label>
                        <input className="w-full rounded border px-2 py-1 text-sm" placeholder={t("common.address")} value={newOrgAddress} onChange={(e) => setNewOrgAddress(e.target.value)} />
                        <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-sm" placeholder={t("common.city")} value={newOrgCity} onChange={(e) => setNewOrgCity(e.target.value)} /><input className="rounded border px-2 py-1 text-sm" placeholder={t("common.state")} value={newOrgState} onChange={(e) => setNewOrgState(e.target.value)} /></div>
                        <div className="grid grid-cols-2 gap-2"><input className="rounded border px-2 py-1 text-sm" placeholder={t("common.country")} value={newOrgCountry} onChange={(e) => setNewOrgCountry(e.target.value)} /><input className="rounded border px-2 py-1 text-sm" placeholder={t("common.postal_code")} value={newOrgPostalCode} onChange={(e) => setNewOrgPostalCode(e.target.value)} /></div>
                      </section>

                      <OrganizationCustomFields fields={organizationFields} values={newOrgCustomFields} onChange={setNewOrgCustomFields} />

                      <p className="text-xs text-text-muted">{t("contacts.add_identifier")}</p>
                      <div className="flex gap-2">
                        <button className="rounded bg-blue-600 px-3 py-1 text-xs text-white disabled:opacity-50" type="button" onClick={handleCreateOrg} disabled={!newOrgName.trim() || savingOrg}>{savingOrg ? t("common.saving") : t("common.save")}</button>
                        <button className="rounded border px-3 py-1 text-xs" type="button" onClick={() => { setCreatingOrg(false); setCreatingOrgError(""); }}>{t("common.cancel")}</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.search_or_create_organization")} value={orgSearch} onChange={(e) => setOrgSearch(e.target.value)} />
                      {selectedOrgId ? (
                        <div className="flex items-center justify-between rounded bg-surface-panel px-3 py-2 text-sm shadow-sm">
                          <span className="font-medium">{selectedOrgName || t("common.selected")}</span>
                          <button className="text-xs text-red-600" type="button" onClick={() => { setSelectedOrgId(""); setSelectedOrgName(""); }}>{t("common.remove")}</button>
                        </div>
                      ) : null}
                      {!selectedOrgId && orgSearch.trim() ? (
                        <div className="max-h-32 overflow-auto rounded-lg border bg-surface-panel shadow-sm">
                          {orgResults.map((o) => (
                            <button className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas" key={o.id} type="button" onClick={() => { setSelectedOrgId(o.id); setSelectedOrgName(o.name ?? ""); setOrgSearch(""); }}>{o.name}</button>
                          ))}
                          {orgResults.length === 0 || !orgResults.some((o) => o.name?.toLowerCase() === orgSearch.trim().toLowerCase()) ? (
                            <button className="block w-full border-t px-3 py-2 text-left text-sm font-medium text-blue-600 hover:bg-surface-canvas" type="button" onClick={() => { setNewOrgName(orgSearch.trim()); setOrgSearch(""); setCreatingOrg(true); }}>
                              + {t("common.create_organization")} "{orgSearch.trim()}"
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
                {/* Address */}
                <div className="space-y-2">
                  <label className="text-xs font-medium text-text-muted">{t("common.address")}</label>
                  <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.address")} value={contactStreet} onChange={(e) => setContactStreet(e.target.value)} />
                  <div className="grid grid-cols-2 gap-2">
                    <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("common.city")} value={contactCity} onChange={(e) => setContactCity(e.target.value)} />
                    <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("common.state")} value={contactState} onChange={(e) => setContactState(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("common.country")} value={contactCountry} onChange={(e) => setContactCountry(e.target.value)} />
                    <input className="rounded-lg border px-3 py-2 text-sm" placeholder={t("common.postal_code")} value={contactPostalCode} onChange={(e) => setContactPostalCode(e.target.value)} />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center - Lead fields */}
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          <form className="flex h-full flex-col" onSubmit={handleSubmit}>
            <div className="sticky top-0 z-10 border-b bg-surface-panel px-8 py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <input className="w-full text-xl font-semibold text-text-primary outline-none placeholder:text-text-subtle" placeholder={t("common.title") + " *"} name="title" required autoFocus />
                  {submitError ? <div className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{submitError}</div> : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button className="rounded-lg bg-action px-5 py-2 text-sm font-medium text-white" type="submit">{t("lead.create")}</button>
                  <button className="rounded-lg border px-4 py-2 text-sm text-text-muted" type="button" onClick={props.onClose}>{t("common.cancel")}</button>
                </div>
              </div>
            </div>
            <div className="flex-1 space-y-6 p-8">
              <div className="grid grid-cols-3 gap-4">
                <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.stage")} *</span>
                  <select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" value={selectedStageId} onChange={(e) => setSelectedStageId(e.target.value)}>
                    {props.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.value")}</span>
                  <input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" name="valueAmount" type="number" placeholder="0.00" />
                </label>
                <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.currency")}</span>
                  <select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" name="valueCurrency" defaultValue="BRL">
                    <option>BRL</option><option>USD</option><option>EUR</option>
                  </select>
                </label>
              </div>

              <label className="block text-sm"><span className="font-medium text-text-primary">Scheduled</span><input aria-label="Scheduled" className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" name="scheduledAt" type="datetime-local" /></label>
              <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.source")}</span>
                <input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2" name="source" placeholder="Website, referral..." />
              </label>

              <label className="block text-sm"><span className="font-medium text-text-primary">{t("common.description")}</span>
                <textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="description" rows={3} />
              </label>

              {/* Tags */}
              <section className="text-sm"><h3 className="mb-1 font-medium text-text-primary">{t("common.tags")}</h3>
                <div className="rounded-lg border border-surface-border p-2">
                  <div className="mb-2 flex flex-wrap gap-1">{tags.map((tag) => { const p = parseTag(tag); return <span className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-white" key={tag} style={{ backgroundColor: p.color }}>{p.name}<button className="ml-0.5 text-white/70 hover:text-white" type="button" onClick={() => setTags(tags.filter((t) => t !== tag))}>x</button></span>; })}</div>
                  <div className="flex gap-2">
                    <input className="min-w-0 flex-1 px-1 py-1 outline-none" value={tagQuery} onBlur={() => setTimeout(() => setTagListOpen(false), 120)} onFocus={() => setTagListOpen(true)} onChange={(e) => setTagQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(tagQuery, tagColor); } }} placeholder={t("common.search_or_create_tag")} />
                    <button className="h-6 w-6 shrink-0 rounded border" type="button" style={{ backgroundColor: tagColor }} onClick={() => setShowTagColorPicker(!showTagColorPicker)} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">{[{ name: "hot", color: "#ef4444" }, { name: "warm", color: "#f59e0b" }, { name: "cold", color: "#3b82f6" }].map((item) => { const tag = formatTag(item.name, item.color); const active = tags.includes(tag) || tags.some((t) => parseTag(t).name.toLowerCase() === item.name); return <button className={`rounded-full px-2.5 py-1 text-xs font-medium text-white ${active ? "opacity-50" : ""}`} disabled={active} key={item.name} style={{ backgroundColor: item.color }} type="button" onClick={() => addTag(tag)}>{item.name}</button>; })}</div>
                  {showTagColorPicker ? <div className="mt-2 flex flex-wrap gap-1 border-t pt-2">{presetColors.map((c) => <button className="h-5 w-5 rounded-full border-2" key={c} type="button" style={{ backgroundColor: c, borderColor: c === tagColor ? "#000" : "transparent" }} onClick={() => { setTagColor(c); setShowTagColorPicker(false); }} />)}</div> : null}
                  {tagListOpen ? <div className="mt-2 max-h-[108px] overflow-y-auto space-y-1 rounded border border-surface-border bg-surface-panel p-1 text-sm shadow-sm">{tagSuggestions.filter((item) => !tags.includes(item.tag)).map((item) => <button className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-surface-canvas" key={item.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addTag(item.tag)}><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} /><span className="truncate">{item.name}</span></button>)}{tagSuggestions.length === 0 ? <div className="px-2 py-2 text-xs text-text-subtle">{t("common.no_pipeline_tags_found")}</div> : null}{tagQuery.trim() && !tagSuggestions.some((item) => item.name.toLowerCase() === tagQuery.trim().toLowerCase()) ? <button className="block w-full rounded border border-dashed px-2 py-1 text-left font-medium" type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void createAndAddTag(tagQuery, tagColor)}>+ {t("common.create")} "{tagQuery.trim()}"</button> : null}</div> : null}
                </div>
              </section>
            </div>
          </form>
        </div>

        {/* Right - Owner & stage */}
        <div className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-surface-border bg-surface-canvas">
          <div className="sticky top-0 border-b bg-surface-panel px-5 py-4">
            <h2 className="text-sm font-semibold text-text-primary">{t("lead.move")}</h2>
          </div>
          <div className="flex-1 space-y-4 p-5">
            {/* Owner */}
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.owner")}</h4>
              {showOwnerSearch ? (
                <div>
                  <input className="w-full rounded-lg border px-3 py-2 text-sm" placeholder={t("common.search_members")} value={ownerSearch} onChange={(e) => setOwnerSearch(e.target.value)} autoFocus />
                  <div className="mt-1 max-h-40 overflow-auto rounded-lg border bg-surface-panel shadow-sm">
                    {filteredMembers.map((m) => (
                      <button className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-canvas" key={m.membership.id} type="button" onClick={() => { setSelectedOwner(m.membership.id); setOwnerSearch(""); setShowOwnerSearch(false); }}>
                        {m.user.name ?? m.user.email ?? m.membership.id.slice(0, 8)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-lg border bg-surface-panel px-3 py-2 text-sm">
                  <span>{selectedOwner ? (members.find((m) => m.membership.id === selectedOwner)?.user.name ?? t("common.selected")) : t("common.not_assigned")}</span>
                  {selectedOwner ? <button className="text-xs text-red-600" type="button" onClick={() => setSelectedOwner("")}>{t("common.remove")}</button> : null}
                  <button className="text-xs text-blue-600" type="button" onClick={() => setShowOwnerSearch(true)}>{selectedOwner ? t("common.edit") : t("common.search")}</button>
                </div>
              )}
              {props.pipeline?.visibility === "personal" ? <p className="mt-2 text-xs text-text-muted">Visível para você e administradores.</p> : null}
            </section>

            {/* Pipeline stages */}
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{t("common.stage")}</h4>
              <div className="space-y-1">
                {props.stages.map((stage) => (
                  <button className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${selectedStageId === stage.id ? "bg-blue-100 font-semibold text-blue-800" : "hover:bg-surface-panel-muted text-text-primary"}`} key={stage.id} type="button" onClick={() => setSelectedStageId(stage.id)}>
                    <div className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color ?? "#94a3b8" }} />
                    <span className="flex-1">{stage.name}</span>
                    {stage.isProtected ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-700">{stage.type}</span> : null}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

function OrganizationCustomFields(props: { fields: FieldDefinition[]; onChange: (values: Record<string, unknown>) => void; values: Record<string, unknown> }) {
  const fields = props.fields.filter((field) => !field.isSystem);
  if (fields.length === 0) return null;
  function update(key: string, value: unknown) { props.onChange({ ...props.values, [key]: value }); }
  return (
    <section className="space-y-2">
      <label className="text-xs font-medium text-text-muted">Custom fields</label>
      {fields.map((field) => {
        const value = props.values[field.key];
        if (field.dataType === "boolean") return <label className="flex items-center gap-2 text-xs" key={field.id}><input checked={value === true} type="checkbox" onChange={(e) => update(field.key, e.target.checked)} />{field.label}</label>;
        if (field.dataType === "select") return <select className="w-full rounded border px-2 py-1 text-sm" key={field.id} value={typeof value === "string" ? value : ""} required={field.isRequired} onChange={(e) => update(field.key, e.target.value)}><option value="">{field.label}</option>{fieldOptions(field).map((option) => <option key={option} value={option}>{option}</option>)}</select>;
        return <input className="w-full rounded border px-2 py-1 text-sm" key={field.id} placeholder={field.label} required={field.isRequired} type={field.dataType === "number" ? "number" : field.dataType === "date" ? "date" : "text"} value={value == null ? "" : String(value)} onChange={(e) => update(field.key, field.dataType === "number" && e.target.value ? Number(e.target.value) : e.target.value)} />;
      })}
    </section>
  );
}

function normalizeEmailState(rows: EmailRow[]): EmailRow[] {
  const filled = rows.filter((row) => row.email.trim()).map((row) => ({ ...row, email: row.email.trim().toLowerCase() }));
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
  const filled = rows.filter((row) => row.phone.trim()).map((row) => ({ ...row, phone: row.phone.trim() }));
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
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0)));
}

function fieldOptions(field: FieldDefinition) {
  return Array.isArray(field.options) ? field.options.map(String) : [];
}

function isSupportedField(field: FieldDefinition) {
  return ["text", "number", "date", "boolean", "select"].includes(field.dataType);
}

function getApiErrorMessage(payload: unknown) {
  if (payload && typeof payload === "object" && "error" in payload) return String((payload as { error?: unknown }).error);
  if (payload && typeof payload === "object" && "message" in payload) return String((payload as { message?: unknown }).message);
  return "Request failed";
}
