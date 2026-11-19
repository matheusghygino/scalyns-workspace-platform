import { t } from "@scalyns/sdk";
import { Alert, AppIcon, Badge, Button, Card, EmptyState, Field, Input, LoadingState, Overlay, PageHeader, Select, Textarea } from "@scalyns/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CrmLinkPicker, type CrmLink } from "../components/crm-link-picker";
import { RecordActions, RecordArchiveDialog, RecordsPagination, RecordsSummary, RecordStatus } from "../components/record-ui";
import { erpErrorKind, erpErrorText, erpRequest, type ErpErrorKind } from "../erp-api";
import { erpText as text } from "../erp-text";
import { useErpRecords } from "../use-erp-records";

type PartyKind = "customer" | "vendor";
interface PartyRecord {
  id: string;
  displayName: string;
  customerType?: "person" | "company";
  vendorType?: "person" | "company";
  status: "active" | "inactive" | "archived";
  crmOrganizationId: string | null;
  crmContactId: string | null;
  billingName?: string | null;
  legalName?: string | null;
  taxId: string | null;
  primaryEmail: string | null;
  primaryPhone: string | null;
  billingAddress: string | null;
  shippingAddress?: string | null;
  sector?: string | null;
  notes: string | null;
  customFields?: Record<string, unknown>;
}
interface FieldDefinition {
  id: string;
  key: string;
  label: string;
  dataType: string;
  isRequired?: boolean;
  isSystem?: boolean;
  options?: unknown;
}
const initialCounts = { total: 0, active: 0, inactive: 0 };

