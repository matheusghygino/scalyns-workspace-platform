import { fetchJson, getLocale, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface ItemRecord {
  id: string;
  name: string;
  itemType: "product" | "service";
  status: "active" | "inactive" | "archived";
  sku: string | null;
  description: string | null;
  category: string | null;
  unit: string;
  salesPrice: string | null;
  costPrice: string | null;
  currency: string;
  trackInventory: boolean;
  reorderPoint: number | null;
  barcode: string | null;
}

type StatusFilter = "all" | "active" | "inactive";
type TypeFilter = "all" | "product" | "service";
type SkuState = "idle" | "checking" | "available" | "unavailable";

const units = ["each", "hour", "day", "month", "kg", "liter", "meter", "box"];

const unitLabels: Record<string, { en: string; ptBR: string }> = {
  each: { en: "Each", ptBR: "Unidade" },
  hour: { en: "Hour", ptBR: "Hora" },
  day: { en: "Day", ptBR: "Dia" },
  month: { en: "Month", ptBR: "Mês" },
  kg: { en: "Kg", ptBR: "Kg" },
  liter: { en: "Liter", ptBR: "Litro" },
  meter: { en: "Meter", ptBR: "Metro" },
  box: { en: "Box", ptBR: "Caixa" },
};

export function ItemsPage(props: { workspaceId: string }) {
  const [items, setItems] = useState<ItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ total: 0, products: 0, services: 0 });
  const [drawer, setDrawer] = useState<"create" | "edit" | null>(null);
  const [editingItem, setEditingItem] = useState<ItemRecord | null>(null);
  const [detailItem, setDetailItem] = useState<ItemRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ItemRecord | null>(null);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, statusFilter, typeFilter, page]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (typeFilter !== "all") params.set("itemType", typeFilter);
      params.set("page", String(page));
      params.set("limit", String(limit));
      const response = await fetchJson(`/erp/items?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load items");
      setItems(payload.items ?? []);
      setTotal(payload.total ?? 0);
      setCounts(payload.counts ?? { total: 0, products: 0, services: 0 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load items");
    } finally {
      setLoading(false);
    }
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("erp.items.list_title")}</h2>
          <p className="mt-1 text-sm text-slate-500">{t("erp.items.list_description")}</p>
        </div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => { setEditingItem(null); setDrawer("create"); }} type="button">
          {t("erp.items.new")}
        </button>
      </div>

      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard label={t("erp.items.total")} value={counts.total} />
        <SummaryCard label={t("erp.items.products")} value={counts.products} />
        <SummaryCard label={t("erp.items.services")} value={counts.services} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:w-auto sm:min-w-[280px]" placeholder={t("erp.items.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as TypeFilter); setPage(1); }}>
          <option value="all">{t("erp.items.type_all")}</option>
          <option value="product">{t("erp.items.product")}</option>
          <option value="service">{t("erp.items.service")}</option>
        </select>
        <select className="rounded-lg border border-surface-border px-3 py-2 text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as StatusFilter); setPage(1); }}>
          <option value="all">{t("erp.items.filter_all")}</option>
          <option value="active">{t("erp.items.active")}</option>
          <option value="inactive">{t("erp.items.inactive")}</option>
        </select>
      </div>

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : items.length === 0 ? <EmptyState onNew={() => { setEditingItem(null); setDrawer("create"); }} /> : <><ItemsTable items={items} onArchive={setArchiveTarget} onEdit={(item) => { setEditingItem(item); setDrawer("edit"); }} onView={setDetailItem} /><ItemsCards items={items} onView={setDetailItem} />{totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}</>}

      {(drawer === "create" || drawer === "edit") && <ItemFormDrawer item={drawer === "edit" ? editingItem : null} onClose={() => { setDrawer(null); setEditingItem(null); }} onSaved={() => { setDrawer(null); setEditingItem(null); void loadAll(); setSuccess(t(drawer === "create" ? "erp.items.created" : "erp.items.updated")); }} workspaceId={props.workspaceId} />}
      {detailItem && <ItemDetailDrawer item={detailItem} onClose={() => setDetailItem(null)} onEdit={(item) => { setDetailItem(null); setEditingItem(item); setDrawer("edit"); }} />}
      {archiveTarget && <ConfirmArchiveModal itemName={archiveTarget.name} onCancel={() => setArchiveTarget(null)} onConfirm={async () => { try { const response = await fetchJson(`/erp/items/${archiveTarget.id}`, { method: "DELETE", csrf: true, workspaceId: props.workspaceId }); const payload = await response.json(); if (!response.ok) throw new Error(payload.message ?? "Failed to archive"); setArchiveTarget(null); setSuccess(t("erp.items.archived")); void loadAll(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Failed to archive"); setArchiveTarget(null); } }} />}
    </div>
  );
}

function ItemFormDrawer(props: { workspaceId: string; item: ItemRecord | null; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [itemType, setItemType] = useState<"product" | "service">(props.item?.itemType ?? "product");
  const [trackInventory, setTrackInventory] = useState(props.item?.trackInventory ?? false);
  const [sku, setSku] = useState(props.item?.sku ?? "");
  const [category, setCategory] = useState(props.item?.category ?? "");
  const [categories, setCategories] = useState<string[]>([]);
  const [fullCategories, setFullCategories] = useState<Array<{ id: string; name: string; color: string | null }>>([]);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [showCatManager, setShowCatManager] = useState(false);
  const [catManagerError, setCatManagerError] = useState("");
  const [catEditId, setCatEditId] = useState<string | null>(null);
  const [catEditName, setCatEditName] = useState("");
  const [autoSku, setAutoSku] = useState(!props.item);
  const [skuState, setSkuState] = useState<SkuState>("idle");
  const [skuError, setSkuError] = useState("");

  useEffect(() => {
    if (!props.item || autoSku) void loadNextSku(itemType);
  }, [itemType, props.item?.id]);

  useEffect(() => {
    if (!sku) { setSkuState("idle"); setSkuError(""); return; }
    const timeout = setTimeout(() => { void validateSku(sku); }, 500);
    return () => clearTimeout(timeout);
  }, [sku, props.item?.id]);

  async function loadNextSku(type: "product" | "service") {
    try {
      const response = await fetchJson(`/erp/items/next-sku?itemType=${type}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok && payload.sku) {
        setSku(payload.sku);
        setAutoSku(true);
      }
    } catch { /* keep form usable even when preview fails */ }
  }

  async function loadCategories(search = "") {
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      const response = await fetchJson(`/erp/item-categories?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (response.ok) { const cats = payload.categories ?? []; setCategories(cats.map((c: { name: string }) => c.name)); setFullCategories(cats); }
    } catch { /* category picker remains usable for new values */ }
  }

  async function validateSku(value = sku): Promise<boolean> {
    const sanitized = sanitizeSku(value);
    if (!sanitized) { setSkuState("idle"); setSkuError(""); return true; }
    setSkuState("checking");
    setSkuError("");
    try {
      const params = new URLSearchParams({ sku: sanitized });
      if (props.item?.id) params.set("excludeItemId", props.item.id);
      const response = await fetchJson(`/v1/itens/verificar-sku?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to validate SKU");
      if (payload.available) {
        setSkuState("available");
        return true;
      } else {
        setSkuState("unavailable");
        setSkuError(t("erp.items.sku_in_use").replace("{name}", payload.item?.name ?? "-"));
        return false;
      }
    } catch (caught) {
      setSkuState("idle");
      setSkuError(caught instanceof Error ? caught.message : "Failed to validate SKU");
      return false;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const sanitizedSku = sanitizeSku(sku);
    if (skuState === "unavailable") return;
    if (sanitizedSku && !await validateSku(sanitizedSku)) return;

    setSaving(true);
    setError("");
    const form = new FormData(formElement);
    const name = String(form.get("name") ?? "").trim();
    if (!name) { setError(t("erp.items.name_required")); setSaving(false); return; }
    const payload: Record<string, unknown> = { name, itemType, sku: sanitizedSku, status: form.get("status") ?? "active", trackInventory: itemType === "product" && trackInventory };
    if (category.trim()) payload.category = normalizeCategory(category);
    for (const field of ["description", "unit", "currency", "barcode"]) { const value = String(form.get(field) ?? "").trim(); if (value) payload[field] = value; }
    for (const field of ["salesPrice", "costPrice", "reorderPoint"]) { const value = String(form.get(field) ?? "").trim(); if (value) payload[field] = Number(value); }
    const itemId = props.item?.id;
    try {
      const response = await fetchJson(itemId ? `/erp/items/${itemId}` : "/erp/items", { body: payload, csrf: true, method: itemId ? "PATCH" : "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(formatApiError(result));
      props.onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function handleSkuChange(value: string) {
    setAutoSku(false);
    setSku(sanitizeSku(value));
    setSkuState("idle");
    setSkuError("");
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30">
      <div className="h-full w-full max-w-2xl overflow-auto bg-white p-6 shadow-xl">
        <DrawerHeader title={props.item ? t("erp.items.edit") : t("erp.items.new")} onClose={props.onClose} />
        {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.items.type")}</h3>
            <div className="grid gap-2 sm:grid-cols-2"><TypeButton active={itemType === "product"} description={t("erp.items.product_description")} label={t("erp.items.product")} onClick={() => setItemType("product")} /><TypeButton active={itemType === "service"} description={t("erp.items.service_description")} label={t("erp.items.service")} onClick={() => { setItemType("service"); setTrackInventory(false); }} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2"><Field label={t("erp.items.name")} name="name" required defaultValue={props.item?.name} /><SkuField error={skuError} onBlur={() => void validateSku()} onChange={handleSkuChange} state={skuState} value={sku} /><CategoryField categories={categories} open={categoryOpen} value={category} onBlur={() => setCategoryOpen(false)} onChange={(value) => { setCategory(value); setCategoryOpen(true); void loadCategories(value); }} onFocus={() => { setCategoryOpen(true); void loadCategories(category); }} onSelect={async (value) => { setCategory(value); setCategoryOpen(false); const isNew = !categories.some((item) => item.toLowerCase() === value.toLowerCase()); if (isNew) { try { await fetchJson("/erp/item-categories", { body: { name: value }, csrf: true, method: "POST", workspaceId: props.workspaceId }); void loadCategories(); } catch { /* ignore */ } } }} onManage={() => setShowCatManager(true)} /><SelectField defaultValue={props.item?.unit ?? "each"} label={t("erp.items.unit")} name="unit" options={units} /><Field label={t("erp.items.sales_price")} name="salesPrice" type="number" defaultValue={props.item?.salesPrice} /><Field label={t("erp.items.cost_price")} name="costPrice" type="number" defaultValue={props.item?.costPrice} /><Field label={t("erp.items.currency")} name="currency" defaultValue={props.item?.currency ?? "BRL"} /><Field label={t("erp.items.barcode")} name="barcode" defaultValue={props.item?.barcode} /></div>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.items.description")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.item?.description ?? ""} name="description" rows={3} /></label>
          {itemType === "product" && <div className="rounded-panel border border-surface-border bg-slate-50 p-4"><label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input checked={trackInventory} onChange={(e) => setTrackInventory(e.target.checked)} type="checkbox" />{t("erp.items.track_inventory")}</label>{trackInventory && <div className="mt-3 max-w-xs"><Field label={t("erp.items.reorder_point")} name="reorderPoint" type="number" defaultValue={props.item?.reorderPoint?.toString()} /></div>}</div>}
          <div className="space-y-4"><h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.items.status")}</h3><select className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.item?.status ?? "active"} name="status"><option value="active">{t("erp.items.active")}</option><option value="inactive">{t("erp.items.inactive")}</option></select></div>
          <div className="flex items-center justify-end gap-3 border-t border-surface-border pt-5"><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving || skuState === "checking" || skuState === "unavailable"} type="submit">{saving ? t("common.saving") : t("common.save")}</button></div>
        </form>
      </div>

{showCatManager && <CategoryManager
  categories={fullCategories}
  onClose={() => { setShowCatManager(false); setCatEditId(null); setCatEditName(""); }}
  onSaved={() => { void loadCategories(); }}
  workspaceId={props.workspaceId}
  catEditId={catEditId}
  catEditName={catEditName}
  setCatEditId={setCatEditId}
  setCatEditName={setCatEditName}
  error={catManagerError}
  setError={setCatManagerError}
/>}
    </div>
  );
}

function CategoryManager(props: {
  categories: Array<{ id: string; name: string; color: string | null }>;
  catEditId: string | null;
  catEditName: string;
  error: string;
  onClose: () => void;
  onSaved: () => void;
  setCatEditId: (id: string | null) => void;
  setCatEditName: (name: string) => void;
  setError: (error: string) => void;
  workspaceId: string;
}) {
  const [newName, setNewName] = useState("");

  async function createCategory() {
    const name = normalizeCategory(newName);
    if (!name) return;
    try {
      const response = await fetchJson("/erp/item-categories", { body: { name }, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to create");
      setNewName("");
      props.onSaved();
    } catch (caught) { props.setError(caught instanceof Error ? caught.message : "Failed to create"); }
  }

  async function updateCategory(id: string) {
    const name = normalizeCategory(props.catEditName);
    if (!name) return;
    try {
      const response = await fetchJson(`/erp/item-categories/${id}`, { body: { name }, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to update");
      props.setCatEditId(null);
      props.setCatEditName("");
      props.onSaved();
    } catch (caught) { props.setError(caught instanceof Error ? caught.message : "Failed to update"); }
  }

  async function deleteCategory(id: string) {
    try {
      const response = await fetchJson(`/erp/item-categories/${id}`, { csrf: true, method: "DELETE", workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to archive");
      props.onSaved();
    } catch (caught) { props.setError(caught instanceof Error ? caught.message : "Failed to archive"); }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
      <section className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-panel bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{t("erp.item_categories.manage")}</h3>
          <button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button>
        </div>
        {props.error && <div className="mb-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"><span>{props.error}</span><button className="ml-2 text-red-600 opacity-60 hover:opacity-100" onClick={() => props.setError("")} type="button">&times;</button></div>}
        <div className="mb-4 flex items-center gap-2">
          <input className="min-w-0 flex-1 rounded-lg border border-surface-border px-3 py-2 text-sm" placeholder={t("erp.item_categories.new_placeholder")} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void createCategory(); } }} />
          <button className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => void createCategory()} type="button">{t("erp.item_categories.add")}</button>
        </div>
        <div className="space-y-1">
          {props.categories.map((cat) => (
            <div className="flex items-center justify-between rounded-lg border border-surface-border px-3 py-2" key={cat.id}>
              {props.catEditId === cat.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <input className="min-w-0 flex-1 rounded border border-surface-border px-2 py-1 text-sm" value={props.catEditName} onChange={(e) => props.setCatEditName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void updateCategory(cat.id); } if (e.key === "Escape") { props.setCatEditId(null); } }} autoFocus />
                  <button className="rounded bg-slate-900 px-2 py-1 text-xs text-white" onClick={() => void updateCategory(cat.id)} type="button">{t("common.save")}</button>
                  <button className="rounded border px-2 py-1 text-xs" onClick={() => props.setCatEditId(null)} type="button">{t("common.cancel")}</button>
                </div>
              ) : (
                <><span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cat.color ?? "#94a3b8" }} />{cat.name}</span>
                <div className="flex items-center gap-2">
                  <button className="text-xs text-slate-600 hover:text-slate-950" onClick={() => { props.setCatEditId(cat.id); props.setCatEditName(cat.name); }} type="button">{t("common.edit")}</button>
                  <button className="text-xs text-red-600 hover:text-red-700" onClick={() => { if (confirm(t("erp.item_categories.confirm_archive"))) void deleteCategory(cat.id); }} type="button">{t("common.archive")}</button>
                </div></>
              )}
            </div>
          ))}
          {props.categories.length === 0 && <p className="py-4 text-center text-sm text-slate-500">{t("erp.item_categories.no_categories_title")}</p>}
        </div>
      </section>
    </div>
  );
}

