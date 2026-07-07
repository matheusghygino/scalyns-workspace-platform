import { eq } from "drizzle-orm";

import type { DbClient } from "../client.js";
import { permissions, rolePermissions, roles } from "../schema/index.js";
import { corePermissions } from "./core-permissions.js";

const allPermissionKeys = corePermissions.map((permission) => permission.key);

const rolePermissionKeys: Record<string, readonly string[]> = {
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
    "analytics.view.team",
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
    "email.analytics.read.workspace",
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
    "analytics.view.self",
    "email.accounts.manage.self",
    "email.inbox.read.self",
    "email.messages.send.self",
    "email.templates.read.workspace",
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
  viewer: ["workspace.read.workspace", "teams.read.workspace", "settings.read.workspace", "contacts.read.workspace", "leads.read.workspace", "pipelines.read.workspace", "activities.read.workspace", "analytics.view.workspace", "automations.read.workspace", "email.templates.read.workspace", "email.campaigns.read.workspace", "email.analytics.read.workspace", "people.read.workspace", "people.view_analytics", "app.access.crm.workspace", "app.access.erp.workspace", "erp.view.workspace"],
};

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