export function PartyRecordsPage({ kind, permissions, workspaceId }: { kind: PartyKind; permissions: string[]; workspaceId: string }) {
  const collection = kind === "customer" ? "customers" : "vendors";
  const prefix = `erp.${collection}`;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const list = useErpRecords<PartyRecord, typeof initialCounts>({ collection, initialCounts, search, status, type, typeKey: kind === "customer" ? "customerType" : "vendorType", workspaceId });
  const [editor, setEditor] = useState<{ record: PartyRecord | null } | null>(null);
  const [detail, setDetail] = useState<PartyRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<PartyRecord | null>(null);
  const [success, setSuccess] = useState<"created" | "updated" | "archived" | null>(null);
  const [fields, setFields] = useState<FieldDefinition[]>([]);
  const canManage = permissions.includes(`erp.manage_${collection}`);
  const filtered = Boolean(search.trim() || status !== "all" || type !== "all");
  function clearFilters() { setSearch(""); setStatus("all"); setType("all"); list.setPage(1); }
  function edit(record: PartyRecord) { setDetail(null); setEditor({ record }); }
  function recordType(record: PartyRecord) { return (kind === "customer" ? record.customerType : record.vendorType) ?? "company"; }

  useEffect(() => {
    let active = true;
    void erpRequest<{ fields: FieldDefinition[] }>(`/fields?entity=${kind}`, { workspaceId })
      .then((payload) => { if (active) setFields(payload.fields.filter((field) => !field.isSystem)); })
      .catch(() => { if (active) setFields([]); });
    return () => { active = false; };
  }, [kind, workspaceId]);

  return <div className="space-y-5">
    <PageHeader actions={canManage ? <Button onClick={() => setEditor({ record: null })} variant="primary"><AppIcon name="plus" />{t(`${prefix}.new`)}</Button> : undefined} description={t(`${prefix}.list_description`)} eyebrow="Scalyns ERP" title={t(`${prefix}.list_title`)} />
    {success ? <Alert tone="success"><div className="flex items-center justify-between gap-3"><span>{t(`${prefix}.${success}`)}</span><Button aria-label={t("common.close")} onClick={() => setSuccess(null)} size="sm" variant="ghost">×</Button></div></Alert> : null}
    <RecordsSummary metrics={(["total", "active", "inactive"] as const).map((key) => ({ label: t(`${prefix}.${key}`), value: list.counts[key] }))} pending={list.loading || Boolean(list.error)} />
    <section aria-label={text("Record filters", "Filtros do cadastro")} className="flex flex-wrap items-center gap-3 rounded-panel border border-surface-border bg-surface-panel p-4">
      <Input aria-label={t(`${prefix}.search_placeholder`)} className="sm:max-w-sm" onChange={(event) => { setSearch(event.target.value); list.setPage(1); }} placeholder={t(`${prefix}.search_placeholder`)} type="search" value={search} />
      <Select aria-label={t(`${prefix}.type`)} className="w-full sm:w-auto" onChange={(event) => { setType(event.target.value); list.setPage(1); }} value={type}><option value="all">{t(`${prefix}.type_all`)}</option><option value="company">{t(`${prefix}.company`)}</option><option value="person">{t(`${prefix}.person`)}</option></Select>
      <Select aria-label={t(`${prefix}.status`)} className="w-full sm:w-auto" onChange={(event) => { setStatus(event.target.value); list.setPage(1); }} value={status}><option value="all">{t(`${prefix}.filter_all`)}</option><option value="active">{t(`${prefix}.active`)}</option><option value="inactive">{t(`${prefix}.inactive`)}</option></Select>
      {filtered ? <Button onClick={clearFilters} size="sm" variant="ghost">{text("Clear filters", "Limpar filtros")}</Button> : null}
    </section>
    {list.loading ? <div role="status"><LoadingState label={t("common.loading")} /></div> : list.error ? <Alert tone="danger"><p>{erpErrorText(list.error)}</p><Button className="mt-3" onClick={() => void list.reload()} size="sm">{text("Try again", "Tentar novamente")}</Button></Alert>
      : list.records.length === 0 ? <EmptyState action={filtered ? <Button onClick={clearFilters}>{text("Clear filters", "Limpar filtros")}</Button> : canManage ? <Button onClick={() => setEditor({ record: null })} variant="primary">{t(`${prefix}.create_first`)}</Button> : undefined} description={filtered ? text("Try a different search or clear the active filters.", "Tente outra busca ou limpe os filtros ativos.") : t(`${prefix}.no_${collection}_description`)} title={filtered ? kind === "customer" ? text("No customers match these filters", "Nenhum cliente corresponde aos filtros") : text("No vendors match these filters", "Nenhum fornecedor corresponde aos filtros") : t(`${prefix}.no_${collection}_title`)} />
        : <>
          <div className="hidden overflow-x-auto rounded-panel border border-surface-border bg-surface-panel md:block"><table className="w-full text-left text-sm">
            <thead className="bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr>{["display_name", "type", "primary_email", "primary_phone", "tax_id", "status", "crm_link"].map((key) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={key}>{t(`${prefix}.${key}`)}</th>)}<th className="px-4 py-3 text-right font-semibold">{t("common.actions")}</th></tr></thead>
            <tbody className="divide-y divide-surface-border">{list.records.map((record) => <tr className="hover:bg-surface-canvas" key={record.id}>
              <td className="px-4 py-3 font-medium">{record.displayName}</td><td className="px-4 py-3"><TypeBadge prefix={prefix} type={recordType(record)} /></td><td className="px-4 py-3 text-text-muted">{record.primaryEmail || "—"}</td><td className="px-4 py-3 text-text-muted">{record.primaryPhone || "—"}</td><td className="px-4 py-3 text-text-muted">{record.taxId || "—"}</td>
              <td className="px-4 py-3"><RecordStatus prefix={prefix} status={record.status} /></td><td className="px-4 py-3 text-text-muted">{t(`${prefix}.${record.crmContactId || record.crmOrganizationId ? "linked" : "not_linked"}`)}</td>
              <td className="px-4 py-3"><RecordActions onArchive={canManage ? () => setArchiveTarget(record) : undefined} onEdit={canManage ? () => edit(record) : undefined} onView={() => setDetail(record)} /></td>
            </tr>)}</tbody>
          </table></div>
          <div className="space-y-3 md:hidden">{list.records.map((record) => <Card key={record.id}><div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words font-semibold">{record.displayName}</h2><RecordStatus prefix={prefix} status={record.status} /></div><div className="mt-2"><TypeBadge prefix={prefix} type={recordType(record)} /></div><p className="mt-2 break-words text-sm text-text-muted">{record.primaryEmail || record.primaryPhone || "—"}</p>{record.taxId ? <p className="mt-1 break-all text-xs text-text-muted">{t(`${prefix}.tax_id`)}: {record.taxId}</p> : null}<Button className="mt-4 w-full" onClick={() => setDetail(record)} size="sm">{t("common.view")}</Button></Card>)}</div>
          <RecordsPagination limit={list.limit} onChange={list.setPage} page={list.page} total={list.total} />
        </>}
    {canManage && editor ? <PartyEditor fields={fields} kind={kind} onClose={() => setEditor(null)} onSaved={() => { setSuccess(editor.record ? "updated" : "created"); setEditor(null); void list.reload(); }} record={editor.record} workspaceId={workspaceId} /> : null}
    {detail ? <PartyDetail fields={fields} kind={kind} onClose={() => setDetail(null)} onEdit={canManage ? () => edit(detail) : undefined} record={detail} /> : null}
    {canManage && archiveTarget ? <RecordArchiveDialog description={t(`${prefix}.confirm_archive_description`)} name={archiveTarget.displayName} onClose={() => setArchiveTarget(null)} onConfirm={async () => { await erpRequest(`/erp/${collection}/${encodeURIComponent(archiveTarget.id)}`, { method: "DELETE", csrf: true, workspaceId }); setArchiveTarget(null); setSuccess("archived"); void list.reload(); }} title={t(`${prefix}.confirm_archive`)} /> : null}
  </div>;
}

function PartyEditor({ fields, kind, onClose, onSaved, record, workspaceId }: { fields: FieldDefinition[]; kind: PartyKind; onClose: () => void; onSaved: () => void; record: PartyRecord | null; workspaceId: string }) {
  const collection = kind === "customer" ? "customers" : "vendors";
  const prefix = `erp.${collection}`;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ErpErrorKind | null>(null);
  const [type, setType] = useState((kind === "customer" ? record?.customerType : record?.vendorType) ?? "company");
  const [organization, setOrganization] = useState<CrmLink | null>(() => record?.crmOrganizationId ? { id: record.crmOrganizationId } : null);
  const [contact, setContact] = useState<CrmLink | null>(() => record?.crmContactId ? { id: record.crmContactId } : null);
  const lock = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const legalField = kind === "customer" ? "billingName" : "legalName";
  const fieldLabels = { billingName: "billing_name", legalName: "legal_name", taxId: "tax_id", primaryEmail: "primary_email", primaryPhone: "primary_phone" };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get("displayName") ?? "").trim();
    if (!displayName) { setError("validation"); nameRef.current?.focus(); return; }
    const body: Record<string, unknown> = { displayName, [kind === "customer" ? "customerType" : "vendorType"]: type, status: String(form.get("status") ?? "active"), crmOrganizationId: type === "company" ? organization?.id ?? "" : "", crmContactId: type === "person" ? contact?.id ?? "" : "" };
    for (const field of [legalField, "taxId", "primaryEmail", "primaryPhone", "sector", "billingAddress", "notes", ...(kind === "customer" ? ["shippingAddress"] : [])]) body[field] = String(form.get(field) ?? "").trim();
    body.customFields = fields.length ? { ...record?.customFields, ...collectCustomFields(form, fields) } : record?.customFields ?? {};
    lock.current = true; setSaving(true); setError(null);
    try { await erpRequest(record ? `/erp/${collection}/${encodeURIComponent(record.id)}` : `/erp/${collection}`, { method: record ? "PATCH" : "POST", body, csrf: true, workspaceId }); onSaved(); }
    catch (failure) { setError(erpErrorKind(failure)); }
    finally { lock.current = false; setSaving(false); }
  }

  return <Overlay closeLabel={t("common.close")} footer={<div className="flex justify-end gap-2"><Button disabled={saving} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={saving} form={formId} type="submit" variant="primary">{t(saving ? "common.saving" : "common.save")}</Button></div>} initialFocusRef={nameRef} onClose={() => { if (!saving) onClose(); }} open placement="right" size="md" title={t(`${prefix}.${record ? "edit" : "new"}`)}>
    <form className="space-y-5" id={formId} onSubmit={submit}>
      {error ? <Alert tone="danger">{erpErrorText(error)}</Alert> : null}
      <fieldset className="space-y-5" disabled={saving}>
        <div aria-label={t(`${prefix}.type`)} role="group"><p className="text-sm font-medium">{t(`${prefix}.type`)}</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{(["company", "person"] as const).map((value) => <button aria-pressed={type === value} className={`rounded-lg border p-3 text-left text-sm transition ${type === value ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-primary hover:bg-surface-canvas"}`} key={value} onClick={() => { setType(value); if (value === "person") setOrganization(null); else setContact(null); }} type="button"><span className="block font-semibold">{t(`${prefix}.${value}`)}</span><span className="mt-1 block text-xs opacity-80">{t(`${prefix}.${value}_description`)}</span></button>)}</div></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t(`${prefix}.display_name`)}><Input autoComplete="organization" defaultValue={record?.displayName ?? ""} name="displayName" ref={nameRef} required /></Field>
          {([legalField, "taxId", "primaryEmail", "primaryPhone"] as const).map((field) => <Field key={field} label={t(`${prefix}.${fieldLabels[field]}`)}><Input defaultValue={record?.[field] ?? ""} name={field} type={field === "primaryEmail" ? "email" : field === "primaryPhone" ? "tel" : "text"} /></Field>)}
          <Field label={text("Sector", "Setor")}><Input defaultValue={record?.sector ?? ""} name="sector" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">{(kind === "customer" ? ["billingAddress", "shippingAddress"] as const : ["billingAddress"] as const).map((field) => <Field key={field} label={t(`${prefix}.${field === "billingAddress" ? "billing_address" : "shipping_address"}`)}><Textarea aria-label={t(`${prefix}.${field === "billingAddress" ? "billing_address" : "shipping_address"}`)} defaultValue={record?.[field] ?? ""} name={field} rows={3} /></Field>)}</div>
        <CrmLinkPicker kind={type === "company" ? "organization" : "contact"} label={t(`${prefix}.${type === "company" ? "crm_organization" : "crm_contact"}`)} onChange={type === "company" ? setOrganization : setContact} selected={type === "company" ? organization : contact} workspaceId={workspaceId} />
        <Field label={t(`${prefix}.status`)}><Select aria-label={t(`${prefix}.status`)} defaultValue={record?.status ?? "active"} name="status"><option value="active">{t(`${prefix}.active`)}</option><option value="inactive">{t(`${prefix}.inactive`)}</option></Select></Field>
        <Field label={t(`${prefix}.notes`)}><Textarea aria-label={t(`${prefix}.notes`)} defaultValue={record?.notes ?? ""} name="notes" rows={3} /></Field>
        <CustomFieldInputs fields={fields} values={record?.customFields} />
      </fieldset>
    </form>
  </Overlay>;
}

