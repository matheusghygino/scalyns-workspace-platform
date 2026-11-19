import { and, eq, isNull } from "drizzle-orm";
import { users, workspaceMemberships, type db } from "@scalyns/db";

export async function listWorkspaceUsers(database: typeof db, workspaceId: string) {
  return database
    .select({ email: users.email, id: users.id, name: users.name, status: users.status })
    .from(workspaceMemberships)
    .innerJoin(users, eq(workspaceMemberships.userId, users.id))
    .where(and(eq(workspaceMemberships.workspaceId, workspaceId), eq(workspaceMemberships.status, "active"), isNull(workspaceMemberships.archivedAt), eq(users.status, "active"), isNull(users.archivedAt)));
}
