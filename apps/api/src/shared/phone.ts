import { sql, type SQLWrapper } from "drizzle-orm";

/** Cross-provider phone identity. Providers format the same number differently
 * (country code 1/55, trunk zero, punctuation). Matching uses the last ten
 * digits, which is the national significant number for NANP and preserves the
 * subscriber + area digits for Brazilian numbers stored with or without DDI. */
export function phoneMatchKey(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function phonesMatch(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = phoneMatchKey(left), b = phoneMatchKey(right);
  return Boolean(a && b && a === b);
}

/** SQL expression mirroring phoneMatchKey for indexed lookups. */
export function phoneMatchKeySql(column: SQLWrapper) {
  return sql`right(regexp_replace(${column}, '[^0-9]', '', 'g'), 10)`;
}