function PartyDetail({ fields: customFields, kind, onClose, onEdit, record }: { fields: FieldDefinition[]; kind: PartyKind; onClose: () => void; onEdit?: () => void; record: PartyRecord }) {
  const prefix = kind === "customer" ? "erp.customers" : "erp.vendors";
  const fields = [[kind === "customer" ? "billing_name" : "legal_name", kind === "customer" ? record.billingName : record.legalName], ["tax_id", record.taxId], ["primary_email", record.primaryEmail], ["primary_phone", record.primaryPhone], ["sector", record.sector], ["billing_address", record.billingAddress], ...(kind === "customer" ? [["shipping_address", record.shippingAddress]] : [])];
  return <Overlay closeLabel={t("common.close")} footer={onEdit ? <div className="flex justify-end"><Button onClick={onEdit} variant="primary">{t("common.edit")}</Button></div> : undefined} onClose={onClose} open placement="right" size="md" title={t(`${prefix}.view`)}>
    <div className="space-y-5"><div><h3 className="break-words text-2xl font-semibold tracking-tight">{record.displayName}</h3><div className="mt-3 flex gap-2"><TypeBadge prefix={prefix} type={(kind === "customer" ? record.customerType : record.vendorType) ?? "company"} /><RecordStatus prefix={prefix} status={record.status} /></div></div>
      <dl className="grid gap-4 sm:grid-cols-2">{fields.map(([label, value]) => <div className="min-w-0" key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">{label === "sector" ? text("Sector", "Setor") : t(`${prefix}.${label}`)}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value || "—"}</dd></div>)}</dl>
      <div><h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t(`${prefix}.crm_link`)}</h4><p className="mt-1 text-sm">{t(`${prefix}.${record.crmContactId || record.crmOrganizationId ? "linked" : "not_linked"}`)}</p></div>
      {record.notes ? <div><h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t(`${prefix}.notes`)}</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm">{record.notes}</p></div> : null}
      <CustomFieldDetail fields={customFields} values={record.customFields} />
      <Card title={t("common.billing")}><p className="text-sm leading-6 text-text-muted">{kind === "customer" ? text("Financial summary is not yet available for this customer.", "O resumo financeiro deste cliente ainda não está disponível.") : text("Financial summary is not yet available for this vendor.", "O resumo financeiro deste fornecedor ainda não está disponível.")}</p></Card>
    </div>
  </Overlay>;
}

function TypeBadge({ prefix, type }: { prefix: string; type: "person" | "company" }) { return <Badge tone={type === "company" ? "info" : "neutral"}>{t(`${prefix}.${type}`)}</Badge>; }

function CustomFieldInputs({ fields, values }: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  if (fields.length === 0) return null;
  return <section><h3 className="mb-2 text-sm font-semibold">{t("common.custom_fields")}</h3><div className="grid gap-4 sm:grid-cols-2">{fields.map((field) => <CustomFieldInput field={field} key={field.id} value={values?.[field.key]} />)}</div></section>;
}

function CustomFieldInput({ field, value }: { field: FieldDefinition; value: unknown }) {
  const name = `custom:${field.key}`;
  if (field.dataType === "boolean") return <label className="flex items-center gap-2 text-sm"><input defaultChecked={value === true || value === "true"} name={name} type="checkbox" />{field.label}</label>;
  if (field.dataType === "textarea") return <Field label={field.label}><Textarea defaultValue={value == null ? "" : String(value)} name={name} required={field.isRequired} rows={3} /></Field>;
  if (field.dataType === "select") return <Field label={field.label}><Select defaultValue={String(value ?? "")} name={name} required={field.isRequired}><option value="">{t("common.select")}</option>{fieldOptions(field).map((option) => <option key={option} value={option}>{option}</option>)}</Select></Field>;
  if (field.dataType === "multi_select") return <Field label={field.label}><select className="min-h-24 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" defaultValue={Array.isArray(value) ? value.map(String) : []} multiple name={name} required={field.isRequired}>{fieldOptions(field).map((option) => <option key={option} value={option}>{option}</option>)}</select></Field>;
  const type = field.dataType === "number" || field.dataType === "currency" ? "number" : field.dataType === "date" ? "date" : field.dataType === "email" ? "email" : field.dataType === "phone" ? "tel" : field.dataType === "url" ? "url" : "text";
  return <Field label={field.label}><Input defaultValue={value == null ? "" : String(value)} name={name} required={field.isRequired} type={type} /></Field>;
}

function CustomFieldDetail({ fields, values }: { fields: FieldDefinition[]; values?: Record<string, unknown> }) {
  if (fields.length === 0) return null;
  return <Card title={t("common.custom_fields")}><dl className="grid gap-4 sm:grid-cols-2">{fields.map((field) => <div className="min-w-0" key={field.id}><dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">{field.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{formatCustomFieldValue(field, values?.[field.key])}</dd></div>)}</dl></Card>;
}

function collectCustomFields(form: FormData, fields: FieldDefinition[]) {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const name = `custom:${field.key}`;
    if (field.dataType === "boolean") values[field.key] = form.get(name) === "on";
    else if (field.dataType === "multi_select") values[field.key] = form.getAll(name).map(String);
    else {
      const value = String(form.get(name) ?? "").trim();
      values[field.key] = field.dataType === "number" || field.dataType === "currency" ? value === "" ? "" : Number(value) : value;
    }
  }
  return values;
}

function fieldOptions(field: FieldDefinition) { return Array.isArray(field.options) ? field.options.map(String) : []; }
function formatCustomFieldValue(field: FieldDefinition, value: unknown) { if (field.dataType === "boolean") return value === true ? t("common.yes") : t("common.no"); if (Array.isArray(value)) return value.join(", ") || "-"; return String(value ?? "-"); }
