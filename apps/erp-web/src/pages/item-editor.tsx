import { getLocale, t } from "@scalyns/sdk";
import { Alert, Button, Field, Input, Overlay, Select, Textarea } from "@scalyns/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { erpErrorKind, erpErrorText, erpRequest, type ErpErrorKind } from "../erp-api";
import { erpText as text } from "../erp-text";
import { CategoryPicker } from "./item-categories";
import { itemBody, ItemFormError, itemUnit, itemUnits, normalizeSku, type ItemRecord } from "./item-form-model";
import { useErpDemoCurrency } from "../erp-demo";

type SkuResult = { value: string; status: "idle" | "checking" | "available" | "unavailable" | "error" };

export function ItemEditor({ categoryVersion, item, onClose, onManageCategories, onSaved, workspaceId }: {
  categoryVersion: number; item: ItemRecord | null; onClose: () => void; onManageCategories: () => void; onSaved: () => void; workspaceId: string;
}) {
  const [saving, setSaving] = useState(false);
  const defaultCurrency = useErpDemoCurrency();
  const [error, setError] = useState<ErpErrorKind | null>(null);
  const [itemType, setItemType] = useState(item?.itemType ?? "product");
  const [trackInventory, setTrackInventory] = useState(item?.trackInventory ?? false);
  const [automatic, setAutomatic] = useState(!item?.sku);
  const [sku, setSku] = useState(item?.sku ?? "");
  const [category, setCategory] = useState(item?.category ?? "");
  const [preview, setPreview] = useState<{ value: string; loading: boolean }>({ value: "", loading: false });
  const [skuResult, setSkuResult] = useState<SkuResult>({ value: "", status: "idle" });
  const nameRef = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const validation = useRef<AbortController | null>(null);
  const formId = useId();
  const skuDescriptionId = useId();
  const normalizedSku = normalizeSku(sku);

  useEffect(() => {
    setPreview({ value: "", loading: automatic });
    if (!automatic) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const result = await erpRequest<{ sku: string }>(`/erp/items/next-sku?itemType=${itemType}`, { workspaceId, signal: controller.signal });
        if (!controller.signal.aborted) setPreview({ value: result.sku, loading: false });
      } catch { if (!controller.signal.aborted) setPreview({ value: "", loading: false }); }
    })();
    return () => controller.abort();
  }, [automatic, itemType, workspaceId]);

  useEffect(() => {
    setSkuResult({ value: normalizedSku, status: automatic || !normalizedSku ? "idle" : "checking" });
    if (automatic || !normalizedSku) return;
    const controller = new AbortController();
    validation.current = controller;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const query = new URLSearchParams({ sku: normalizedSku });
          if (item?.id) query.set("excludeItemId", item.id);
          const result = await erpRequest<{ available: boolean }>(`/v1/itens/verificar-sku?${query}`, { workspaceId, signal: controller.signal });
          if (!controller.signal.aborted) setSkuResult({ value: normalizedSku, status: result.available ? "available" : "unavailable" });
        } catch { if (!controller.signal.aborted) setSkuResult({ value: normalizedSku, status: "error" }); }
      })();
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [automatic, item?.id, normalizedSku, workspaceId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    let body: ReturnType<typeof itemBody>;
    try { body = itemBody(Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)])), { itemType, automaticSku: automatic, sku, category, trackInventory }); }
    catch (failure) { if (failure instanceof ItemFormError) { setError("validation"); return; } throw failure; }
    lock.current = true; setSaving(true); setError(null);
    validation.current?.abort();
    try {
      if (!automatic) {
        const query = new URLSearchParams({ sku: body.sku });
        if (item?.id) query.set("excludeItemId", item.id);
        const result = await erpRequest<{ available: boolean }>(`/v1/itens/verificar-sku?${query}`, { workspaceId });
        setSkuResult({ value: body.sku, status: result.available ? "available" : "unavailable" });
        if (!result.available) { setError("sku"); return; }
      }
      await erpRequest(item ? `/erp/items/${encodeURIComponent(item.id)}` : "/erp/items", { method: item ? "PATCH" : "POST", body, csrf: true, workspaceId });
      onSaved();
    } catch (failure) {
      const kind = erpErrorKind(failure);
      setError(kind);
      if (!automatic) setSkuResult({ value: body.sku, status: kind === "sku" ? "unavailable" : "error" });
    } finally { lock.current = false; setSaving(false); }
  }

  const currentSkuStatus = skuResult.value === normalizedSku ? skuResult.status : "checking";
  const unitOptions = [...new Set([...itemUnits, ...(item?.unit ? [item.unit] : [])])];
  const currencies = [...new Set(["BRL", "USD", "EUR", ...(item?.currency ? [item.currency] : [])])];

  return <Overlay closeLabel={t("common.close")} footer={<div className="flex justify-end gap-2"><Button disabled={saving} onClick={onClose}>{t("common.cancel")}</Button><Button disabled={saving} form={formId} type="submit" variant="primary">{t(saving ? "common.saving" : "common.save")}</Button></div>} initialFocusRef={nameRef} onClose={() => { if (!saving) onClose(); }} open placement="right" size="md" title={t(item ? "erp.items.edit" : "erp.items.new")}>
    <form className="space-y-5" id={formId} onSubmit={submit}>
      {error ? <Alert tone="danger">{erpErrorText(error)}</Alert> : null}
      <fieldset className="space-y-5" disabled={saving}>
        <div aria-label={t("erp.items.type")} role="group"><p className="text-sm font-medium">{t("erp.items.type")}</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{(["product", "service"] as const).map((kind) => <button aria-pressed={itemType === kind} className={`rounded-lg border p-3 text-left text-sm ${itemType === kind ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-primary hover:bg-surface-canvas"}`} key={kind} onClick={() => { setItemType(kind); if (kind === "service") setTrackInventory(false); }} type="button"><span className="block font-semibold">{t(`erp.items.${kind}`)}</span><span className="mt-1 block text-xs opacity-80">{t(`erp.items.${kind}_description`)}</span></button>)}</div></div>
        <Field label={t("erp.items.name")}><Input defaultValue={item?.name ?? ""} name="name" ref={nameRef} required /></Field>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm"><input checked={automatic} onChange={(event) => setAutomatic(event.target.checked)} type="checkbox" />{text("Generate SKU automatically", "Gerar SKU automaticamente")}</label>
          <Field label={t("erp.items.sku")}><Input aria-describedby={skuDescriptionId} aria-invalid={!automatic && currentSkuStatus === "unavailable" || undefined} onBlur={() => { if (!automatic) setSku(normalizeSku(sku)); }} onChange={(event) => { setSku(event.target.value); setError(null); }} readOnly={automatic} required={!automatic} value={automatic ? preview.value : sku} /></Field>
          <p className={`text-xs leading-5 ${!automatic && currentSkuStatus === "unavailable" ? "text-danger-foreground" : "text-text-muted"}`} id={skuDescriptionId} role="status">
            {automatic ? preview.loading ? t("common.loading") : text("Preview only. The final code is generated on save.", "Apenas uma prévia. O código final é gerado ao salvar.") : currentSkuStatus === "checking" ? t("erp.items.sku_checking") : currentSkuStatus === "available" ? t("erp.items.sku_available") : currentSkuStatus === "unavailable" ? erpErrorText("sku") : currentSkuStatus === "error" ? text("Could not verify the code. Saving will check again.", "Não foi possível verificar o código. O salvamento verificará novamente.") : text("Enter a unique SKU for this company.", "Informe um SKU único nesta empresa.")}
          </p>
        </div>
        <CategoryPicker onChange={setCategory} onManage={onManageCategories} value={category} version={categoryVersion} workspaceId={workspaceId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("erp.items.unit")}><Select aria-label={t("erp.items.unit")} defaultValue={item?.unit ?? "each"} name="unit">{unitOptions.map((unit) => <option key={unit} value={unit}>{itemUnit(unit, getLocale())}</option>)}</Select></Field>
          <Field label={t("erp.items.currency")}><Select aria-label={t("erp.items.currency")} defaultValue={item?.currency ?? defaultCurrency} name="currency">{currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</Select></Field>
          {(["salesPrice", "costPrice"] as const).map((field) => <Field key={field} label={t(field === "salesPrice" ? "erp.items.sales_price" : "erp.items.cost_price")}><Input defaultValue={item?.[field] ?? ""} min="0" name={field} step="0.01" type="number" /></Field>)}
          <Field label={t("erp.items.barcode")}><Input defaultValue={item?.barcode ?? ""} name="barcode" /></Field>
        </div>
        <Field label={t("erp.items.description")}><Textarea aria-label={t("erp.items.description")} defaultValue={item?.description ?? ""} name="description" rows={3} /></Field>
        {itemType === "product" ? <section className="space-y-3 rounded-lg border border-surface-border bg-surface-canvas p-4"><label className="flex items-center gap-2 text-sm font-medium"><input checked={trackInventory} onChange={(event) => setTrackInventory(event.target.checked)} type="checkbox" />{t("erp.items.track_inventory")}</label>{trackInventory ? <Field label={t("erp.items.reorder_point")}><Input defaultValue={item?.reorderPoint ?? ""} min="0" name="reorderPoint" step="1" type="number" /></Field> : null}</section> : null}
        <Field label={t("erp.items.status")}><Select aria-label={t("erp.items.status")} defaultValue={item?.status ?? "active"} name="status"><option value="active">{t("erp.items.active")}</option><option value="inactive">{t("erp.items.inactive")}</option></Select></Field>
      </fieldset>
    </form>
  </Overlay>;
}
