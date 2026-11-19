export interface ItemRecord {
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

export const itemUnits = ["each", "hour", "day", "month", "kg", "liter", "meter", "box"];

export function itemUnit(value: string, locale: string): string {
  const labels: Record<string, [string, string]> = { each: ["Each", "Unidade"], hour: ["Hour", "Hora"], day: ["Day", "Dia"], month: ["Month", "Mês"], kg: ["Kg", "Kg"], liter: ["Liter", "Litro"], meter: ["Meter", "Metro"], box: ["Box", "Caixa"] };
  return labels[value]?.[locale === "pt-BR" ? 1 : 0] ?? value;
}

export function normalizeSku(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-+/g, "-").toUpperCase();
}

export function normalizeCategory(value: string): string { return value.trim().replace(/\s+/g, " ").replace(/^./, (letter) => letter.toUpperCase()); }

export class ItemFormError extends Error {}

function optionalNumber(value: string, integer = false): number | "" {
  if (!value.trim()) return "";
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || integer && !Number.isInteger(number)) throw new ItemFormError("invalid_number");
  return number;
}

/** Draft values are captured before async SKU validation so submissions have a stable payload. */
export function itemBody(values: Record<string, string>, options: { itemType: "product" | "service"; automaticSku: boolean; sku: string; category: string; trackInventory: boolean }) {
  const name = (values.name ?? "").trim();
  const currency = (values.currency ?? "").trim().toUpperCase();
  const sku = options.automaticSku ? "" : normalizeSku(options.sku);
  if (!name || !/^[A-Z]{3}$/.test(currency) || !options.automaticSku && !sku) throw new ItemFormError("invalid_fields");
  const trackInventory = options.itemType === "product" && options.trackInventory;
  return {
    name, itemType: options.itemType, sku, category: normalizeCategory(options.category),
    status: values.status === "inactive" ? "inactive" as const : "active" as const,
    description: (values.description ?? "").trim(), unit: (values.unit ?? "each").trim() || "each", currency,
    barcode: (values.barcode ?? "").trim(), salesPrice: optionalNumber(values.salesPrice ?? ""), costPrice: optionalNumber(values.costPrice ?? ""),
    trackInventory, reorderPoint: trackInventory ? optionalNumber(values.reorderPoint ?? "", true) : "" as const,
  };
}

export function itemMoney(value: string | null | undefined, currency: string, locale: string): string {
  if (value == null || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  try { return new Intl.NumberFormat(locale, { style: "currency", currency }).format(number); }
  catch { return `${currency} ${number.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
}
