import { fetchJson, t } from "@scalyns/sdk";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

interface ErpSettingsRecord {
  id: string;
  companyLegalName: string | null;
  companyDisplayName: string | null;
  taxId: string | null;
  billingEmail: string | null;
  phone: string | null;
  address: string | null;
  defaultCurrency: string;
  quotePrefix: string;
  orderPrefix: string;
  invoicePrefix: string;
  nextQuoteNumber: number;
  nextOrderNumber: number;
  nextInvoiceNumber: number;
  defaultPaymentTerms: string;
  defaultInvoiceNotes: string | null;
  defaultInvoiceFooter: string | null;
  defaultDueDays: number;
  allowNegativeStock: boolean;
  automaticStockMovement: string;
}

export function SettingsPage(props: { workspaceId: string }) {
  const [settings, setSettings] = useState<ErpSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => { void loadSettings(); }, [props.workspaceId]);

  async function loadSettings() {
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson("/erp/settings", { workspaceId: props.workspaceId });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message ?? "Failed to load settings");
      setSettings(payload.settings);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      address: text(form, "address"),
      allowNegativeStock: form.get("allowNegativeStock") === "on",
      automaticStockMovement: text(form, "automaticStockMovement"),
      billingEmail: text(form, "billingEmail"),
      companyDisplayName: text(form, "companyDisplayName"),
      companyLegalName: text(form, "companyLegalName"),
      defaultCurrency: text(form, "defaultCurrency") || "BRL",
      defaultDueDays: number(form, "defaultDueDays"),
      defaultInvoiceFooter: text(form, "defaultInvoiceFooter"),
      defaultInvoiceNotes: text(form, "defaultInvoiceNotes"),
      defaultPaymentTerms: text(form, "defaultPaymentTerms"),
      invoicePrefix: text(form, "invoicePrefix") || "INV",
      nextInvoiceNumber: number(form, "nextInvoiceNumber"),
      nextOrderNumber: number(form, "nextOrderNumber"),
      nextQuoteNumber: number(form, "nextQuoteNumber"),
      orderPrefix: text(form, "orderPrefix") || "PED",
      phone: text(form, "phone"),
      quotePrefix: text(form, "quotePrefix") || "ORC",
      taxId: text(form, "taxId"),
    };

    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetchJson("/erp/settings", { body: payload, csrf: true, method: "PATCH", workspaceId: props.workspaceId });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "Failed to save settings");
      setSettings(result.settings);
      setSuccess(t("erp.settings.saved"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="flex items-center justify-center py-20"><p className="text-sm text-slate-500">{t("common.loading")}</p></div>;
  }

  if (!settings) {
    return <Banner message={error || t("erp.settings.load_failed")} variant="error" onClose={() => setError("")} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{t("erp.settings.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("erp.settings.description")}</p>
      </div>

      {error && <Banner message={error} variant="error" onClose={() => setError("")} />}
      {success && <Banner message={success} variant="success" onClose={() => setSuccess("")} />}

      <form className="space-y-6" key={settings.id} onSubmit={handleSubmit}>
        <Section description={t("erp.settings.company_description")} title={t("erp.settings.company_profile")}>
          <TextField defaultValue={settings.companyDisplayName} label={t("erp.settings.company_display_name")} name="companyDisplayName" />
          <TextField defaultValue={settings.companyLegalName} label={t("erp.settings.company_legal_name")} name="companyLegalName" />
          <TextField defaultValue={settings.taxId} label={t("erp.settings.tax_id")} name="taxId" />
          <TextField defaultValue={settings.billingEmail} label={t("erp.settings.billing_email")} name="billingEmail" type="email" />
          <TextField defaultValue={settings.phone} label={t("erp.settings.phone")} name="phone" />
          <label className="block text-sm sm:col-span-2"><span className="font-medium text-slate-700">{t("erp.settings.address")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={settings.address ?? ""} name="address" rows={3} /></label>
        </Section>

        <Section description={t("erp.settings.numbering_description")} title={t("erp.settings.numbering")}> 
          <TextField defaultValue={settings.defaultCurrency} label={t("erp.settings.default_currency")} name="defaultCurrency" maxLength={3} />
          <TextField defaultValue={settings.quotePrefix} label={t("erp.settings.quote_prefix")} name="quotePrefix" />
          <TextField defaultValue={settings.nextQuoteNumber} label={t("erp.settings.next_quote_number")} min={1} name="nextQuoteNumber" type="number" />
          <TextField defaultValue={settings.orderPrefix} label={t("erp.settings.order_prefix")} name="orderPrefix" />
          <TextField defaultValue={settings.nextOrderNumber} label={t("erp.settings.next_order_number")} min={1} name="nextOrderNumber" type="number" />
          <TextField defaultValue={settings.invoicePrefix} label={t("erp.settings.invoice_prefix")} name="invoicePrefix" />
          <TextField defaultValue={settings.nextInvoiceNumber} label={t("erp.settings.next_invoice_number")} min={1} name="nextInvoiceNumber" type="number" />
        </Section>

        <Section description={t("erp.settings.invoice_description")} title={t("erp.settings.invoice_defaults")}> 
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.settings.payment_terms")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={settings.defaultPaymentTerms} name="defaultPaymentTerms"><option value="due_on_receipt">{t("erp.settings.terms_due_on_receipt")}</option><option value="net_7">{t("erp.settings.terms_net_7")}</option><option value="net_15">{t("erp.settings.terms_net_15")}</option><option value="net_30">{t("erp.settings.terms_net_30")}</option><option value="custom">{t("erp.settings.terms_custom")}</option></select></label>
          <TextField defaultValue={settings.defaultDueDays} label={t("erp.settings.default_due_days")} min={0} name="defaultDueDays" type="number" />
          <label className="block text-sm sm:col-span-2"><span className="font-medium text-slate-700">{t("erp.settings.default_invoice_notes")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={settings.defaultInvoiceNotes ?? ""} name="defaultInvoiceNotes" rows={3} /></label>
          <label className="block text-sm sm:col-span-2"><span className="font-medium text-slate-700">{t("erp.settings.default_invoice_footer")}</span><textarea className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={settings.defaultInvoiceFooter ?? ""} name="defaultInvoiceFooter" rows={2} /></label>
        </Section>

        <Section description={t("erp.settings.inventory_description")} title={t("erp.settings.inventory_behavior")}> 
          <label className="flex items-center gap-3 rounded-lg border border-surface-border bg-white px-3 py-3 text-sm"><input defaultChecked={settings.allowNegativeStock} name="allowNegativeStock" type="checkbox" /><span><strong className="block text-slate-800">{t("erp.settings.allow_negative_stock")}</strong><span className="text-xs text-slate-500">{t("erp.settings.allow_negative_stock_help")}</span></span></label>
          <label className="block text-sm"><span className="font-medium text-slate-700">{t("erp.settings.automatic_stock_movement")}</span><select className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={settings.automaticStockMovement} name="automaticStockMovement"><option value="manual_only">{t("erp.settings.stock_manual_only")}</option><option value="on_order_fulfilled">{t("erp.settings.stock_on_order_fulfilled")}</option><option value="on_invoice_issued">{t("erp.settings.stock_on_invoice_issued")}</option></select></label>
        </Section>

        <div className="flex justify-end border-t border-surface-border pt-5">
          <button className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={saving} type="submit">{saving ? t("common.saving") : t("common.save")}</button>
        </div>
      </form>
    </div>
  );
}

function Section(props: { children: ReactNode; description: string; title: string }) {
  return <section className="rounded-panel border border-surface-border bg-white p-5 shadow-sm"><div className="mb-5"><h3 className="text-lg font-semibold text-slate-950">{props.title}</h3><p className="mt-1 text-sm text-slate-500">{props.description}</p></div><div className="grid gap-4 sm:grid-cols-2">{props.children}</div></section>;
}

function TextField(props: { defaultValue: number | string | null; label: string; maxLength?: number; min?: number; name: string; type?: string }) {
  return <label className="block text-sm"><span className="font-medium text-slate-700">{props.label}</span><input className="mt-1 w-full rounded-lg border border-surface-border px-3 py-2 text-sm" defaultValue={props.defaultValue ?? ""} maxLength={props.maxLength} min={props.min} name={props.name} type={props.type ?? "text"} /></label>;
}

function Banner(props: { message: string; onClose: () => void; variant: "error" | "success" }) {
  const bg = props.variant === "error" ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800";
  return <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm ${bg}`}><span>{props.message}</span><button className="ml-2 text-current opacity-60 hover:opacity-100" onClick={props.onClose} type="button">&times;</button></div>;
}

function text(form: FormData, key: string): string {
  return String(form.get(key) ?? "").trim();
}

function number(form: FormData, key: string): number {
  return Number(form.get(key) ?? 0);
}
