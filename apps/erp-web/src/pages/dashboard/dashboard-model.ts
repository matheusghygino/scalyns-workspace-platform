import type { ErpDashboardAnalytics } from "@scalyns/erp-domain";

export type DashboardView = "overview" | "finance" | "sales" | "inventory";
export type PeriodPreset = "month" | "7d" | "30d" | "quarter" | "year" | "custom";
export interface DashboardFilters { from: string; to: string; currency: string; grain: "auto" | "day" | "week" | "month"; }
export const sectionIds = ["trend", "insights", "aging", "commitments", "pipeline", "categories", "customers", "items", "stock", "agenda"] as const;
export type SectionId = typeof sectionIds[number];
export interface DashboardSection { id: SectionId; visible: boolean; size: "half" | "wide" | "narrow" | "full"; }
export interface DashboardPreferences { view: DashboardView; compare: boolean; sections: DashboardSection[]; }

export function periodDates(preset: PeriodPreset, now = new Date()): Pick<DashboardFilters, "from" | "to"> {
  const to = now.toISOString().slice(0, 10);
  const end = new Date(`${to}T00:00:00Z`);
  const start = new Date(end);
  if (preset === "7d" || preset === "30d") start.setUTCDate(start.getUTCDate() - (preset === "7d" ? 6 : 29));
  else if (preset === "year") { start.setUTCMonth(0); start.setUTCDate(1); }
  else if (preset === "quarter") { start.setUTCDate(1); start.setUTCMonth(Math.floor(start.getUTCMonth() / 3) * 3); }
  else start.setUTCDate(1);
  return { from: start.toISOString().slice(0, 10), to };
}
export function validDashboardFilters(filters: DashboardFilters): boolean {
  const valid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  const days = (Date.parse(filters.to) - Date.parse(filters.from)) / 86_400_000 + 1;
  return valid(filters.from) && valid(filters.to) && days >= 1 && days <= 366;
}
export function dashboardQuery(filters: DashboardFilters): string {
  const query = new URLSearchParams({ from: filters.from, to: filters.to, grain: filters.grain });
  if (filters.currency) query.set("currency", filters.currency);
  return query.toString();
}
export function defaultDashboardPreferences(view: DashboardView = "overview"): DashboardPreferences {
  const enabled: Record<DashboardView, readonly SectionId[]> = {
    overview: sectionIds, finance: ["trend", "insights", "aging", "commitments", "categories", "agenda"],
    sales: ["trend", "insights", "pipeline", "customers", "items", "agenda"], inventory: ["stock", "insights", "items"],
  };
  const order: readonly SectionId[] = view === "inventory" ? ["stock", "insights", ...sectionIds.filter((id) => id !== "stock" && id !== "insights")] : sectionIds;
  return { view, compare: true, sections: order.map((id) => ({ id, visible: enabled[view].includes(id), size: id === "trend" || view === "inventory" && id === "stock" ? "wide" : id === "insights" ? "narrow" : "half" })) };
}
export function readDashboardPreferences(raw: string | null): DashboardPreferences {
  try {
    const input = JSON.parse(raw ?? "null") as Partial<DashboardPreferences> | null;
    if (!input || !["overview", "finance", "sales", "inventory"].includes(String(input.view)) || !Array.isArray(input.sections)) return defaultDashboardPreferences();
    const defaults = defaultDashboardPreferences(input.view);
    const sections = input.sections.filter((entry, index, all) => entry && sectionIds.includes(entry.id) && ["half", "wide", "narrow", "full"].includes(entry.size) && typeof entry.visible === "boolean" && all.findIndex((other) => other?.id === entry.id) === index);
    return { ...defaults, compare: input.compare !== false, sections: [...sections, ...defaults.sections.filter((entry) => !sections.some((existing) => existing.id === entry.id))] };
  } catch { return defaultDashboardPreferences(); }
}