function ItemsTable(props: { items: ItemRecord[]; onView: (i: ItemRecord) => void; onEdit: (i: ItemRecord) => void; onArchive: (i: ItemRecord) => void }) {
  return <div className="hidden overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm md:block"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.items.name")}</th><th className="px-4 py-3 font-medium">{t("erp.items.type")}</th><th className="px-4 py-3 font-medium">{t("erp.items.sku")}</th><th className="px-4 py-3 font-medium">{t("erp.items.category")}</th><th className="px-4 py-3 font-medium">{t("erp.items.sales_price")}</th><th className="px-4 py-3 font-medium">{t("erp.items.status")}</th><th className="px-4 py-3 font-medium">{t("common.actions")}</th></tr></thead><tbody className="divide-y divide-slate-100">{props.items.map((item) => <tr className="hover:bg-slate-50" key={item.id}><td className="px-4 py-3 font-medium text-slate-900">{item.name}</td><td className="px-4 py-3"><TypeBadge type={item.itemType} /></td><td className="px-4 py-3 text-slate-600">{item.sku || "-"}</td><td className="px-4 py-3 text-slate-600">{item.category || "-"}</td><td className="px-4 py-3 text-slate-600">{formatMoney(item.salesPrice, item.currency)}</td><td className="px-4 py-3"><StatusBadge status={item.status} /></td><td className="px-4 py-3"><RowActions onArchive={() => props.onArchive(item)} onEdit={() => props.onEdit(item)} onView={() => props.onView(item)} /></td></tr>)}</tbody></table></div>;
}

