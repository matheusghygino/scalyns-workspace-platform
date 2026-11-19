import { forbidden } from "../http/errors.js";
import { hasPermission } from "./permission-checks.js";

export const reservedRoleKeys = ["owner", "admin", "manager", "member", "viewer"] as const;

export function assertRoleKeyAllowed(key: string): void {
  if ((reservedRoleKeys as readonly string[]).includes(key.toLowerCase())) throw forbidden("reserved_role_key");
}

export function assertDelegablePermissions(actorPermissions: string[], requested: string[]): void {
  if (requested.some((permission) => !hasPermission(actorPermissions, permission))) throw forbidden("cannot_grant_unowned_permission");
}

export function assertRoleAssignment(input: { actorMembershipId: string; actorRoleKey: string; targetMembershipId?: string; currentRoleKey?: string; nextRoleKey: string; roleChanged: boolean }): void {
  if (input.roleChanged && input.actorMembershipId === input.targetMembershipId) throw forbidden("cannot_change_own_role");
  if ([input.currentRoleKey, input.nextRoleKey].some((key) => key === "owner" || key === "admin") && input.actorRoleKey !== "owner") throw forbidden("owner_required_for_privileged_membership");
}
