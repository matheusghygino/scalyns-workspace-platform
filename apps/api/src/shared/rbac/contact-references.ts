import { and, eq, isNull } from "drizzle-orm";
import { organizations, workspaceMemberships, type db } from "@scalyns/db";
import { notFound } from "../http/errors.js";

export async function assertContactReferences(database: typeof db, workspaceId: string, input: { organizationId?: string; ownerMembershipId?: string }) {
  if (input.organizationId) {
    const [organization] = await database.select({ id: organizations.id }).from(organizations)
      .where(and(eq(organizations.id, input.organizationId), eq(organizations.workspaceId, workspaceId), isNull(organizations.archivedAt))).limit(1);
    if (!organization) throw notFound("organization_not_found");
  }
  if (input.ownerMembershipId) {
    const [owner] = await database.select({ id: workspaceMemberships.id }).from(workspaceMemberships)
      .where(and(eq(workspaceMemberships.id, input.ownerMembershipId), eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt))).limit(1);
    if (!owner) throw notFound("membership_not_found");
  }
}
