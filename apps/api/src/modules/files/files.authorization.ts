import { forbidden, notFound } from "../../shared/http/errors.js";
import type { FileActor, FileParent } from "./files.types.js";

export interface FileParentSnapshot { id: string; workspaceId: string; archivedAt?: Date | string | null }
export type FileParentLoader = (parent: FileParent, action: "read" | "update") => Promise<FileParentSnapshot | null>;

/** Each capability uses its own scoped lookup. Read ownership cannot grant update. */
export async function authorizeFileParent(actor: FileActor, parent: FileParent, action: "read" | "update", load: FileParentLoader): Promise<void> {
  if (!actor.workspaceId || !actor.membershipId || !actor.userId) throw forbidden("workspace_access_denied");
  for (const capability of action === "read" ? ["read" as const] : ["read" as const, "update" as const]) {
    const entity = await load(parent, capability);
    if (!entity || entity.id !== parent.entityId || entity.workspaceId !== actor.workspaceId || entity.archivedAt) throw notFound("file_parent_not_found");
  }
}
