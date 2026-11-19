import { and, eq, isNull } from "drizzle-orm";
import { teamMembers, teams, workspaceMemberships, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { notFound } from "../../shared/http/errors.js";
import { assertWorkspaceAdmin } from "../../shared/rbac/admin-access.js";

type Actor = { membershipId: string; userId: string };

async function requireActiveTeam(database: typeof db, workspaceId: string, teamId: string) {
  const [team] = await database.select().from(teams).where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt))).limit(1);
  if (!team) throw notFound("team_not_found");
  return team;
}

export async function listTeams(database: typeof db, workspaceId: string) {
  return database.select().from(teams).where(and(eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt)));
}

export async function listTeamMembers(database: typeof db, workspaceId: string, teamId: string) {
  await requireActiveTeam(database, workspaceId, teamId);
  return database.select({ id: teamMembers.id, membershipId: teamMembers.membershipId, isManager: teamMembers.isManager }).from(teamMembers)
    .innerJoin(workspaceMemberships, and(eq(workspaceMemberships.id, teamMembers.membershipId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.teamId, teamId), isNull(teamMembers.archivedAt)));
}

export async function createTeam(database: typeof db, workspaceId: string, input: { description?: string; name: string }, actor: { membershipId: string; userId: string }) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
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
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const [team] = await database
    .update(teams)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt)))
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
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  const [team] = await database
    .update(teams)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId), isNull(teams.archivedAt)))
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

export async function addTeamMember(database: typeof db, workspaceId: string, teamId: string, input: { isManager: boolean; membershipId: string }, actor: Actor) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  await requireActiveTeam(database, workspaceId, teamId);
  const [membership] = await database
    .select()
    .from(workspaceMemberships)
    .where(and(eq(workspaceMemberships.id, input.membershipId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt)))
    .limit(1);

  if (!membership) {
    throw notFound("membership_not_found");
  }

  const [teamMember] = await database
    .insert(teamMembers)
    .values({ isManager: input.isManager, membershipId: input.membershipId, teamId, workspaceId })
    .onConflictDoUpdate({ target: [teamMembers.teamId, teamMembers.membershipId], set: { archivedAt: null, isManager: input.isManager, updatedAt: new Date() } })
    .returning();

  await createAuditLog(database, { action: "team.member_upsert", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: teamId, resourceType: "team", workspaceId });
  return teamMember;
}

export async function removeTeamMember(database: typeof db, workspaceId: string, teamId: string, membershipId: string, actor: Actor) {
  await assertWorkspaceAdmin(database, workspaceId, actor.membershipId);
  await requireActiveTeam(database, workspaceId, teamId);
  await database
    .update(teamMembers)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.teamId, teamId), eq(teamMembers.membershipId, membershipId)));
  await createAuditLog(database, { action: "team.member_remove", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { membershipId }, resourceId: teamId, resourceType: "team", workspaceId });
}
