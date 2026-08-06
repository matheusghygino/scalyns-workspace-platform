import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface VendorRecord {
  id: string;
  displayName: string;
  vendorType: "person" | "company";
  status: "active" | "inactive" | "archived";
  crmOrganizationId: string | null;
  crmContactId: string | null;
  legalName: string | null;
  taxId: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  billingAddress: string | null;
  notes: string | null;
}

interface CrmOrgRecord { id: string; name: string; primaryEmail: string | null; primaryPhone: string | null }
interface CrmContactRecord { id: string; fullName: string | null; primaryEmail: string | null; primaryPhone: string | null }

type StatusFilter = "all" | "active" | "inactive";
type TypeFilter = "all" | "person" | "company";

export function VendorsPage(props: { workspaceId: string }) {
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ total: 0, active: 0, inactive: 0 });
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(null);
  const [editingVendor, setEditingVendor] = useState<VendorRecord | null>(null);
  const [detailVendor, setDetailVendor] = useState<VendorRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<VendorRecord | null>(null);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, typeFilter, page]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (typeFilter !== "all") params.set("vendorType", typeFilter);
      params.set("page", String(page));
      params.set("limit", String(limit));
      const response = await fetchJson(`/erp/vendors?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load vendors");
      setVendors(payload.vendors ?? []);
      setTotal(payload.total ?? 0);
      setCounts(payload.counts ?? { total: 0, active: 0, inactive: 0 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load vendors");
    } finally {
      setLoading(false);
    }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("erp.vendors.list_title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("erp.vendors.list_description")}</p>
        </div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => { setEditingVendor(null); setDrawer("create"); }} type="button">
          {t("erp.vendors.new")}
        </button>
      </div>

      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}

      <div className="grid gap-4 sm:grid-cols-3">
        {[{ label: t("erp.vendors.total"), value: counts.total }, { label: t("erp.vendors.active"), value: counts.active }, { label: t("erp.vendors.inactive"), value: counts.inactive }].map((card) => (
          <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm" key={card.label}>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.vendors.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as TypeFilter); setPage(1); }}>
          <option value="all">{t("erp.vendors.type_all")}</option>
          <option value="company">{t("erp.vendors.company")}</option>
          <option value="person">{t("erp.vendors.person")}</option>
        </select>
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as StatusFilter); setPage(1); }}>
          <option value="all">{t("erp.vendors.filter_all")}</option>
          <option value="active">{t("erp.vendors.active")}</option>
          <option value="inactive">{t("erp.vendors.inactive")}</option>
        </select>
      </div>

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : vendors.length === 0 ? (
        <EmptyState onNew={() => { setEditingVendor(null); setDrawer("create"); }} />
      ) : (
        <>
          <VendorTable vendors={vendors} onArchive={setArchiveTarget} onEdit={(v) => { setEditingVendor(v); setDrawer("edit"); }} onView={setDetailVendor} />
          <VendorCards vendors={vendors} onView={setDetailVendor} />
          {totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}
        </>
      )}

      {(drawer === "create" || drawer === "edit") && <VendorFormDrawer workspaceId={props.workspaceId} vendor={drawer === "edit" ? editingVendor : null} onClose={() => { setDrawer(null); setEditingVendor(null); }} onSaved={() => { setDrawer(null); setEditingVendor(null); void loadAll(); setSuccess(t(drawer === "create" ? "erp.vendors.created" : "erp.vendors.updated")); }} />}
      {detailVendor && <VendorDetailDrawer vendor={detailVendor} onClose={() => setDetailVendor(null)} onEdit={(v) => { setDetailVendor(null); setEditingVendor(v); setDrawer("edit"); }} />}
      {archiveTarget && <ConfirmArchiveModal vendorName={archiveTarget.displayName} onCancel={() => setArchiveTarget(null)} onConfirm={async () => {
        try {
          const response = await fetchJson(`/erp/vendors/${archiveTarget.id}`, { method: "DELETE", csrf: true, workspaceId: props.workspaceId });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.message ?? "Failed to archive");
          setArchiveTarget(null);
          setSuccess(t("erp.vendors.archived"));
          void loadAll();
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Failed to archive");
          setArchiveTarget(null);
        }
      }} />}
    </div>
  );
}

function VendorTable(props: { vendors: VendorRecord[]; onView: (v: VendorRecord) => void; onEdit: (v: VendorRecord) => void; onArchive: (v: VendorRecord) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block">
      <table className="w-full text-left text-sm">
        <thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.vendors.display_name")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.type")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.primary_email")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.primary_phone")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.tax_id")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.status")}</th><th className="px-4 py-3 font-medium">{t("erp.vendors.crm_link")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{props.vendors.map((vendor) => <tr className="hover:bg-slate-50" key={vendor.id}><td className="px-4 py-3 font-medium text-slate-900">{vendor.displayName}</td><td className="px-4 py-3"><TypeBadge type={vendor.vendorType} /></td><td className="px-4 py-3 text-slate-600">{vendor.primaryEmail || "-"}</td><td className="px-4 py-3 text-slate-600">{vendor.primaryPhone || "-"}</td><td className="px-4 py-3 text-slate-600">{vendor.taxId || "-"}</td><td className="px-4 py-3"><StatusBadge status={vendor.status} /></td><td className="px-4 py-3 text-slate-600">{vendor.crmOrganizationId || vendor.crmContactId ? t("erp.vendors.linked") : t("erp.vendors.not_linked")}</td><td className="px-4 py-3"><RowActions onArchive={() => props.onArchive(vendor)} onEdit={() => props.onEdit(vendor)} onView={() => props.onView(vendor)} /></td></tr>)}</tbody>
      </table>
    </div>
  );
}

function VendorCards(props: { vendors: VendorRecord[]; onView: (v: VendorRecord) => void }) {
  return <div className="space-y-3 md:hidden">{props.vendors.map((vendor) => <div className="rounded-panel border border-surface-border bg-white p-4 shadow-sm" key={vendor.id}><div className="flex items-start justify-between"><div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{vendor.displayName}</p><div className="mt-1"><TypeBadge type={vendor.vendorType} /></div><p className="mt-0.5 truncate text-sm text-slate-500">{vendor.primaryEmail || vendor.primaryPhone || "-"}</p></div><StatusBadge status={vendor.status} /></div><div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3"><span className="text-xs text-slate-500">{vendor.crmOrganizationId || vendor.crmContactId ? t("erp.vendors.linked") : t("erp.vendors.not_linked")}</span><button className="text-sm font-medium text-slate-600 hover:text-slate-950" onClick={() => props.onView(vendor)} type="button">{t("common.view")}</button></div></div>)}</div>;
}

function VendorFormDrawer(props: { workspaceId: string; vendor: VendorRecord | null; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [vendorType, setVendorType] = useState<"person" | "company">(props.vendor?.vendorType ?? "company");
  const [crmSearch, setCrmSearch] = useState("");
  const [crmResults, setCrmResults] = useState<CrmOrgRecord[]>([]);
  const [selectedCrmOrg, setSelectedCrmOrg] = useState<CrmOrgRecord | null>(props.vendor?.crmOrganizationId ? { id: props.vendor.crmOrganizationId, name: "Linked CRM", primaryEmail: null, primaryPhone: null } : null);
  const [crmContactSearch, setCrmContactSearch] = useState("");
  const [crmContactResults, setCrmContactResults] = useState<CrmContactRecord[]>([]);
  const [selectedCrmContact, setSelectedCrmContact] = useState<CrmContactRecord | null>(props.vendor?.crmContactId ? { id: props.vendor.crmContactId, fullName: "Linked CRM", primaryEmail: null, primaryPhone: null } : null);

  async function searchCrmOrganizations(q: string) {
    if (!q.trim()) { setCrmResults([]); return; }
    try { const response = await fetchJson(`/organizations?search=${encodeURIComponent(q)}&limit=5`, { workspaceId: props.workspaceId }); const payload = await response.json(); if (response.ok) setCrmResults(payload.organizations ?? []); } catch { /* ignore */ }
  }

  async function searchCrmContacts(q: string) {
    if (!q.trim()) { setCrmContactResults([]); return; }
    try { const response = await fetchJson(`/contacts/search?q=${encodeURIComponent(q)}&limit=5`, { workspaceId: props.workspaceId }); const payload = await response.json(); if (response.ok) setCrmContactResults((payload.contacts ?? []).map((row: { contact: CrmContactRecord }) => row.contact)); } catch { /* ignore */ }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get("displayName") ?? "").trim();
    if (!displayName) { setError(t("erp.vendors.display_name_required")); setSaving(false); return; }
    const payload: Record<string, unknown> = { displayName, vendorType, status: form.get("status") ?? "active" };
    for (const field of ["legalName", "taxId", "primaryEmail", "primaryPhone", "billingAddress", "notes"]) {
      const value = String(form.get(field) ?? "").trim();
      if (value) payload[field] = value;
    }
    if (vendorType === "company") payload.crmContactId = "";
    if (vendorType === "person") payload.crmOrganizationId = "";
    if (vendorType === "company" && selectedCrmOrg) payload.crmOrganizationId = selectedCrmOrg.id;
    if (vendorType === "person" && selectedCrmContact) payload.crmContactId = selectedCrmContact.id;
    const vendorId = props.vendor?.id;
    try {
      const response = await fetchJson(vendorId ? `/erp/vendors/${vendorId}` : "/erp/vendors", { body: payload, csrf: true, method: vendorId ? "PATCH" : "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save");
      props.onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl"><DrawerHeader title={props.vendor ? t("erp.vendors.edit") : t("erp.vendors.new")} onClose={props.onClose} />{error && <Banner variant="error" message={error} onClose={() => setError("")} />}<form className="space-y-5" onSubmit={handleSubmit}><div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("common.contact")}</h3><div><span className="mb-2 block text-sm font-medium text-slate-700">{t("erp.vendors.type")}</span><div className="grid gap-2 sm:grid-cols-2"><TypeButton active={vendorType === "company"} description={t("erp.vendors.company_description")} label={t("erp.vendors.company")} onClick={() => { setVendorType("company"); setSelectedCrmContact(null); }} /><TypeButton active={vendorType === "person"} description={t("erp.vendors.person_description")} label={t("erp.vendors.person")} onClick={() => { setVendorType("person"); setSelectedCrmOrg(null); }} /></div></div><div className="grid gap-4 sm:grid-cols-2"><Field label={t("erp.vendors.display_name")} name="displayName" required defaultValue={props.vendor?.displayName} /><Field label={t("erp.vendors.legal_name")} name="legalName" defaultValue={props.vendor?.legalName} /><Field label={t("erp.vendors.tax_id")} name="taxId" defaultValue={props.vendor?.taxId} /><Field label={t("erp.vendors.primary_email")} name="primaryEmail" type="email" defaultValue={props.vendor?.primaryEmail} /><Field label={t("erp.vendors.primary_phone")} name="primaryPhone" defaultValue={props.vendor?.primaryPhone} /></div></div><div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("common.address")}</h3><Field label={t("erp.vendors.billing_address")} name="billingAddress" defaultValue={props.vendor?.billingAddress} /></div><CrmLinkBlock crmContactResults={crmContactResults} crmContactSearch={crmContactSearch} crmResults={crmResults} crmSearch={crmSearch} entityType={vendorType} onContactSearch={(v) => { setCrmContactSearch(v); void searchCrmContacts(v); }} onOrganizationSearch={(v) => { setCrmSearch(v); void searchCrmOrganizations(v); }} selectedCrmContact={selectedCrmContact} selectedCrmOrg={selectedCrmOrg} setSelectedCrmContact={setSelectedCrmContact} setSelectedCrmOrg={setSelectedCrmOrg} /><div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.vendors.status")}</h3><select className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.vendor?.status ?? "active"} name="status"><option value="active">{t("erp.vendors.active")}</option><option value="inactive">{t("erp.vendors.inactive")}</option></select></div><div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.vendors.notes")}</h3><textarea className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.vendor?.notes ?? ""} name="notes" rows={3} /></div><div className="flex items-center justify-end gap-3 border-t border-surface-border pt-5"><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button></div></form></div></div>;
}

function VendorDetailDrawer(props: { vendor: VendorRecord; onClose: () => void; onEdit: (v: VendorRecord) => void }) {
  const { vendor } = props;
  return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-xl overflow-auto bg-white p-6 shadow-xl"><DrawerHeader title={t("erp.vendors.view")} onClose={props.onClose} /><div className="space-y-6"><div><h3 className="text-2xl font-semibold tracking-tight text-slate-900">{vendor.displayName}</h3><div className="mt-2 flex flex-wrap gap-2"><TypeBadge type={vendor.vendorType} /><StatusBadge status={vendor.status} /></div></div><div className="grid gap-4 sm:grid-cols-2"><DetailField label={t("erp.vendors.legal_name")} value={vendor.legalName} /><DetailField label={t("erp.vendors.tax_id")} value={vendor.taxId} /><DetailField label={t("erp.vendors.primary_email")} value={vendor.primaryEmail} /><DetailField label={t("erp.vendors.primary_phone")} value={vendor.primaryPhone} /></div><DetailField label={t("erp.vendors.billing_address")} value={vendor.billingAddress} /><DetailField label={t("erp.vendors.crm_link")} value={vendor.crmOrganizationId || vendor.crmContactId ? t("erp.vendors.linked") : t("erp.vendors.not_linked")} />{vendor.notes && <DetailField label={t("erp.vendors.notes")} value={vendor.notes} />}<div><h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.payments")}</h4><div className="rounded-panel border border-surface-border bg-slate-50 p-4"><div className="grid gap-3 sm:grid-cols-3"><FinanceMetric label={t("erp.vendors.open_payables")} value="R$ 0,00" /><FinanceMetric label={t("erp.vendors.overdue_payables")} value="R$ 0,00" danger /><FinanceMetric label={t("erp.vendors.total_paid")} value="R$ 0,00" success /></div></div></div><div className="flex items-center gap-3 border-t border-surface-border pt-5"><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => props.onEdit(vendor)} type="button">{t("common.edit")}</button></div></div></div></div>;
}

function CrmLinkBlock(props: { crmContactResults: CrmContactRecord[]; crmContactSearch: string; crmResults: CrmOrgRecord[]; crmSearch: string; entityType: "person" | "company"; onContactSearch: (v: string) => void; onOrganizationSearch: (v: string) => void; selectedCrmContact: CrmContactRecord | null; selectedCrmOrg: CrmOrgRecord | null; setSelectedCrmContact: (v: CrmContactRecord | null) => void; setSelectedCrmOrg: (v: CrmOrgRecord | null) => void }) {
  if (props.entityType === "company") return <div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.vendors.crm_organization")}</h3><CrmPicker current={props.selectedCrmOrg?.name ?? null} items={props.crmResults.map((org) => ({ id: org.id, label: org.name, sublabel: org.primaryEmail }))} onRemove={() => props.setSelectedCrmOrg(null)} onSearch={props.onOrganizationSearch} onSelect={(id) => props.setSelectedCrmOrg(props.crmResults.find((org) => org.id === id) ?? null)} placeholder={t("common.search_organizations")} search={props.crmSearch} /></div>;
  return <div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.vendors.crm_contact")}</h3><CrmPicker current={props.selectedCrmContact?.fullName ?? props.selectedCrmContact?.primaryEmail ?? null} items={props.crmContactResults.map((contact) => ({ id: contact.id, label: contact.fullName ?? contact.primaryEmail ?? "CRM contact", sublabel: contact.primaryEmail }))} onRemove={() => props.setSelectedCrmContact(null)} onSearch={props.onContactSearch} onSelect={(id) => props.setSelectedCrmContact(props.crmContactResults.find((contact) => contact.id === id) ?? null)} placeholder={t("common.search_contacts")} search={props.crmContactSearch} /></div>;
}

function CrmPicker(props: { current: string | null; items: Array<{ id: string; label: string; sublabel?: string | null }>; onRemove: () => void; onSearch: (v: string) => void; onSelect: (id: string) => void; placeholder: string; search: string }) {
  if (props.current) return <div className="flex items-center justify-between rounded-lg border border-surface-border bg-slate-50 px-3 py-2"><span className="text-sm text-slate-700">{props.current}</span><button className="text-xs text-red-600 hover:text-red-700" onClick={props.onRemove} type="button">{t("common.remove")}</button></div>;
  return <div><input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm" placeholder={props.placeholder} type="text" value={props.search} onChange={(e) => props.onSearch(e.target.value)} />{props.items.length > 0 && <ul className="mt-1 max-h-40 overflow-auto rounded-lg border border-surface-border bg-white shadow-sm">{props.items.map((item) => <li key={item.id}><button className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => props.onSelect(item.id)} type="button"><span className="font-medium text-slate-900">{item.label}</span>{item.sublabel && <span className="ml-2 text-slate-500">{item.sublabel}</span>}</button></li>)}</ul>}<p className="mt-1 text-xs text-slate-400">{t("common.link_existing")}</p></div>;
}

function EmptyState(props: { onNew: () => void }) { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold text-slate-950">{t("erp.vendors.no_vendors_title")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.vendors.no_vendors_description")}</p><button className="mt-4 rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={props.onNew} type="button">{t("erp.vendors.create_first")}</button></div></div>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>; }
function DrawerHeader(props: { title: string; onClose: () => void }) { return <div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{props.title}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button></div>; }
function ConfirmArchiveModal(props: { vendorName: string; onConfirm: () => void; onCancel: () => void }) { return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-6"><section className="max-h-[90vh] w-full max-w-md overflow-auto rounded-panel bg-white p-6 shadow-2xl"><h2 className="text-lg font-semibold text-slate-950">{t("erp.vendors.confirm_archive")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.vendors.confirm_archive_description")}</p><p className="mt-3 text-sm font-medium text-slate-700">{props.vendorName}</p><div className="mt-6 flex items-center justify-end gap-3"><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600" onClick={props.onCancel} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700" onClick={props.onConfirm} type="button">{t("common.archive")}</button></div></section></div>; }
function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>; }
function StatusBadge(props: { status: string }) { const colors: Record<string, string> = { active: "bg-green-100 text-green-800", inactive: "bg-slate-100 text-slate-600", archived: "bg-red-100 text-red-600" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>{t(`erp.vendors.${props.status}`)}</span>; }
function TypeBadge(props: { type: "person" | "company" }) { const colors = props.type === "company" ? "bg-blue-100 text-blue-800" : "bg-violet-100 text-violet-800"; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors}`}>{t(`erp.vendors.${props.type}`)}</span>; }
function RowActions(props: { onView: () => void; onEdit: () => void; onArchive: () => void }) { return <div className="flex justify-end gap-2"><button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onView} type="button">{t("common.view")}</button><button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onEdit} type="button">{t("common.edit")}</button><button className="text-sm text-red-600 hover:text-red-700" onClick={props.onArchive} type="button">{t("common.archive")}</button></div>; }
function TypeButton(props: { active: boolean; description: string; label: string; onClick: () => void }) { return <button className={`rounded-xl border px-4 py-3 text-left text-sm ${props.active ? "border-slate-900 bg-slate-900 text-white" : "border-surface-border text-slate-700 hover:bg-slate-50"}`} onClick={props.onClick} type="button"><span className="block font-semibold">{props.label}</span><span className="block text-xs opacity-75">{props.description}</span></button>; }
function Field(props: { defaultValue?: string | null; label: string; name: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}{props.required ? " *" : ""}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.defaultValue ?? ""} name={props.name} required={props.required} type={props.type ?? "text"} /></label>; }
function DetailField(props: { label: string; value: string | null | undefined }) { return <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className="mt-0.5 text-sm text-slate-900">{props.value || "-"}</p></div>; }
function FinanceMetric(props: { danger?: boolean; label: string; success?: boolean; value: string }) { return <div><p className="text-xs text-slate-500">{props.label}</p><p className={`text-lg font-semibold ${props.danger ? "text-red-600" : props.success ? "text-green-600" : "text-slate-900"}`}>{props.value}</p></div>; }
