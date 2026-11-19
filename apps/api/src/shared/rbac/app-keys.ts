export const productApps = ["crm", "erp"] as const;
export type ProductAppKey = (typeof productApps)[number];
export type InvitationSourceApp = "workspace" | ProductAppKey;

export function isProductAppKey(value: unknown): value is ProductAppKey {
  return value === "crm" || value === "erp";
}

/** Server-side policy: product-originated invitations are limited to that product. */
export function invitationAppsForSource(source: InvitationSourceApp, requested?: readonly string[]): ProductAppKey[] {
  if (source === "crm") return ["crm"];
  if (source === "erp") return ["erp"];
  return [...new Set((requested ?? []).filter(isProductAppKey))];
}
