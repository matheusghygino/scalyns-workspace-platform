import { relations } from "drizzle-orm";

import { auditLogs } from "./audit-logs.js";
import { invitations } from "./invitations.js";
import { passwordResetTokens } from "./password-reset-tokens.js";
import { permissions } from "./permissions.js";
import { rolePermissions } from "./role-permissions.js";
import { roles } from "./roles.js";
import { sessions } from "./sessions.js";
import { teamMembers } from "./team-members.js";
import { teams } from "./teams.js";
import { users } from "./users.js";
import { workspaceMemberships } from "./workspace-memberships.js";
import { workspaces } from "./workspaces.js";

export const usersRelations = relations(users, ({ many }) => ({
  auditLogs: many(auditLogs),
  memberships: many(workspaceMemberships),
  passwordResetTokens: many(passwordResetTokens),
  sessions: many(sessions),
}));

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  auditLogs: many(auditLogs),
  invitations: many(invitations),
  memberships: many(workspaceMemberships),
  roles: many(roles),
  sessions: many(sessions),
  teams: many(teams),
}));

export const rolesRelations = relations(roles, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [roles.workspaceId],
    references: [workspaces.id],
  }),
  invitations: many(invitations),
  memberships: many(workspaceMemberships),
  rolePermissions: many(rolePermissions),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id],
  }),
}));

export const workspaceMembershipsRelations = relations(workspaceMemberships, ({ one, many }) => ({
  auditLogs: many(auditLogs),
  createdInvitations: many(invitations),
  role: one(roles, {
    fields: [workspaceMemberships.roleId],
    references: [roles.id],
  }),
  teamMembers: many(teamMembers),
  user: one(users, {
    fields: [workspaceMemberships.userId],
    references: [users.id],
  }),
  workspace: one(workspaces, {
    fields: [workspaceMemberships.workspaceId],
    references: [workspaces.id],
  }),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
  invitations: many(invitations),
  teamMembers: many(teamMembers),
  workspace: one(workspaces, {
    fields: [teams.workspaceId],
    references: [workspaces.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  membership: one(workspaceMemberships, {
    fields: [teamMembers.membershipId],
    references: [workspaceMemberships.id],
  }),
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  workspace: one(workspaces, {
    fields: [teamMembers.workspaceId],
    references: [workspaces.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  currentWorkspace: one(workspaces, {
    fields: [sessions.currentWorkspaceId],
    references: [workspaces.id],
  }),
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  createdByMembership: one(workspaceMemberships, {
    fields: [invitations.createdByMembershipId],
    references: [workspaceMemberships.id],
  }),
  role: one(roles, {
    fields: [invitations.roleId],
    references: [roles.id],
  }),
  team: one(teams, {
    fields: [invitations.teamId],
    references: [teams.id],
  }),
  workspace: one(workspaces, {
    fields: [invitations.workspaceId],
    references: [workspaces.id],
  }),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, {
    fields: [passwordResetTokens.userId],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actorMembership: one(workspaceMemberships, {
    fields: [auditLogs.actorMembershipId],
    references: [workspaceMemberships.id],
  }),
  actorUser: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
  workspace: one(workspaces, {
    fields: [auditLogs.workspaceId],
    references: [workspaces.id],
  }),
}));
