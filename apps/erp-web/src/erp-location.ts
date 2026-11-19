export type ErpPage = "dashboard" | "customers" | "vendors" | "items" | "inventory" | "quotes" | "orders" | "invoices" | "expenses" | "reports" | "settings" | "administration" | "integrations" | "connections";
const pages: readonly string[] = ["dashboard", "customers", "vendors", "items", "inventory", "quotes", "orders", "invoices", "expenses", "reports", "settings", "administration", "integrations", "connections"];

export function readErpLocation(href: string): { page: ErpPage; workspaceId: string } {
  const url = new URL(href);
  const page = url.searchParams.get("page");
  return { page: page === "payments" ? "invoices" : pages.includes(page ?? "") ? page as ErpPage : "dashboard", workspaceId: url.searchParams.get("workspaceId") ?? "" };
}

export function isErpOAuthConsent(href: string) { return new URL(href).searchParams.get("page") === "oauth-consent"; }

export function resolveErpWorkspace(input: { availableIds: string[]; requestedId: string; storedId: string; currentId?: string | null }): string | null {
  if (input.requestedId) return input.availableIds.includes(input.requestedId) ? input.requestedId : null;
  return [input.storedId, input.currentId, ...input.availableIds].find((id) => id && input.availableIds.includes(id)) ?? null;
}

export function canOpenErpPage(page: ErpPage, permissions: string[]): boolean {
  if (page === "settings") return permissions.includes("erp.manage_settings");
  if (page === "reports") return permissions.includes("erp.view_financial_reports");
  if (page === "integrations") return permissions.includes("integrations.read.workspace");
  if (page === "administration") return permissions.includes("memberships.read.workspace");
  if (page === "connections") return true;
  return permissions.includes("erp.view.workspace");
}

export function platformReturnUrl(configured: string | undefined, origin: string, development: boolean, workspaceId = ""): string | null {
  const base = configured?.trim() || (development ? "http://localhost:3000" : "");
  if (!base) return null;
  try {
    const url = new URL(base, origin);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.origin === origin && url.pathname === "/") return null;
    if (workspaceId) url.searchParams.set("workspaceId", workspaceId);
    return url.href;
  } catch { return null; }
}
