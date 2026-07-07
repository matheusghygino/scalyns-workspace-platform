import { auditLogs, type db } from "@scalyns/db";

export async function createAuditLog(
  database: typeof db,
  input: {
    action: string;
    actorMembershipId?: string | null;
    actorUserId?: string | null;
    metadata?: Record<string, unknown>;
    resourceId?: string | null;
    resourceType: string;
    workspaceId?: string | null;
  },
): Promise<void> {
  await database.insert(auditLogs).values({
    action: input.action,
    actorMembershipId: input.actorMembershipId ?? null,
    actorUserId: input.actorUserId ?? null,
    metadata: input.metadata ?? {},
    resourceId: input.resourceId ?? null,
    resourceType: input.resourceType,
    workspaceId: input.workspaceId ?? null,
  });
}
