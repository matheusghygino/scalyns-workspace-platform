import type { db } from "@scalyns/db";
import type { RequestContext } from "../http/context.js";
import { forbidden } from "../http/errors.js";
import { hasPermission } from "./permission-checks.js";
import { legacyVisibleOwnerIds, resolveResourceAccess } from "./resource-access.js";

export type LeadAction = "read" | "create" | "update" | "move" | "assign" | "archive";

export async function requireLeadPermission(context: RequestContext, action: LeadAction): Promise<"self" | "team" | "workspace"> {
  const permissions = context.workspace?.permissions ?? [];
  if (hasPermission(permissions, `leads.${action}.workspace`)) return "workspace";
  if (hasPermission(permissions, `leads.${action}.team`)) return "team";
  if (hasPermission(permissions, `leads.${action}.self`)) return "self";
  throw forbidden("permission_denied");
}

export async function getVisibleLeadOwnerIds(database: typeof db, workspaceId: string, membershipId: string) {
  return legacyVisibleOwnerIds(database, await resolveResourceAccess(database, workspaceId, membershipId), "leads");
}