function ItemsCards(props: { items: ItemRecord[]; onView: (i: ItemRecord) => void }) { return <div className="space-y-3 md:hidden">{props.items.map((item) => <div className="rounded-panel border border-surface-border bg-white p-4 shadow-sm" key={item.id}><div className="flex items-start justify-between"><div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-900">{item.name}</p><div className="mt-1"><TypeBadge type={item.itemType} /></div><p className="mt-0.5 truncate text-sm text-slate-500">{item.sku || item.category || "-"}</p></div><StatusBadge status={item.status} /></div><div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3"><span className="text-sm font-medium text-slate-700">{formatMoney(item.salesPrice, item.currency)}</span><button className="text-sm font-medium text-slate-600 hover:text-slate-950" onClick={() => props.onView(item)} type="button">{t("common.view")}</button></div></div>)}</div>; }
function ItemDetailDrawer(props: { item: ItemRecord; onClose: () => void; onEdit: (i: ItemRecord) => void }) { const { item } = props; return <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30"><div className="h-full w-full max-w-xl overflow-auto bg-white p-6 shadow-xl"><DrawerHeader title={t("erp.items.view")} onClose={props.onClose} /><div className="space-y-6"><div><h3 className="text-2xl font-semibold tracking-tight text-slate-900">{item.name}</h3><div className="mt-2 flex flex-wrap gap-2"><TypeBadge type={item.itemType} /><StatusBadge status={item.status} /></div></div><div className="grid gap-4 sm:grid-cols-2"><DetailField label={t("erp.items.sku")} value={item.sku} /><DetailField label={t("erp.items.category")} value={item.category} /><DetailField label={t("erp.items.unit")} value={item.unit} /><DetailField label={t("erp.items.barcode")} value={item.barcode} /><DetailField label={t("erp.items.sales_price")} value={formatMoney(item.salesPrice, item.currency)} /><DetailField label={t("erp.items.cost_price")} value={formatMoney(item.costPrice, item.currency)} /></div>{item.description && <DetailField label={t("erp.items.description")} value={item.description} />}{item.itemType === "product" && <div><h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("erp.items.inventory")}</h4><div className="rounded-panel border border-surface-border bg-slate-50 p-4"><p className="text-sm text-slate-600">{item.trackInventory ? t("erp.items.track_inventory") : t("erp.items.inventory_pending")}</p>{item.reorderPoint !== null && <p className="mt-1 text-xs text-slate-500">{t("erp.items.reorder_point")}: {item.reorderPoint}</p>}</div></div>}<div className="flex items-center gap-3 border-t border-surface-border pt-5"><button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => props.onEdit(item)} type="button">{t("common.edit")}</button></div></div></div></div>; }

function SkuField(props: { error: string; onBlur: () => void; onChange: (value: string) => void; state: SkuState; value: string }) {
  const border = props.state === "unavailable" ? "border-red-300 focus:border-red-500" : props.state === "available" ? "border-green-300 focus:border-green-500" : "border-surface-border";
  return <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.items.sku")}</span><input className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${border}`} name="sku" onBlur={props.onBlur} onChange={(e) => props.onChange(e.currentTarget.value)} value={props.value} /><span className={`mt-1 block text-xs ${props.state === "unavailable" ? "text-red-600" : props.state === "available" ? "text-green-600" : "text-slate-400"}`}>{props.error || (props.state === "checking" ? t("erp.items.sku_checking") : props.state === "available" ? t("erp.items.sku_available") : t("erp.items.sku_hint"))}</span></label>;
}

function CategoryField(props: { categories: string[]; onBlur: () => void; onChange: (value: string) => void; onFocus: () => void; onManage: () => void; onSelect: (value: string) => void; open: boolean; value: string }) {
  const normalized = normalizeCategory(props.value);
  const visible = props.categories.filter((item) => item.toLowerCase().includes(props.value.trim().toLowerCase()));
  const canCreate = normalized && !props.categories.some((item) => item.toLowerCase() === normalized.toLowerCase());
  return <label className="relative block text-sm"><span className="flex items-center gap-2 font-medium text-slate-700">{t("erp.items.category")}<button className="text-slate-400 hover:text-slate-700" onClick={props.onManage} title={t("erp.item_categories.manage")} type="button"><svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M12 15a3 3 0 100-6 3 3 0 000 6z"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg></button></span><input autoComplete="off" className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="categoryDisplay" onBlur={props.onBlur} onChange={(e) => props.onChange(e.currentTarget.value)} onFocus={props.onFocus} placeholder={t("erp.items.category_placeholder")} value={props.value} />{props.open && <div className="absolute z-[80] mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-surface-border bg-white shadow-lg"><div className="border-b border-slate-100 px-3 py-2 text-xs font-medium uppercase tracking-wide text-slate-500">{t("erp.items.recent_categories")}</div>{visible.length === 0 && !canCreate ? <div className="px-3 py-2 text-sm text-slate-500">{t("common.no_results")}</div> : null}{visible.map((catName) => <button className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50" key={catName} onMouseDown={(event) => { event.preventDefault(); props.onSelect(catName); }} type="button">{catName}</button>)}{canCreate && <button className="block w-full border-t border-slate-100 px-3 py-2 text-left text-sm font-medium text-slate-900 hover:bg-slate-50" onMouseDown={(event) => { event.preventDefault(); props.onSelect(normalized); }} type="button">{t("erp.items.create_category").replace("{category}", normalized)}</button>}</div>}</label>;
}

