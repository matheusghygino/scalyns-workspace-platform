import { and, eq, inArray } from "drizzle-orm";
import { teamMembers, type db } from "@scalyns/db";

import type { RequestContext } from "../http/context.js";
import { forbidden } from "../http/errors.js";
import { hasPermission } from "./permission-checks.js";

export type ActivityAction = "read" | "update" | "complete" | "delete";
export type ActivityScope = "self" | "team" | "workspace";

export async function requireActivityPermission(context: RequestContext, action: ActivityAction): Promise<ActivityScope> {
  const permissions = context.workspace?.permissions ?? [];
  if (hasPermission(permissions, `activities.${action}.workspace`)) return "workspace";
  if (hasPermission(permissions, `activities.${action}.team`)) return "team";
  if (hasPermission(permissions, `activities.${action}.self`)) return "self";
  throw forbidden("permission_denied");
}

export async function getVisibleActivityOwnerIds(database: typeof db, workspaceId: string, membershipId: string, scope: ActivityScope) {
  if (scope === "workspace") return null;
  if (scope === "self") return [membershipId];

  const teams = await database.select({ teamId: teamMembers.teamId }).from(teamMembers).where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.membershipId, membershipId)));
  const teamIds = teams.map((team) => team.teamId);
  if (teamIds.length === 0) return [membershipId];

  const members = await database.select({ membershipId: teamMembers.membershipId }).from(teamMembers).where(and(eq(teamMembers.workspaceId, workspaceId), inArray(teamMembers.teamId, teamIds)));
  return Array.from(new Set([membershipId, ...members.map((member) => member.membershipId)]));
}
