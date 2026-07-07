import type { DbClient } from "../client.js";
import { roles } from "../schema/index.js";

export const coreRoles = [
  { key: "owner", name: "Owner", description: "Full workspace ownership", isSystem: true },
  { key: "admin", name: "Admin", description: "Workspace administration without ownership transfer", isSystem: true },
  { key: "manager", name: "Manager", description: "Team and operational management", isSystem: true },
  { key: "member", name: "Member", description: "Standard workspace member", isSystem: true },
  { key: "viewer", name: "Viewer", description: "Read-only workspace access", isSystem: true },
] as const;

export async function seedCoreRoles(db: DbClient): Promise<void> {
  await db.insert(roles).values([...coreRoles]).onConflictDoNothing();
}
