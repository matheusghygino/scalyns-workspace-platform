import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { teams, users, workspaceMemberships } from "@scalyns/db";

import { requireWorkspace } from "../../shared/http/middleware.js";
import type { Router } from "../../shared/http/router.js";
import { activeColleagueIds, resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { demoInfoForWorkspace } from "../demo/demo.service.js";

export function registerAccessRoutes(router: Router): void {
  router.add("GET", "/crm/context", async (context) => {
    await requireWorkspace(context);
    const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
    const rows = access.teamIds.length ? await context.db.select({ id: teams.id, name: teams.name }).from(teams)
      .where(and(eq(teams.workspaceId, access.workspaceId), inArray(teams.id, access.teamIds), isNull(teams.archivedAt))).orderBy(asc(teams.name)) : [];
    const demo = await demoInfoForWorkspace(context.db, access.workspaceId);
    return { membershipId: access.membershipId, roleKey: context.workspace!.membership.roleKey, isAdmin: access.isAdmin,
      teams: rows.map((team) => ({ ...team, isManager: access.managedTeamIds.includes(team.id) })), permissions: access.permissions,
      demo };
  });

  router.add("GET", "/crm/directory", async (context) => {
    await requireWorkspace(context);
    const access = await resolveResourceAccess(context.db, context.workspace!.id, context.workspace!.membership.id);
    const ids = access.isAdmin ? null : await activeColleagueIds(context.db, access);
    const memberships = await context.db.select({ id: workspaceMemberships.id, userId: users.id, userName: users.name, userEmail: users.email, status: workspaceMemberships.status })
      .from(workspaceMemberships).innerJoin(users, and(eq(users.id, workspaceMemberships.userId), eq(users.status, "active"), isNull(users.archivedAt)))
      .where(and(eq(workspaceMemberships.workspaceId, access.workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt), ids ? inArray(workspaceMemberships.id, ids) : undefined))
      .orderBy(asc(users.name), asc(workspaceMemberships.id));
    return { memberships };
  });
}
