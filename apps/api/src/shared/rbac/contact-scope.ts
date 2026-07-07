import { and, eq, inArray } from "drizzle-orm";
import { teamMembers, type db } from "@scalyns/db";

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
  if (scope === "workspace") {
    return null;
  }

  if (scope === "self") {
    return [membershipId];
  }

  const teams = await database.select({ teamId: teamMembers.teamId }).from(teamMembers).where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.membershipId, membershipId)));
  const teamIds = teams.map((team) => team.teamId);

  if (teamIds.length === 0) {
    return [membershipId];
  }

  const members = await database.select({ membershipId: teamMembers.membershipId }).from(teamMembers).where(and(eq(teamMembers.workspaceId, workspaceId), inArray(teamMembers.teamId, teamIds)));

  return Array.from(new Set([membershipId, ...members.map((member) => member.membershipId)]));
}