/** Aggregate amounts can exceed a single document's limit and can be negative. */
function decimalCents(value: string | number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw new Error("invalid_dashboard_decimal");
  return (match[1] ? -1n : 1n) * (BigInt(match[2]!) * 100n + BigInt((match[3] ?? "").padEnd(2, "0")));
}
export function dashboardMoney(value: string, currency: string, locale = "en"): string {
  try {
    const cents = decimalCents(value); const negative = value.startsWith("-"); const absolute = cents < 0n ? -cents : cents;
    const whole = absolute / 100n; const fraction = String(absolute % 100n).padStart(2, "0");
    const formatter = new Intl.NumberFormat(locale === "pt-BR" ? "pt-BR" : "en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return formatter.formatToParts(whole === 0n && negative ? -0 : negative ? -whole : whole).map((part) => part.type === "fraction" ? fraction : part.value).join("");
  } catch { return "—"; }
}
export function moneyDifference(left: string, right: string): string {
  const difference = decimalCents(left) - decimalCents(right); const absolute = difference < 0n ? -difference : difference;
  return `${difference < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}
export function dashboardChange(current: string | number, previous: string | number): number | null {
  const before = decimalCents(previous); if (before === 0n) return null;
  return Number((decimalCents(current) - before) * 10_000n / (before < 0n ? -before : before)) / 100;
}
export function shareOf(value: string, total: string): number {
  const denominator = decimalCents(total); return denominator <= 0n ? 0 : Number(decimalCents(value) * 10_000n / denominator) / 100;
}
export function dashboardDate(value: string, locale = "en", short = false): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(locale === "pt-BR" ? "pt-BR" : "en-US", { timeZone: "UTC", day: "2-digit", month: short ? "short" : "2-digit", ...(short ? {} : { year: "numeric" as const }) });
}

export function dashboardCsv(data: ErpDashboardAnalytics, locale: string): string {
  const pt = locale === "pt-BR";
  const rows: Array<Array<string | number | null>> = [[pt ? "Seção" : "Section", pt ? "Indicador / registro" : "Metric / record", pt ? "Data / estado" : "Date / state", pt ? "Valor" : "Value", pt ? "Anterior" : "Previous", pt ? "Moeda" : "Currency", pt ? "Quantidade" : "Count", pt ? "Contexto" : "Context"]];
  rows.push(["metadata", "workspace_period", `${data.period.from} / ${data.period.to}`, null, null, data.currency, null, `UTC; generatedAt=${data.generatedAt}; asOf=${data.asOf}`]);
  rows.push(["metadata", "workspace_id", null, null, null, null, null, data.workspaceId]);
  rows.push(["metadata", "comparison_period", `${data.previousPeriod.from} / ${data.previousPeriod.to}`, null, null, data.currency, null, "Equal-length preceding period"]);
  for (const [key, value] of Object.entries(data.current)) rows.push(["period", key, null, value, data.previous[key as keyof typeof data.previous], data.currency, null, "Business/payment dates; see metric definitions"]);
  for (const [key, value] of Object.entries(data.snapshot)) rows.push(["current_snapshot", key, data.asOf, value, null, data.currency, null, "All dates; current balance"]);
  for (const row of data.trend) for (const key of ["billed", "received", "expenses"] as const) rows.push(["trend", key, row.date, row[key], null, data.currency, null, data.grain]);
  for (const row of data.aging) rows.push(["aging_receivables", row.bucket, data.asOf, row.receivables, null, data.currency, row.receivableCount, "Current unpaid balances"], ["aging_payables", row.bucket, data.asOf, row.payables, null, data.currency, row.payableCount, "Current unpaid balances"]);
  for (const row of data.commitments) rows.push(["due_receivables", "receivables", `${row.from} / ${row.to}`, row.receivables, null, data.currency, null, "Scheduled balances; not bank cash"], ["due_payables", "payables", `${row.from} / ${row.to}`, row.payables, null, data.currency, null, "Scheduled balances; not bank cash"]);
  for (const key of ["topCustomers", "expenseCategories", "quotes", "orders"] as const) for (const row of data[key]) {
    const label = "label" in row ? key === "expenseCategories" && row.id === "other" ? pt ? "Outras categorias" : "Other categories" : row.label || (pt ? "Sem identificação" : "Uncategorized / unnamed") : row.status;
    rows.push([key, label, null, row.amount, null, data.currency, row.count, key === "orders" || key === "quotes" ? "Created in selected period" : "Selected period"]);
  }
  for (const row of data.topItems) rows.push(["topItems", row.label, null, row.amount, null, data.currency, row.quantity, "Line totals excluding header taxes; top 8"]);
  for (const row of data.stockRisks) rows.push(["stockRisk", row.label, row.sku, row.costPrice, null, data.currency, row.quantity, `unit=${row.unit}; reorderPoint=${row.reorderPoint ?? ""}`]);
  for (const row of data.dueSoon) rows.push([row.kind, row.label, row.dueDate, row.amount, null, data.currency, null, row.party]);
  rows.push(["definition", "operatingBalance", null, null, null, null, null, "Billed minus issued expenses; not net profit, gross margin or cash balance"], ["definition", "received", null, null, null, null, null, "Recorded non-void receipts by payment date; not invoice accumulated amountPaid"], ["definition", "inventoryValue", null, null, null, null, null, "Current quantities times current catalog costs; unpriced items excluded"]);
  return `\uFEFF${rows.map((row) => row.map((value) => {
    let cell = String(value ?? "");
    if ((/^\s*[=+@-]/.test(cell) || /^[\t\r\n]/.test(cell)) && !/^-?\d+(?:\.\d+)?$/.test(cell)) cell = `'${cell}`;
    return `"${cell.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n")}`;
}
