import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent } from "react";

interface InventoryItem {
  item: { id: string; name: string; sku: string | null; reorderPoint: number | null };
  quantity: number;
}

interface MovementRecord {
  id: string;
  itemId: string;
  type: string;
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  notes: string | null;
  createdAt: string;
}

export function InventoryPage(props: { workspaceId: string }) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<MovementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const limit = 25;

  useEffect(() => { void loadAll(); }, [props.workspaceId, search, page]);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      params.set("page", String(page));
      params.set("limit", String(limit));
      const response = await fetchJson(`/erp/inventory?${params.toString()}`, { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load inventory");
      setItems(payload.items ?? []);
      setTotal(payload.total ?? 0);
      setMovements(payload.recentMovements ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load inventory");
    } finally {
      setLoading(false);
    }
  }

  const lowStock = items.filter((i) => i.item.reorderPoint !== null && i.quantity <= i.item.reorderPoint!);
  const outOfStock = items.filter((i) => i.quantity <= 0);
  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h2 className="text-2xl font-semibold tracking-tight">{t("erp.inventory.title")}</h2><p className="mt-1 text-sm text-slate-500">{t("erp.inventory.description")}</p></div>
        <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800" onClick={() => setShowMovementForm(true)} type="button">{t("erp.inventory.new_movement")}</button>
      </div>

      {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
      {success && <Banner variant="success" message={success} onClose={() => setSuccess("")} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard label={t("erp.inventory.total_products")} value={items.length} />
        <SummaryCard label={t("erp.inventory.low_stock")} value={lowStock.length} danger />
        <SummaryCard label={t("erp.inventory.out_of_stock")} value={outOfStock.length} danger />
      </div>

      <input className="w-full rounded-lg border border-surface-border px-3 py-2 text-sm sm:max-w-xs" placeholder={t("erp.inventory.search_placeholder")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />

      {loading ? <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div> : items.length === 0 ? (
        <div className="flex items-center justify-center py-20"><div className="text-center"><h3 className="text-lg font-semibold text-slate-950">{t("erp.inventory.no_products_title")}</h3><p className="mt-1 text-sm text-slate-500">{t("erp.inventory.no_products_description")}</p></div></div>
      ) : (
        <>
          <div className="overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.inventory.product")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.sku")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.quantity")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.status")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.reorder_point")}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{items.map((entry) => {
                const status = entry.quantity <= 0 ? "out" : entry.item.reorderPoint !== null && entry.quantity <= entry.item.reorderPoint ? "low" : "ok";
                return <tr className="hover:bg-slate-50" key={entry.item.id}><td className="px-4 py-3 font-medium text-slate-900">{entry.item.name}</td><td className="px-4 py-3 text-slate-600">{entry.item.sku || "-"}</td><td className="px-4 py-3"><span className={`font-semibold ${status === "out" ? "text-red-600" : status === "low" ? "text-amber-600" : "text-slate-900"}`}>{entry.quantity}</span></td><td className="px-4 py-3"><InventoryStatusBadge status={status} /></td><td className="px-4 py-3 text-slate-600">{entry.item.reorderPoint ?? "-"}</td></tr>;
              })}</tbody>
            </table>
          </div>
          {totalPages > 1 && <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />}

          {movements.length > 0 && (
            <div><h3 className="text-lg font-semibold text-slate-950">{t("erp.inventory.recent_movements")}</h3>
              <div className="mt-2 overflow-hidden rounded-panel border border-surface-border bg-white shadow-sm">
                <table className="w-full text-left text-sm">
                  <thead><tr className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-3 font-medium">{t("erp.inventory.movement_type")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.movement_qty")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.balance_after")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.movement_notes")}</th><th className="px-4 py-3 font-medium">{t("erp.inventory.movement_date")}</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{movements.map((m) => <tr className="hover:bg-slate-50" key={m.id}><td className="px-4 py-3"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${m.type === "in" ? "bg-green-100 text-green-800" : m.type === "out" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800"}`}>{t(`erp.inventory.movement_${m.type}`)}</span></td><td className="px-4 py-3 text-slate-600">{m.quantity}</td><td className="px-4 py-3 text-slate-600">{m.balanceAfter}</td><td className="px-4 py-3 text-slate-600">{m.notes || "-"}</td><td className="px-4 py-3 text-slate-600">{new Date(m.createdAt).toLocaleDateString()}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {showMovementForm && <MovementForm onClose={() => setShowMovementForm(false)} onSaved={() => { setShowMovementForm(false); void loadAll(); setSuccess(t("erp.inventory.movement_created")); }} workspaceId={props.workspaceId} />}
    </div>
  );
}

function MovementForm(props: { onClose: () => void; onSaved: () => void; workspaceId: string }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<Array<{ id: string; name: string; sku: string | null }>>([]);
  const [selectedItemId, setSelectedItemId] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const response = await fetchJson("/erp/items?limit=100", { workspaceId: props.workspaceId });
        const payload = await response.json();
        if (!response.ok) throw new Error(t("erp.inventory.movement_required"));
        setItems((payload.items ?? []).filter((item: { itemType: string; trackInventory: boolean }) => item.itemType === "product" && item.trackInventory));
      } catch { setError(t("erp.inventory.no_products_description")); }
    }
    void load();
  }, [props.workspaceId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const itemId = String(form.get("itemId") ?? "");
    const type = String(form.get("type") ?? "");
    const quantity = Number(form.get("quantity") ?? 0);
    if (!itemId || !type || quantity <= 0) { setError(t("erp.inventory.movement_required")); return; }
    setSaving(true);
    setError("");
    const payload: Record<string, unknown> = { itemId, type, quantity };
    const notes = String(form.get("notes") ?? "").trim();
    if (notes) payload.notes = notes;
    try {
      const response = await fetchJson("/erp/inventory/movements", { body: payload, csrf: true, method: "POST", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save");
      props.onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30">
      <div className="h-full w-full max-w-lg overflow-auto bg-white p-6 shadow-xl">
        <div className="mb-6 flex items-center justify-between"><h2 className="text-xl font-semibold">{t("erp.inventory.new_movement")}</h2><button className="rounded-lg border border-surface-border px-3 py-1 text-sm text-slate-600 hover:text-slate-900" onClick={props.onClose} type="button">{t("common.close")}</button></div>
        {error && <Banner variant="error" message={error} onClose={() => setError("")} />}
        <form className="space-y-5" onSubmit={handleSubmit}>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.inventory.product")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="itemId" value={selectedItemId} onChange={(e) => setSelectedItemId(e.target.value)}><option value="">{t("common.select")}</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} {item.sku ? `(${item.sku})` : ""}</option>)}</select></label>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.inventory.movement_type")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="type"><option value="">{t("common.select")}</option><option value="in">{t("erp.inventory.movement_in")}</option><option value="out">{t("erp.inventory.movement_out")}</option><option value="adjustment">{t("erp.inventory.movement_adjustment")}</option></select></label>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.inventory.movement_qty")}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" min="1" name="quantity" required step="1" type="number" /></label>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.inventory.movement_notes")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" name="notes" rows={2} /></label>
          <div className="flex items-center justify-end gap-3 border-t border-surface-border pt-5">
            <button className="rounded-lg border border-surface-border px-4 py-2 text-sm text-slate-600" onClick={props.onClose} type="button">{t("common.cancel")}</button>
            <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SummaryCard(props: { danger?: boolean; label: string; value: number }) {
  return <div className="rounded-[22px] border border-surface-border bg-white p-5 shadow-sm"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{props.label}</p><p className={`mt-2 text-3xl font-semibold tracking-tight ${props.danger && props.value > 0 ? "text-red-600" : "text-slate-950"}`}>{props.value}</p></div>;
}

function InventoryStatusBadge(props: { status: string }) {
  const colors: Record<string, string> = { ok: "bg-green-100 text-green-800", low: "bg-amber-100 text-amber-800", out: "bg-red-100 text-red-600" };
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${colors[props.status] ?? "bg-slate-100 text-slate-600"}`}>{t(`erp.inventory.status_${props.status}`)}</span>;
}

function Banner(props: { variant: "error" | "success"; message: string; onClose: () => void }) {
  const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800";
  return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>;
}

function Pagination(props: { page: number; totalPages: number; onPageChange: (p: number) => void }) {
  if (props.totalPages <= 1) return null;
  return <div className="flex items-center justify-center gap-2 pt-2"><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)} type="button">&larr;</button><span className="text-sm text-slate-600">{props.page} / {props.totalPages}</span><button className="rounded-lg border border-surface-border px-3 py-1 text-sm disabled:opacity-40" disabled={props.page >= props.totalPages} onClick={() => props.onPageChange(props.page + 1)} type="button">&rarr;</button></div>;
}
