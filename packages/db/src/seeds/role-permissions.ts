import { and, eq, isNull } from "drizzle-orm";

import type { DbClient } from "../client.js";
import { permissions, rolePermissions, roles, workspaces } from "../schema/index.js";
import { corePermissions } from "./core-permissions.js";

const allPermissionKeys = corePermissions.map((permission) => permission.key);

const baseRolePermissionKeys: Record<string, readonly string[]> = {
  owner: allPermissionKeys,
  admin: allPermissionKeys.filter((key) => key !== "workspace.delete.workspace"),
  manager: [
    "workspace.read.workspace",
    "memberships.read.workspace",
    "teams.read.workspace",
    "teams.create.workspace",
    "teams.update.workspace",
    "teams.manage_members.workspace",
    "roles.read.workspace",
    "settings.read.workspace",
    "contacts.create.workspace",
    "contacts.read.team",
    "contacts.update.team",
    "contacts.archive.team",
    "leads.create.workspace",
    "leads.read.team",
    "leads.update.team",
    "leads.move.team",
    "leads.archive.team",
    "pipelines.read.workspace",
    "pipelines.manage_stages.workspace",
    "activities.create.workspace",
    "activities.read.team",
    "activities.update.team",
    "activities.complete.team",
    "activities.delete.team",
    "work_requests.create.workspace",
    "work_requests.read.team",
    "work_requests.update.team",
    "work_requests.assign.team",
    "work_requests.complete.team",
    "work_requests.archive.team",
    "work_requests.manage_categories.workspace",
    "analytics.view.team",
    "reconciliation.read.workspace",
    "reconciliation.manage.workspace",
    "reconciliation.apply.workspace",
    "automations.read.workspace",
    "automations.manage.workspace",
    "email.accounts.manage.self",
    "email.accounts.read.workspace",
    "email.inbox.read.team",
    "email.messages.send.self",
    "email.templates.read.workspace",
    "email.templates.manage.workspace",
    "email.campaigns.read.workspace",
    "email.campaigns.manage.workspace",
    "email.campaigns.send.workspace",
    "email.sequences.read.workspace",
    "email.sequences.manage.workspace",
    "email.sequences.send.workspace",
    "email.analytics.read.workspace",
    "sms.templates.read.workspace",
    "sms.templates.manage.workspace",
    "sms.campaigns.read.workspace",
    "sms.campaigns.manage.workspace",
    "sms.campaigns.send.workspace",
    "social.accounts.read.workspace",
    "social.clients.read.workspace",
    "social.clients.manage.workspace",
    "social.posts.read.workspace",
    "social.posts.create.workspace",
    "social.posts.update.workspace",
    "social.posts.approve.workspace",
    "social.posts.schedule.workspace",
    "social.posts.publish.workspace",
    "social.posts.cancel.workspace",
    "social.engagement.read.workspace",
    "social.engagement.reply.workspace",
    "social.engagement.assign.workspace",
    "people.create",
    "people.read.team",
    "people.update.team",
    "people.archive.team",
    "people.manage_feedback",
    "people.view_analytics",
    "app.access.crm.workspace",
    "app.access.erp.workspace",
    "erp.view.team",
    "erp.manage_customers",
    "erp.manage_vendors",
    "erp.manage_items",
    "erp.manage_inventory",
    "erp.create_quote",
    "erp.edit_quote",
    "erp.approve_quote",
    "erp.create_order",
    "erp.edit_order",
    "erp.create_invoice",
    "erp.issue_invoice",
    "erp.record_payment",
    "erp.manage_expenses",
    "erp.view_financial_reports",
  ],
  member: [
    "workspace.read.workspace",
    "teams.read.workspace",
    "settings.read.workspace",
    "contacts.create.workspace",
    "contacts.read.self",
    "contacts.update.self",
    "contacts.archive.self",
    "leads.create.workspace",
    "leads.read.self",
    "leads.update.self",
    "leads.move.self",
    "leads.archive.self",
    "pipelines.read.workspace",
    "activities.create.workspace",
    "activities.read.self",
    "activities.update.self",
    "activities.complete.self",
    "activities.delete.self",
    "work_requests.create.workspace",
    "work_requests.read.self",
    "work_requests.update.self",
    "work_requests.assign.self",
    "work_requests.complete.self",
    "work_requests.archive.self",
    "analytics.view.self",
    "reconciliation.read.workspace",
    "email.accounts.manage.self",
    "email.inbox.read.self",
    "email.messages.send.self",
    "email.templates.read.workspace",
    "email.sequences.read.workspace",
    "sms.templates.read.workspace",
    "social.accounts.read.workspace",
    "social.clients.read.workspace",
    "social.posts.read.workspace",
    "social.posts.create.workspace",
    "social.posts.update.workspace",
    "social.engagement.read.workspace",
    "social.engagement.reply.workspace",
    "people.read.self",
    "people.update.self",
    "app.access.crm.workspace",
    "app.access.erp.workspace",
    "erp.view.self",
    "erp.manage_customers",
    "erp.create_quote",
    "erp.create_order",
    "erp.create_invoice",
    "erp.record_payment",
    "erp.manage_expenses",
  ],
  viewer: ["workspace.read.workspace", "teams.read.workspace", "settings.read.workspace", "contacts.read.workspace", "leads.read.workspace", "pipelines.read.workspace", "activities.read.workspace", "work_requests.read.workspace", "analytics.view.workspace", "reconciliation.read.workspace", "automations.read.workspace", "email.templates.read.workspace", "email.campaigns.read.workspace", "email.sequences.read.workspace", "email.analytics.read.workspace", "sms.templates.read.workspace", "sms.campaigns.read.workspace", "social.accounts.read.workspace", "social.clients.read.workspace", "social.posts.read.workspace", "social.engagement.read.workspace", "people.read.workspace", "people.view_analytics", "app.access.crm.workspace", "app.access.erp.workspace", "erp.view.workspace"],
};

