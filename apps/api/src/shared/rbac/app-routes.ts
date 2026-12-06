import type { ProductAppKey } from "./app-keys.js";

const productPrefixes: Array<[ProductAppKey, readonly string[]]> = [
  ["crm", [
    "/crm", "/contacts", "/organizations", "/pipelines", "/stages", "/leads", "/lead-notes", "/lead-sources",
    "/pipeline-tags", "/activities", "/activity-types", "/activity-tags", "/calendar", "/communications",
    "/email", "/sms", "/sms-marketing", "/automations", "/automation-runs", "/analytics", "/dashboard",
    "/dashboards", "/ai", "/connectors", "/fields", "/files", "/work-requests", "/work-request-boards",
    "/work-request-checklist", "/acquisition", "/lifecycle", "/people", "/people-feedbacks", "/team-feedbacks",
    "/reconciliation", "/social",
  ]],
  ["erp", ["/erp", "/v1"]],
];

/** Core routes (workspaces, access administration, auth, assistant, integrations admin and OAuth) stay app-neutral. */
export function requiredProductApp(pathname: string): ProductAppKey | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const [appKey, prefixes] of productPrefixes) {
    if (prefixes.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`))) return appKey;
  }
  return null;
}