function SummaryCard(props: { label: string; value: number }) { return <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{props.value}</p></div>; }
function EmptyState(props: { onNew: () => void }) { return <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold text-slate-950">{t("erp.items.no_items_title")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.items.no_items_description")}</p><button className="mt-4 rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={props.onNew} type="button">{t("erp.items.create_first")}</button></div></div>; }
function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) { return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>; }
function DrawerHeader(props: { title: string; onClose: () => void }) { return <div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{props.title}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button></div>; }
function ConfirmArchiveModal(props: { itemName: string; onConfirm: () => void; onCancel: () => void }) { return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-6"><section className="max-h-[90vh] w-full max-w-md overflow-auto rounded-panel bg-white p-6 shadow-2xl"><h2 className="text-lg font-semibold text-slate-950">{t("erp.items.confirm_archive")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.items.confirm_archive_description")}</p><p className="mt-3 text-sm font-medium text-slate-700">{props.itemName}</p><div className="mt-6 flex items-center justify-end gap-3"><button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600" onClick={props.onCancel} type="button">{t("common.cancel")}</button><button className="rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700" onClick={props.onConfirm} type="button">{t("common.archive")}</button></div></section></div>; }
function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) { const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"; return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>; }
function StatusBadge(props: { status: string }) { const colors: Record<string, string> = { active: "bg-green-100 text-green-800", inactive: "bg-slate-100 text-slate-600", archived: "bg-red-100 text-red-600" }; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>{t(`erp.items.${props.status}`)}</span>; }
function TypeBadge(props: { type: "product" | "service" }) { const colors = props.type === "product" ? "bg-blue-100 text-blue-800" : "bg-violet-100 text-violet-800"; return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors}`}>{t(`erp.items.${props.type}`)}</span>; }
function RowActions(props: { onView: () => void; onEdit: () => void; onArchive: () => void }) { return <div className="flex justify-end gap-2"><button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onView} type="button">{t("common.view")}</button><button className="text-sm text-slate-600 hover:text-slate-950" onClick={props.onEdit} type="button">{t("common.edit")}</button><button className="text-sm text-red-600 hover:text-red-700" onClick={props.onArchive} type="button">{t("common.archive")}</button></div>; }
function TypeButton(props: { active: boolean; description: string; label: string; onClick: () => void }) { return <button className={`rounded-xl border px-4 py-3 text-left text-sm ${props.active ? "border-slate-900 bg-slate-900 text-white" : "border-surface-border text-slate-700 hover:bg-slate-50"}`} onClick={props.onClick} type="button"><span className="block font-semibold">{props.label}</span><span className="block text-xs opacity-75">{props.description}</span></button>; }
function Field(props: { defaultValue?: string | null; label: string; name: string; required?: boolean; type?: string }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}{props.required ? " *" : ""}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.defaultValue ?? ""} min={props.type === "number" ? "0" : undefined} name={props.name} required={props.required} step={props.type === "number" ? "0.01" : undefined} type={props.type ?? "text"} /></label>; }
function SelectField(props: { defaultValue: string; label: string; name: string; options: string[] }) { return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.defaultValue} name={props.name}>{props.options.map((option) => <option key={option} value={option}>{unitLabel(option)}</option>)}</select></label>; }
function DetailField(props: { label: string; value: string | null | undefined }) { return <div><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className="mt-0.5 text-sm text-slate-900">{props.value || "-"}</p></div>; }
function formatMoney(value: string | null | undefined, currency: string): string { return value ? `${currency} ${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"; }
function sanitizeSku(value: string): string { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-+/g, "-").toUpperCase(); }
function formatApiError(result: { message?: string }) { return result.message?.startsWith("sku_already_in_use:") ? t("erp.items.sku_in_use").replace("{name}", result.message.split(":").slice(1).join(":")) : result.message ?? "Failed to save"; }
function normalizeCategory(value: string): string { return value.trim().replace(/\s+/g, " ").replace(/^./, (letter) => letter.toUpperCase()); }
function unitLabel(value: string): string { const labels = unitLabels[value]; return getLocale() === "pt-BR" ? labels?.ptBR ?? value : labels?.en ?? value; }
