import { demoSessions, type db } from "@scalyns/db";
import { eq } from "drizzle-orm";
import { ApiError } from "../../shared/http/errors.js";

/** Also protects indirect automation/queue delivery and older sandboxes with saved accounts. */
export async function requireExternalDelivery(database: typeof db, workspaceId: string): Promise<void> {
  const [demo] = await database.select({ id: demoSessions.id }).from(demoSessions).where(eq(demoSessions.workspaceId, workspaceId)).limit(1);
  if (demo) throw new ApiError(403, "demo_restricted", "demo_external_delivery_disabled");
}
