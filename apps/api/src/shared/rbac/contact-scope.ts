import type { db } from "@scalyns/db";
import { activeColleagueIds, resolveResourceAccess } from "./resource-access.js";

import { hasPermission } from "./permission-checks.js";
import type { RequestContext } from "../http/context.js";
import { forbidden } from "../http/errors.js";

export type ContactAction = "read" | "update" | "archive";

export async function requireContactPermission(context: RequestContext, action: ContactAction): Promise<"self" | "team" | "workspace"> {
  const permissions = context.workspace?.permissions ?? [];

  if (hasPermission(permissions, `contacts.${action}.workspace`)) {
    return "workspace";
  }

  if (hasPermission(permissions, `contacts.${action}.team`)) {
    return "team";
  }

  if (hasPermission(permissions, `contacts.${action}.self`)) {
    return "self";
  }

  throw forbidden("permission_denied");
}

export async function getVisibleMembershipIds(database: typeof db, workspaceId: string, membershipId: string, scope: "self" | "team" | "workspace") {
  const access = await resolveResourceAccess(database, workspaceId, membershipId);
  if (access.isAdmin) return null;
  if (scope === "workspace") {
    return null;
  }

  if (scope === "self") {
    return [membershipId];
  }

  return activeColleagueIds(database, access);
}
