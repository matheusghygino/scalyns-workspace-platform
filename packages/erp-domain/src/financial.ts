export type MoneyInput = string | number;
export type FinancialErrorCode = "invalid_amount" | "amount_precision" | "amount_out_of_range" | "invalid_quantity" | "invalid_discount" | "conflicting_discounts" | "discount_exceeds_subtotal" | "at_least_one_line";

export class FinancialError extends Error {
  constructor(public readonly code: FinancialErrorCode) { super(code); }
}

// Matches NUMERIC(14, 2) in the existing financial tables.
export const MAX_MONEY_CENTS = 99_999_999_999_999n;
export const MAX_LINE_QUANTITY = 2_147_483_647;

/** Parse decimal amounts exactly. Sub-cent inputs are rejected, never silently rounded. */
export function moneyToCents(value: MoneyInput): bigint {
  if (typeof value === "number" && !Number.isFinite(value)) throw new FinancialError("invalid_amount");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) throw new FinancialError("invalid_amount");
  const fraction = match[2] ?? "";
  if (/[1-9]/.test(fraction.slice(2))) throw new FinancialError("amount_precision");
  if (match[1]!.replace(/^0+/, "").length > 12) throw new FinancialError("amount_out_of_range");
  const cents = BigInt(match[1]!) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  if (cents > MAX_MONEY_CENTS) throw new FinancialError("amount_out_of_range");
  return cents;
}

export function centsToMoney(cents: bigint): string {
  if (cents < 0n || cents > MAX_MONEY_CENTS) throw new FinancialError("amount_out_of_range");
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

export interface DocumentLineNumbers {
  quantity: number;
  unitPrice: MoneyInput;
  discountAmount?: MoneyInput;
  discountPercent?: MoneyInput;
}

export interface CalculatedLine {
  quantity: number;
  unitPrice: string;
  discountAmount: string;
  discountPercent: string;
  discountApplied: string;
  subtotal: string;
  total: string;
}

/** Percentage discounts use half-up rounding per line; document totals sum persisted line cents. */
export function calculateDocumentTotals(input: readonly DocumentLineNumbers[]) {
  if (!input.length) throw new FinancialError("at_least_one_line");
  let subtotal = 0n;
  let discountTotal = 0n;
  let total = 0n;
  const lines: CalculatedLine[] = input.map((line) => {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0 || line.quantity > MAX_LINE_QUANTITY) throw new FinancialError("invalid_quantity");
    const price = moneyToCents(line.unitPrice);
    const fixed = moneyToCents(line.discountAmount ?? 0);
    const percent = moneyToCents(line.discountPercent ?? 0);
    if (percent > 10_000n) throw new FinancialError("invalid_discount");
    if (fixed > 0n && percent > 0n) throw new FinancialError("conflicting_discounts");
    const gross = price * BigInt(line.quantity);
    const discount = percent > 0n ? (gross * percent + 5_000n) / 10_000n : fixed;
    if (discount > gross) throw new FinancialError("discount_exceeds_subtotal");
    subtotal += gross; discountTotal += discount; total += gross - discount;
    return { quantity: line.quantity, unitPrice: centsToMoney(price), discountAmount: centsToMoney(fixed), discountPercent: centsToMoney(percent), discountApplied: centsToMoney(discount), subtotal: centsToMoney(gross), total: centsToMoney(gross - discount) };
  });
  return { subtotal: centsToMoney(subtotal), discountTotal: centsToMoney(discountTotal), taxTotal: "0.00", total: centsToMoney(total), lines };
}
