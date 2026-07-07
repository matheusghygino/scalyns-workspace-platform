import { and, eq } from "drizzle-orm";
import { teamMembers, teams, workspaceMemberships, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { notFound } from "../../shared/http/errors.js";

export async function listTeams(database: typeof db, workspaceId: string) {
  return database.select().from(teams).where(eq(teams.workspaceId, workspaceId));
}

export async function createTeam(database: typeof db, workspaceId: string, input: { description?: string; name: string }, actor: { membershipId: string; userId: string }) {
  const [team] = await database.insert(teams).values({ description: input.description, name: input.name, workspaceId }).returning();
  if (!team) {
    throw new Error("team_create_failed");
  }
  await createAuditLog(database, {
    action: "team.create",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: team.id,
    resourceType: "team",
    workspaceId,
  });
  return team;
}

export async function updateTeam(database: typeof db, workspaceId: string, teamId: string, input: { description?: string; name?: string }, actor: { membershipId: string; userId: string }) {
  const [team] = await database
    .update(teams)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
    .returning();

  if (!team) {
    throw notFound("team_not_found");
  }

  await createAuditLog(database, {
    action: "team.update",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: input,
    resourceId: team.id,
    resourceType: "team",
    workspaceId,
  });
  return team;
}

export async function deleteTeam(database: typeof db, workspaceId: string, teamId: string, actor: { membershipId: string; userId: string }) {
  const [team] = await database
    .update(teams)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
    .returning();

  if (!team) {
    throw notFound("team_not_found");
  }

  await createAuditLog(database, {
    action: "team.delete",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    resourceId: team.id,
    resourceType: "team",
    workspaceId,
  });
}

export async function addTeamMember(database: typeof db, workspaceId: string, teamId: string, input: { isManager: boolean; membershipId: string }) {
  const [membership] = await database
    .select()
    .from(workspaceMemberships)
    .where(and(eq(workspaceMemberships.id, input.membershipId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active")))
    .limit(1);

  if (!membership) {
    throw notFound("membership_not_found");
  }

  const [teamMember] = await database
    .insert(teamMembers)
    .values({ isManager: input.isManager, membershipId: input.membershipId, teamId, workspaceId })
    .onConflictDoUpdate({ target: [teamMembers.teamId, teamMembers.membershipId], set: { archivedAt: null, isManager: input.isManager, updatedAt: new Date() } })
    .returning();

  return teamMember;
}

export async function removeTeamMember(database: typeof db, workspaceId: string, teamId: string, membershipId: string) {
  await database
    .update(teamMembers)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.teamId, teamId), eq(teamMembers.membershipId, membershipId)));
}
