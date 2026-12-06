import { and, eq, isNull } from "drizzle-orm";
import { assistantScopes, type AssistantScope } from "@scalyns/api-contracts";
import { workspaceApps, workspaceMemberships, workspaceOauthGrants, type db } from "@scalyns/db";
import { resolveMembershipPermissions } from "../../shared/rbac/permissions.js";
import { unauthorized } from "../../shared/http/errors.js";

export async function boundGrant(database: typeof db, providerGrantId: string) {
  const [grant] = await database.select().from(workspaceOauthGrants).where(and(eq(workspaceOauthGrants.providerGrantId, providerGrantId), isNull(workspaceOauthGrants.revokedAt))).limit(1);
  if (!grant) throw unauthorized("invalid_token");
  const access = await resolveMembershipPermissions(database, grant.membershipId);
  if (!access || access.membership.userId !== grant.userId || access.membership.workspaceId !== grant.workspaceId) throw unauthorized("invalid_token");
  return { grant, access };
}
export async function ownWorkspaceAccess(database: typeof db, userId: string, workspaceId: string) {
  const [membership] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships).where(and(eq(workspaceMemberships.userId, userId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).limit(1);
  const access = membership ? await resolveMembershipPermissions(database, membership.id) : null;
  if (!access) throw unauthorized("workspace_access_denied");
  return access;
}
export async function accessibleAssistantScopes(database: typeof db, access: NonNullable<Awaited<ReturnType<typeof resolveMembershipPermissions>>>): Promise<AssistantScope[]> {
  const apps = await database.select({ key: workspaceApps.appKey }).from(workspaceApps).where(and(eq(workspaceApps.workspaceId, access.membership.workspaceId), eq(workspaceApps.status, "enabled")));
  const enabled = (key: string) => apps.some((app) => app.key === key) && access.permissions.includes(`app.access.${key}.workspace`);
  return assistantScopes.filter((scope) => {
    if (scope === "workspace.memberships.read") return true;
    if (scope.startsWith("crm.")) {
      if (!enabled("crm")) return false;
      if (scope === "crm.leads.write") return ["self", "team", "workspace"].some((level) => access.permissions.includes(`leads.update.${level}`));
      if (scope === "crm.activities.write") return access.isAdmin || ["create.workspace", "update.workspace", "update.team", "update.self", "complete.workspace", "complete.team", "complete.self", "assign.workspace", "assign.team", "assign.self"].some((key) => access.permissions.includes(`activities.${key}`));
      if (scope === "crm.actions.write") return ["self", "team", "workspace"].some((level) => access.permissions.includes(`leads.update.${level}`) || access.permissions.includes(`leads.create.${level}`)) || access.isAdmin || access.permissions.includes("contacts.create.workspace") || access.permissions.includes("automations.manage.workspace") || access.permissions.includes("email.campaigns.manage.workspace") || access.permissions.includes("sms.campaigns.manage.workspace") || ["create.workspace", "update.workspace", "update.team", "update.self", "complete.workspace", "complete.team", "complete.self", "assign.workspace", "assign.team", "assign.self"].some((key) => access.permissions.includes(`activities.${key}`));
      if (scope === "crm.communications.read") return ["contacts", "leads"].some((domain) => ["self", "team", "workspace"].some((level) => access.permissions.includes(`${domain}.read.${level}`)));
      if (scope === "crm.automations.write") return access.permissions.includes("automations.manage.workspace");
      if (scope === "crm.reconciliation.read") return access.permissions.includes("reconciliation.read.workspace");
      if (scope === "crm.reconciliation.write") return access.permissions.includes("reconciliation.apply.workspace");
      if (scope === "crm.marketing.read") return access.permissions.includes("email.sequences.read.workspace");
      if (scope === "crm.marketing.manage") return access.permissions.includes("email.sequences.manage.workspace");
      if (scope === "crm.marketing.send") return access.permissions.includes("email.sequences.send.workspace");
      const domain = scope.split(".")[1]!;
      return ["self", "team", "workspace"].some((level) => access.permissions.includes(`${domain}.read.${level}`));
    }
    if (!enabled("erp") || !access.permissions.includes("erp.view.workspace")) return false;
    if (scope === "erp.quotes.write") return access.permissions.includes("erp.create_quote");
    if (scope === "erp.orders.write") return access.permissions.includes("erp.create_order");
    if (scope === "erp.invoices.write") return access.permissions.includes("erp.create_invoice");
    if (scope === "erp.expenses.write") return access.permissions.includes("erp.manage_expenses");
    return !["erp.financial.read", "erp.inventory.read", "erp.invoices.read", "erp.expenses.read"].includes(scope) || access.permissions.includes("erp.view_financial_reports");
  });
}
