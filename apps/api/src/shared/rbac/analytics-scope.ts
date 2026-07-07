import type { RequestContext } from "../http/context.js";
import { forbidden } from "../http/errors.js";
import { hasPermission } from "./permission-checks.js";

export type AnalyticsScope = "self" | "team" | "workspace";

export async function requireAnalyticsView(context: RequestContext): Promise<AnalyticsScope> {
  const permissions = context.workspace?.permissions ?? [];
  if (hasPermission(permissions, "analytics.view.workspace")) return "workspace";
  if (hasPermission(permissions, "analytics.view.team")) return "team";
  if (hasPermission(permissions, "analytics.view.self")) return "self";
  throw forbidden("permission_denied");
}

export function canEditDashboard(context: RequestContext): boolean {
  return hasPermission(context.workspace?.permissions ?? [], "analytics.edit_dashboard");
}
