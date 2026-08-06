import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface CustomerRecord {
  id: string;
  displayName: string;
  customerType: "person" | "company";
  status: "active" | "inactive" | "archived";
  crmOrganizationId: string | null;
  crmContactId: string | null;
  billingName: string | null;
  taxId: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CrmOrgRecord {
  id: string;
  name: string;
  domain: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
}

interface CrmContactRecord {
  id: string;
  fullName: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
}

type StatusFilter = "all" | "active" | "inactive";
type TypeFilter = "all" | "person" | "company";

export function CustomersPage(props: { workspaceId: string }) {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ total: 0, active: 0, inactive: 0 });
  const limit = 25;

  const [drawer, setDrawer] = useState<"create" | "edit" | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [detailCustomer, setDetailCustomer] = useState<CustomerRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CustomerRecord | null>(null);

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, typeFilter, page]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (typeFilter !== "all") params.set("customerType", typeFilter);
      params.set("page", String(page));
      params.set("limit", String(limit));

      const response = await fetchJson(`/erp/customers?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load customers");

      setCustomers(payload.customers ?? []);
      setTotal(payload.total ?? 0);
      setCounts(payload.counts ?? { total: 0, active: 0, inactive: 0 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load customers");
    } finally {
      setLoading(false);
    }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("erp.customers.list_title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("erp.customers.list_description")}</p>
        </div>
        <button
          className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          onClick={() => { setEditingCustomer(null); setDrawer("create"); }}
          type="button"
        >
          {t("erp.customers.new")}
        </button>
      </div>

      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}

      <SummaryCards counts={counts} />

      <FilterBar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        statusFilter={statusFilter}
        onStatusChange={(v) => { setStatusFilter(v); setPage(1); }}
        typeFilter={typeFilter}
        onTypeChange={(v) => { setTypeFilter(v); setPage(1); }}
      />

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        </div>
      ) : customers.length === 0 ? (
        <EmptyState onNew={() => { setEditingCustomer(null); setDrawer("create"); }} />
      ) : (
        <>
          <DesktopTable
            customers={customers}
            onView={(c) => setDetailCustomer(c)}
            onEdit={(c) => { setEditingCustomer(c); setDrawer("edit"); }}
            onArchive={(c) => setArchiveTarget(c)}
          />
          <MobileCards
            customers={customers}
            onView={(c) => setDetailCustomer(c)}
          />
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}

      {(drawer === "create" || drawer === "edit") && (
        <CustomerFormDrawer
          workspaceId={props.workspaceId}
          customer={drawer === "edit" ? editingCustomer : null}
          onClose={() => { setDrawer(null); setEditingCustomer(null); }}
          onSaved={() => { setDrawer(null); setEditingCustomer(null); void loadAll(); setSuccess(t(drawer === "create" ? "erp.customers.created" : "erp.customers.updated")); }}
        />
      )}

      {detailCustomer && (
        <CustomerDetailDrawer
          customer={detailCustomer}
          onClose={() => setDetailCustomer(null)}
          onEdit={(c) => { setDetailCustomer(null); setEditingCustomer(c); setDrawer("edit"); }}
        />
      )}

      {archiveTarget && (
        <ConfirmArchiveModal
          customerName={archiveTarget.displayName}
          onConfirm={async () => {
            try {
              const response = await fetchJson(`/erp/customers/${archiveTarget.id}`, { method: "DELETE", csrf: true, workspaceId: props.workspaceId });
              const payload = await response.json();
              if (!response.ok) throw new Error(payload.message ?? "Failed to archive");
              setArchiveTarget(null);
              setSuccess(t("erp.customers.archived"));
              void loadAll();
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Failed to archive");
              setArchiveTarget(null);
            }
          }}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </div>
  );
}

function SummaryCards(props: { counts: { total: number; active: number; inactive: number } }) {
  const cards = [
    { label: t("erp.customers.total"), value: props.counts.total },
    { label: t("erp.customers.active"), value: props.counts.active },
    { label: t("erp.customers.inactive"), value: props.counts.inactive },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {cards.map((card) => (
        <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm" key={card.label}>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{card.value}</p>
        </div>
      ))}
    </div>
  );
}

function FilterBar(props: {
  search: string;
  onSearchChange: (v: string) => void;
  statusFilter: StatusFilter;
  onStatusChange: (v: StatusFilter) => void;
  typeFilter: TypeFilter;
  onTypeChange: (v: TypeFilter) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]"
        placeholder={t("erp.customers.search_placeholder")}
        type="text"
        value={props.search}
        onChange={(e) => props.onSearchChange(e.target.value)}
      />
      <select
        className="rounded-lg border border-surface-border px-3 py-2 text-sm"
        value={props.typeFilter}
        onChange={(e) => props.onTypeChange(e.target.value as TypeFilter)}
      >
        <option value="all">{t("erp.customers.type_all")}</option>
        <option value="company">{t("erp.customers.company")}</option>
        <option value="person">{t("erp.customers.person")}</option>
      </select>
      <select
        className="rounded-lg border border-surface-border px-3 py-2 text-sm"
        value={props.statusFilter}
        onChange={(e) => props.onStatusChange(e.target.value as StatusFilter)}
      >
        <option value="all">{t("erp.customers.filter_all")}</option>
        <option value="active">{t("erp.customers.active")}</option>
        <option value="inactive">{t("erp.customers.inactive")}</option>
      </select>
    </div>
  );
}

function DesktopTable(props: {
  customers: CustomerRecord[];
  onView: (c: CustomerRecord) => void;
  onEdit: (c: CustomerRecord) => void;
  onArchive: (c: CustomerRecord) => void;
}) {
  return (
    <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-4 py-3 font-medium">{t("erp.customers.display_name")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.type")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.primary_email")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.primary_phone")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.tax_id")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.status")}</th>
            <th className="px-4 py-3 font-medium">{t("erp.customers.crm_link")}</th>
            <th className="px-4 py-3 font-medium">{t("common.actions")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.customers.map((customer) => (
            <tr className="hover:bg-slate-50" key={customer.id}>
              <td className="px-4 py-3 font-medium text-slate-900">{customer.displayName}</td>
              <td className="px-4 py-3"><CustomerTypeBadge type={customer.customerType} /></td>
              <td className="px-4 py-3 text-slate-600">{customer.primaryEmail || "-"}</td>
              <td className="px-4 py-3 text-slate-600">{customer.primaryPhone || "-"}</td>
              <td className="px-4 py-3 text-slate-600">{customer.taxId || "-"}</td>
              <td className="px-4 py-3"><StatusBadge status={customer.status} /></td>
              <td className="px-4 py-3 text-slate-600">{customer.crmOrganizationId || customer.crmContactId ? t("erp.customers.linked") : t("erp.customers.not_linked")}</td>
              <td className="px-4 py-3">
                <RowActions
                  onView={() => props.onView(customer)}
                  onEdit={() => props.onEdit(customer)}
                  onArchive={() => props.onArchive(customer)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MobileCards(props: {
  customers: CustomerRecord[];
  onView: (c: CustomerRecord) => void;
}) {
  return (
    <div className="space-y-3 md:hidden">
      {props.customers.map((customer) => (
        <div className="rounded-panel border border-surface-border bg-white p-4 shadow-sm" key={customer.id}>
          <div className="flex items-start justify-between">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-slate-900">{customer.displayName}</p>
              <div className="mt-1"><CustomerTypeBadge type={customer.customerType} /></div>
              <p className="mt-0.5 truncate text-sm text-slate-500">{customer.primaryEmail || customer.primaryPhone || "-"}</p>
              <p className="mt-0.5 text-xs text-slate-400">{customer.taxId ? `Tax ID: ${customer.taxId}` : ""}</p>
            </div>
            <StatusBadge status={customer.status} />
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">
              {customer.crmOrganizationId || customer.crmContactId ? t("erp.customers.linked") : t("erp.customers.not_linked")}
            </span>
            <button
              className="text-sm font-medium text-slate-600 hover:text-slate-950"
              onClick={() => props.onView(customer)}
              type="button"
            >
              {t("common.view")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyState(props: { onNew: () => void }) {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="text-center">
        <h3 className="text-lg font-semibold text-slate-950">{t("erp.customers.no_customers_title")}</h3>
        <p className="mt-1 text-sm text-slate-500">{t("erp.customers.no_customers_description")}</p>
        <button
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          onClick={props.onNew}
          type="button"
        >
          {t("erp.customers.create_first")}
        </button>
      </div>
    </div>
  );
}

function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) {
  if (props.totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-2 pt-2">
      <button
        className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40"
        disabled={props.page <= 1}
        onClick={() => props.onPageChange(props.page - 1)}
        type="button"
      >
        &larr;
      </button>
      <span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span>
      <button
        className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40"
        disabled={props.page >= props.totalPages}
        onClick={() => props.onPageChange(props.page + 1)}
        type="button"
      >
        &rarr;
      </button>
    </div>
  );
}

function CustomerFormDrawer(props: {
  workspaceId: string;
  customer: CustomerRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [customerType, setCustomerType] = useState<"person" | "company">(props.customer?.customerType ?? "company");
  const [crmSearch, setCrmSearch] = useState("");
  const [crmResults, setCrmResults] = useState<CrmOrgRecord[]>([]);
  const [selectedCrmOrg, setSelectedCrmOrg] = useState<CrmOrgRecord | null>(null);
  const [crmContactSearch, setCrmContactSearch] = useState("");
  const [crmContactResults, setCrmContactResults] = useState<CrmContactRecord[]>([]);
  const [selectedCrmContact, setSelectedCrmContact] = useState<CrmContactRecord | null>(null);

  async function searchCrmOrganizations(q: string) {
    if (!q.trim()) { setCrmResults([]); return; }
    try {
      const response = await fetchJson(`/organizations?search=${encodeURIComponent(q)}&limit=5`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok) setCrmResults(payload.organizations ?? []);
    } catch { /* ignore */ }
  }

  async function searchCrmContacts(q: string) {
    if (!q.trim()) { setCrmContactResults([]); return; }
    try {
      const response = await fetchJson(`/contacts/search?q=${encodeURIComponent(q)}&limit=5`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok) {
        setCrmContactResults((payload.contacts ?? []).map((row: { contact: CrmContactRecord }) => row.contact));
      }
    } catch { /* ignore */ }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");

    const form = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = {};

    const displayName = String(form.get("displayName") ?? "").trim();
    if (!displayName) { setError(t("erp.customers.display_name_required")); setSaving(false); return; }
    payload.displayName = displayName;
    payload.customerType = customerType;

    const fields = ["billingName", "taxId", "primaryEmail", "primaryPhone", "billingAddress", "shippingAddress", "notes"];
    for (const field of fields) {
      const value = String(form.get(field) ?? "").trim();
      if (value) payload[field] = value;
    }

    payload.status = form.get("status") ?? "active";

    if (customerType === "company") {
      payload.crmContactId = "";
    }

    if (customerType === "person") {
      payload.crmOrganizationId = "";
    }

    if (customerType === "company" && selectedCrmOrg) {
      payload.crmOrganizationId = selectedCrmOrg.id;
    }

    if (customerType === "person" && selectedCrmContact) {
      payload.crmContactId = selectedCrmContact.id;
    }

    const customerId = props.customer?.id;
    const isEdit = !!customerId;
    const url = isEdit ? `/erp/customers/${customerId}` : "/erp/customers";
    const method = isEdit ? "PATCH" : "POST";

    try {
      const response = await fetchJson(url, { body: payload, csrf: true, method, workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save");
      props.onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (props.customer?.crmOrganizationId) {
      setSelectedCrmOrg({ id: props.customer.crmOrganizationId, name: "Linked CRM", domain: null, primaryEmail: null, primaryPhone: null });
    }
    if (props.customer?.crmContactId) {
      setSelectedCrmContact({ id: props.customer.crmContactId, fullName: "Linked CRM", primaryEmail: null, primaryPhone: null });
    }
  }, [props.customer]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30">
      <div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{props.customer ? t("erp.customers.edit") : t("erp.customers.new")}</h2>
          <button
            className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900"
            onClick={props.onClose}
            type="button"
          >
            {t("common.close")}
          </button>
        </div>

        {error && <Banner variant="error" message={error} onClose={() => setError("")} />}

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("common.contact")}</h3>
            <div>
              <span className="mb-2 block text-sm font-medium text-slate-700">{t("erp.customers.type")}</span>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  className={`rounded-xl border px-4 py-3 text-left text-sm ${customerType === "company" ? "border-slate-900 bg-slate-900 text-white" : "border-surface-border text-slate-700 hover:bg-slate-50"}`}
                  onClick={() => { setCustomerType("company"); setSelectedCrmContact(null); }}
                  type="button"
                >
                  <span className="block font-semibold">{t("erp.customers.company")}</span>
                  <span className="block text-xs opacity-75">{t("erp.customers.company_description")}</span>
                </button>
                <button
                  className={`rounded-xl border px-4 py-3 text-left text-sm ${customerType === "person" ? "border-slate-900 bg-slate-900 text-white" : "border-surface-border text-slate-700 hover:bg-slate-50"}`}
                  onClick={() => { setCustomerType("person"); setSelectedCrmOrg(null); }}
                  type="button"
                >
                  <span className="block font-semibold">{t("erp.customers.person")}</span>
                  <span className="block text-xs opacity-75">{t("erp.customers.person_description")}</span>
                </button>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("erp.customers.display_name")} name="displayName" required defaultValue={props.customer?.displayName} />
              <Field label={t("erp.customers.billing_name")} name="billingName" defaultValue={props.customer?.billingName} />
              <Field label={t("erp.customers.tax_id")} name="taxId" defaultValue={props.customer?.taxId} />
              <Field label={t("erp.customers.primary_email")} name="primaryEmail" type="email" defaultValue={props.customer?.primaryEmail} />
              <Field label={t("erp.customers.primary_phone")} name="primaryPhone" defaultValue={props.customer?.primaryPhone} />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("common.address")}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("erp.customers.billing_address")} name="billingAddress" defaultValue={props.customer?.billingAddress} />
              <Field label={t("erp.customers.shipping_address")} name="shippingAddress" defaultValue={props.customer?.shippingAddress} />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{customerType === "company" ? t("erp.customers.crm_organization") : t("erp.customers.crm_contact")}</h3>
            {customerType === "company" ? <div>
              {selectedCrmOrg ? (
                <div className="flex items-center justify-between rounded-lg border border-surface-border bg-slate-50 px-3 py-2">
                  <span className="text-sm text-slate-700">{selectedCrmOrg.name}</span>
                  <button
                    className="text-xs text-red-600 hover:text-red-700"
                    onClick={() => { setSelectedCrmOrg(null); setCrmSearch(""); setCrmResults([]); }}
                    type="button"
                  >
                    {t("common.remove")}
                  </button>
                </div>
              ) : (
                <div>
                  <input
                    className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm"
                    placeholder={t("common.search_organizations")}
                    type="text"
                    value={crmSearch}
                    onChange={(e) => { setCrmSearch(e.target.value); void searchCrmOrganizations(e.target.value); }}
                  />
                  {crmResults.length > 0 && (
                    <ul className="mt-1 max-h-40 overflow-auto rounded-lg border border-surface-border bg-white shadow-sm">
                      {crmResults.map((org) => (
                        <li key={org.id}>
                          <button
                            className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                            onClick={() => { setSelectedCrmOrg(org); setCrmSearch(""); setCrmResults([]); }}
                            type="button"
                          >
                            <span className="font-medium text-slate-900">{org.name}</span>
                            {org.primaryEmail && <span className="ml-2 text-slate-500">{org.primaryEmail}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-1 text-xs text-slate-400">{t("common.link_existing")}</p>
                </div>
              )}
            </div> : <div>
              {selectedCrmContact ? (
                <div className="flex items-center justify-between rounded-lg border border-surface-border bg-slate-50 px-3 py-2">
                  <span className="text-sm text-slate-700">{selectedCrmContact.fullName ?? selectedCrmContact.primaryEmail ?? "CRM contact"}</span>
                  <button
                    className="text-xs text-red-600 hover:text-red-700"
                    onClick={() => { setSelectedCrmContact(null); setCrmContactSearch(""); setCrmContactResults([]); }}
                    type="button"
                  >
                    {t("common.remove")}
                  </button>
                </div>
              ) : (
                <div>
                  <input
                    className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm"
                    placeholder={t("common.search_contacts")}
                    type="text"
                    value={crmContactSearch}
                    onChange={(e) => { setCrmContactSearch(e.target.value); void searchCrmContacts(e.target.value); }}
                  />
                  {crmContactResults.length > 0 && (
                    <ul className="mt-1 max-h-40 overflow-auto rounded-lg border border-surface-border bg-white shadow-sm">
                      {crmContactResults.map((contact) => (
                        <li key={contact.id}>
                          <button
                            className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                            onClick={() => { setSelectedCrmContact(contact); setCrmContactSearch(""); setCrmContactResults([]); }}
                            type="button"
                          >
                            <span className="font-medium text-slate-900">{contact.fullName ?? contact.primaryEmail ?? "CRM contact"}</span>
                            {contact.primaryEmail && <span className="ml-2 text-slate-500">{contact.primaryEmail}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-1 text-xs text-slate-400">{t("common.link_existing")}</p>
                </div>
              )}
            </div>}
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.customers.status")}</h3>
            <select
              className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm"
              defaultValue={props.customer?.status ?? "active"}
              name="status"
            >
              <option value="active">{t("erp.customers.active")}</option>
              <option value="inactive">{t("erp.customers.inactive")}</option>
            </select>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.customers.notes")}</h3>
            <textarea
              className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm"
              defaultValue={props.customer?.notes ?? ""}
              name="notes"
              rows={3}
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-surface-border pt-5">
            <button
              className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600 hover:text-slate-900"
              onClick={props.onClose}
              type="button"
            >
              {t("common.cancel")}
            </button>
            <button
              className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
              disabled={saving}
              type="submit"
            >
              {saving ? t("common.saving") : t("common.save")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CustomerDetailDrawer(props: {
  customer: CustomerRecord;
  onClose: () => void;
  onEdit: (c: CustomerRecord) => void;
}) {
  const { customer } = props;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30">
      <div className="h-full w-full max-w-xl overflow-auto bg-white p-6 shadow-xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{t("erp.customers.view")}</h2>
          <button
            className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900"
            onClick={props.onClose}
            type="button"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="text-2xl font-semibold tracking-tight text-slate-900">{customer.displayName}</h3>
            <div className="mt-2 flex flex-wrap gap-2"><CustomerTypeBadge type={customer.customerType} /><StatusBadge status={customer.status} /></div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <DetailField label={t("erp.customers.billing_name")} value={customer.billingName} />
            <DetailField label={t("erp.customers.tax_id")} value={customer.taxId} />
            <DetailField label={t("erp.customers.primary_email")} value={customer.primaryEmail} />
            <DetailField label={t("erp.customers.primary_phone")} value={customer.primaryPhone} />
          </div>

          <DetailField label={t("erp.customers.billing_address")} value={customer.billingAddress} />
          <DetailField label={t("erp.customers.shipping_address")} value={customer.shippingAddress} />

          <DetailField label={t("erp.customers.crm_link")} value={customer.crmOrganizationId || customer.crmContactId ? t("erp.customers.linked") : t("erp.customers.not_linked")} />

          {customer.notes && <DetailField label={t("erp.customers.notes")} value={customer.notes} />}

          <div>
            <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("common.billing")}</h4>
            <div className="rounded-panel border border-surface-border bg-slate-50 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">{t("erp.customers.open_receivables")}</p>
                  <p className="text-lg font-semibold text-slate-900">R$ 0,00</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">{t("erp.customers.overdue_receivables")}</p>
                  <p className="text-lg font-semibold text-red-600">R$ 0,00</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">{t("erp.customers.total_received")}</p>
                  <p className="text-lg font-semibold text-green-600">R$ 0,00</p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 border-t border-surface-border pt-5">
            <button
              className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
              onClick={() => props.onEdit(customer)}
              type="button"
            >
              {t("common.edit")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConfirmArchiveModal(props: {
  customerName: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-6">
      <section className="max-h-[90vh] w-full max-w-md overflow-auto rounded-panel bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-semibold text-slate-950">{t("erp.customers.confirm_archive")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("erp.customers.confirm_archive_description")}</p>
        <p className="mt-3 text-sm font-medium text-slate-700">{props.customerName}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600"
            onClick={props.onCancel}
            type="button"
          >
            {t("common.cancel")}
          </button>
          <button
            className="rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700"
            onClick={props.onConfirm}
            type="button"
          >
            {t("common.archive")}
          </button>
        </div>
      </section>
    </div>
  );
}

function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) {
  const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800";
  return (
    <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}>
      <span>{props.message}</span>
      <button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button>
    </div>
  );
}

function StatusBadge(props: { status: string }) {
  const colors: Record<string, string> = {
    active: "bg-green-100 text-green-800",
    inactive: "bg-slate-100 text-slate-600",
    archived: "bg-red-100 text-red-600",
  };
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>
      {t(`erp.customers.${props.status}`)}
    </span>
  );
}

function CustomerTypeBadge(props: { type: "person" | "company" }) {
  const colors = props.type === "company" ? "bg-blue-100 text-blue-800" : "bg-violet-100 text-violet-800";
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors}`}>
      {t(`erp.customers.${props.type}`)}
    </span>
  );
}

function RowActions(props: { onView: () => void; onEdit: () => void; onArchive: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onView} type="button">{t("common.view")}</button>
      <button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onEdit} type="button">{t("common.edit")}</button>
      <button className="text-sm text-red-600 hover:text-red-700" onClick={props.onArchive} type="button">{t("common.archive")}</button>
    </div>
  );
}

function Field(props: { defaultValue?: string | null; label: string; name: string; required?: boolean; type?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-slate-700">{props.label}{props.required ? " *" : ""}</span>
      <input
        className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm"
        defaultValue={props.defaultValue ?? ""}
        name={props.name}
        required={props.required}
        type={props.type ?? "text"}
      />
    </label>
  );
}

function DetailField(props: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p>
      <p className="mt-0.5 text-sm text-slate-900">{props.value || "-"}</p>
    </div>
  );
}