// Shared by seeds AND workspace bootstrap; scopes never confer administrative identity.
export const rolePermissionKeys: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(baseRolePermissionKeys).map(([role, keys]) => {
    if (role === "owner" || role === "admin") return [role, keys];
    const filtered = keys.filter((key) => !/^(memberships\.|teams\.|roles\.|settings\.)/.test(key) && key !== "work_requests.manage_categories.workspace" && key !== "pipelines.manage_stages.workspace");
    const aiKeys = role === "viewer" ? ["ai.analyses.read"] : ["ai.analyses.read", "ai.analyses.run", "ai.analyses.apply"];
    if (role !== "member" && role !== "manager") return [role, [...filtered, ...aiKeys, "assistant.use.workspace"]];
    const resourceKeys = ["self", "team"].flatMap((scope) => [
      ...["read", "create", "update", "archive", "manage_stages"].map((action) => `pipelines.${action}.${scope}`),
      ...["read", "create", "update", "archive"].map((action) => `work_request_boards.${action}.${scope}`),
      `leads.create.${scope}`, `leads.assign.${scope}`, `work_requests.create.${scope}`,
    ]);
    return [role, [...new Set([...filtered, ...resourceKeys, ...aiKeys, "assistant.use.workspace"])]];
  }),
);

export async function seedRolePermissions(db: DbClient): Promise<void> {
  const seededRoles = await db.select().from(roles).where(eq(roles.isSystem, true));
  const seededPermissions = await db.select().from(permissions);

  const permissionIdsByKey = new Map(seededPermissions.map((permission) => [permission.key, permission.id]));
  const values = seededRoles.flatMap((role) => {
    const permissionKeys = rolePermissionKeys[role.key] ?? [];

    return permissionKeys.flatMap((permissionKey) => {
      const permissionId = permissionIdsByKey.get(permissionKey);

      return permissionId ? [{ roleId: role.id, permissionId }] : [];
    });
  });

  if (values.length === 0) {
    return;
  }

  await db.insert(rolePermissions).values(values).onConflictDoNothing();
}

/** Adds newly introduced permissions to existing workspace roles without removing custom revocations. */
export async function seedWorkspaceRolePermissions(db: DbClient): Promise<void> {
  const seededPermissions = await db.select().from(permissions);
  const permissionIdsByKey = new Map(seededPermissions.map((permission) => [permission.key, permission.id]));
  const workspaceRows = await db.select({ id: workspaces.id }).from(workspaces).where(isNull(workspaces.archivedAt));
  for (const workspace of workspaceRows) {
    const workspaceRoles = await db.select().from(roles).where(and(eq(roles.workspaceId, workspace.id), eq(roles.isSystem, true)));
    const values = workspaceRoles.flatMap((role) => (rolePermissionKeys[role.key] ?? []).flatMap((permissionKey) => {
      const permissionId = permissionIdsByKey.get(permissionKey);
      return permissionId ? [{ roleId: role.id, permissionId }] : [];
    }));
    if (values.length) await db.insert(rolePermissions).values(values).onConflictDoNothing();
  }
}
