import { getLocale, t } from "@scalyns/sdk";
import { Alert, AppIcon, Badge, Button, Card, EmptyState, Input, LoadingState, Overlay, PageHeader, Select } from "@scalyns/ui";
import { useState } from "react";
import { RecordActions, RecordArchiveDialog, RecordsPagination, RecordsSummary, RecordStatus } from "../components/record-ui";
import { erpErrorText, erpRequest } from "../erp-api";
import { erpText as text } from "../erp-text";
import { useErpRecords } from "../use-erp-records";
import { CategoryManager } from "./item-categories";
import { ItemEditor } from "./item-editor";
import { itemMoney, itemUnit, type ItemRecord } from "./item-form-model";

const initialCounts = { total: 0, products: 0, services: 0 };

export function ItemsPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const list = useErpRecords<ItemRecord, typeof initialCounts>({ collection: "items", initialCounts, search, status, type, typeKey: "itemType", workspaceId });
  const [editor, setEditor] = useState<{ item: ItemRecord | null } | null>(null);
  const [detail, setDetail] = useState<ItemRecord | null>(null);
  const [archive, setArchive] = useState<ItemRecord | null>(null);
  const [categoryManager, setCategoryManager] = useState(false);
  const [categoryVersion, setCategoryVersion] = useState(0);
  const [success, setSuccess] = useState<"created" | "updated" | "archived" | null>(null);
  const canManage = permissions.includes("erp.manage_items");
  const canViewCost = canManage || permissions.includes("erp.view_financial_reports");
  const filtered = Boolean(search.trim() || status !== "all" || type !== "all");
  function clearFilters() { setSearch(""); setStatus("all"); setType("all"); list.setPage(1); }
  function edit(item: ItemRecord) { setDetail(null); setEditor({ item }); }
  function money(item: ItemRecord) { return itemMoney(item.salesPrice, item.currency, getLocale()); }

  return <div className="space-y-5">
    <PageHeader actions={canManage ? <><Button onClick={() => setCategoryManager(true)}>{t("erp.item_categories.manage")}</Button><Button onClick={() => setEditor({ item: null })} variant="primary"><AppIcon name="plus" />{t("erp.items.new")}</Button></> : undefined} description={t("erp.items.list_description")} eyebrow="Scalyns ERP" title={t("erp.items.list_title")} />
    {success ? <Alert tone="success"><div className="flex items-center justify-between gap-3"><span>{t(`erp.items.${success}`)}</span><Button aria-label={t("common.close")} onClick={() => setSuccess(null)} size="sm" variant="ghost">×</Button></div></Alert> : null}
    <RecordsSummary metrics={(["total", "products", "services"] as const).map((key) => ({ label: t(`erp.items.${key}`), value: list.counts[key] }))} pending={list.loading || Boolean(list.error)} />
    <section aria-label={text("Catalog filters", "Filtros do catálogo")} className="flex flex-wrap items-center gap-3 rounded-panel border border-surface-border bg-surface-panel p-4">
      <Input aria-label={t("erp.items.search_placeholder")} className="sm:max-w-sm" onChange={(event) => { setSearch(event.target.value); list.setPage(1); }} placeholder={t("erp.items.search_placeholder")} type="search" value={search} />
      <Select aria-label={t("erp.items.type")} className="w-full sm:w-auto" onChange={(event) => { setType(event.target.value); list.setPage(1); }} value={type}><option value="all">{t("erp.items.type_all")}</option><option value="product">{t("erp.items.product")}</option><option value="service">{t("erp.items.service")}</option></Select>
      <Select aria-label={t("erp.items.status")} className="w-full sm:w-auto" onChange={(event) => { setStatus(event.target.value); list.setPage(1); }} value={status}><option value="all">{t("erp.items.filter_all")}</option><option value="active">{t("erp.items.active")}</option><option value="inactive">{t("erp.items.inactive")}</option></Select>
      {filtered ? <Button onClick={clearFilters} size="sm" variant="ghost">{text("Clear filters", "Limpar filtros")}</Button> : null}
    </section>
    {list.loading ? <div role="status"><LoadingState label={t("common.loading")} /></div> : list.error ? <Alert tone="danger"><p>{erpErrorText(list.error)}</p><Button className="mt-3" onClick={() => void list.reload()} size="sm">{text("Try again", "Tentar novamente")}</Button></Alert>
      : !list.records.length ? <EmptyState action={filtered ? <Button onClick={clearFilters}>{text("Clear filters", "Limpar filtros")}</Button> : canManage ? <Button onClick={() => setEditor({ item: null })} variant="primary">{t("erp.items.create_first")}</Button> : undefined} description={filtered ? text("Try a different search or clear the active filters.", "Tente outra busca ou limpe os filtros ativos.") : t("erp.items.no_items_description")} title={filtered ? text("No items match these filters", "Nenhum item corresponde aos filtros") : t("erp.items.no_items_title")} />
        : <>
          <div className="hidden overflow-x-auto rounded-panel border border-surface-border bg-surface-panel md:block"><table className="w-full text-left text-sm">
            <thead className="bg-surface-canvas text-xs uppercase tracking-wide text-text-muted"><tr>{["name", "type", "sku", "category", "sales_price", "status"].map((key) => <th className="whitespace-nowrap px-4 py-3 font-semibold" key={key}>{t(`erp.items.${key}`)}</th>)}<th className="px-4 py-3 text-right font-semibold">{t("common.actions")}</th></tr></thead>
            <tbody className="divide-y divide-surface-border">{list.records.map((item) => <tr className="hover:bg-surface-canvas" key={item.id}>
              <td className="px-4 py-3 font-medium">{item.name}</td><td className="px-4 py-3"><TypeBadge type={item.itemType} /></td><td className="px-4 py-3 text-text-muted">{item.sku || "—"}</td><td className="px-4 py-3 text-text-muted">{item.category || "—"}</td><td className="whitespace-nowrap px-4 py-3 text-text-muted">{money(item)}</td><td className="px-4 py-3"><RecordStatus prefix="erp.items" status={item.status} /></td><td className="px-4 py-3"><RecordActions onArchive={canManage ? () => setArchive(item) : undefined} onEdit={canManage ? () => edit(item) : undefined} onView={() => setDetail(item)} /></td>
            </tr>)}</tbody>
          </table></div>
          <div className="space-y-3 md:hidden">{list.records.map((item) => <Card key={item.id}><div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words font-semibold">{item.name}</h2><RecordStatus prefix="erp.items" status={item.status} /></div><div className="mt-2"><TypeBadge type={item.itemType} /></div><p className="mt-2 break-words text-sm text-text-muted">{item.sku || item.category || "—"}</p><p className="mt-2 text-sm font-semibold">{money(item)}</p><Button className="mt-4 w-full" onClick={() => setDetail(item)} size="sm">{t("common.view")}</Button></Card>)}</div>
          <RecordsPagination limit={list.limit} onChange={list.setPage} page={list.page} total={list.total} />
        </>}
    {canManage && editor ? <ItemEditor categoryVersion={categoryVersion} item={editor.item} onClose={() => setEditor(null)} onManageCategories={() => setCategoryManager(true)} onSaved={() => { setSuccess(editor.item ? "updated" : "created"); setEditor(null); void list.reload(); }} workspaceId={workspaceId} /> : null}
    {detail ? <ItemDetail canViewCost={canViewCost} item={detail} onClose={() => setDetail(null)} onEdit={canManage ? () => edit(detail) : undefined} /> : null}
    {canManage && archive ? <RecordArchiveDialog description={t("erp.items.confirm_archive_description")} name={archive.name} onClose={() => setArchive(null)} onConfirm={async () => { await erpRequest(`/erp/items/${encodeURIComponent(archive.id)}`, { method: "DELETE", csrf: true, workspaceId }); setArchive(null); setSuccess("archived"); void list.reload(); }} title={t("erp.items.confirm_archive")} /> : null}
    {canManage && categoryManager ? <CategoryManager onChanged={() => { setCategoryVersion((value) => value + 1); void list.reload(); }} onClose={() => setCategoryManager(false)} version={categoryVersion} workspaceId={workspaceId} /> : null}
  </div>;
}

function ItemDetail({ canViewCost, item, onClose, onEdit }: { canViewCost: boolean; item: ItemRecord; onClose: () => void; onEdit?: () => void }) {
  const fields = [["sku", item.sku], ["category", item.category], ["unit", itemUnit(item.unit, getLocale())], ["barcode", item.barcode], ["sales_price", itemMoney(item.salesPrice, item.currency, getLocale())], ...(canViewCost ? [["cost_price", itemMoney(item.costPrice, item.currency, getLocale())]] : [])];
  return <Overlay closeLabel={t("common.close")} footer={onEdit ? <div className="flex justify-end"><Button onClick={onEdit} variant="primary">{t("common.edit")}</Button></div> : undefined} onClose={onClose} open placement="right" size="md" title={t("erp.items.view")}>
    <div className="space-y-5"><div><h3 className="break-words text-2xl font-semibold tracking-tight">{item.name}</h3><div className="mt-3 flex gap-2"><TypeBadge type={item.itemType} /><RecordStatus prefix="erp.items" status={item.status} /></div></div>
      <dl className="grid gap-4 sm:grid-cols-2">{fields.map(([label, value]) => <div className="min-w-0" key={label}><dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t(`erp.items.${label}`)}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{value || "—"}</dd></div>)}</dl>
      {item.description ? <div><h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("erp.items.description")}</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.description}</p></div> : null}
      {item.itemType === "product" ? <Card title={t("erp.items.inventory")}><p className="text-sm text-text-muted">{item.trackInventory ? t("erp.items.track_inventory") : text("Stock tracking disabled", "Controle de estoque desativado")}</p>{item.trackInventory && item.reorderPoint != null ? <p className="mt-2 text-sm">{t("erp.items.reorder_point")}: {item.reorderPoint}</p> : null}</Card> : null}
    </div>
  </Overlay>;
}

function TypeBadge({ type }: { type: ItemRecord["itemType"] }) { return <Badge tone={type === "product" ? "info" : "neutral"}>{t(`erp.items.${type}`)}</Badge>; }
