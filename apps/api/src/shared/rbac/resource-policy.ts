import { hasPermission } from "./permission-checks.js";

export type ResourceVisibility = "workspace" | "team" | "personal";

export interface ResourceAccess {
  workspaceId: string;
  membershipId: string;
  isAdmin: boolean;
  teamIds: string[];
  managedTeamIds: string[];
  permissions: string[];
}

export interface ResourceAudience {
  workspaceId: string;
  visibility: ResourceVisibility | string;
  ownerMembershipId: string | null;
  teamId: string | null;
}

/** Audience and action capability are deliberately independent. */
export function canReadResource(access: ResourceAccess, resource: ResourceAudience): boolean {
  if (access.workspaceId !== resource.workspaceId) return false;
  if (access.isAdmin) return true;
  if (resource.visibility === "workspace") return true;
  if (resource.visibility === "personal") return resource.ownerMembershipId === access.membershipId;
  return resource.visibility === "team" && resource.teamId !== null && access.teamIds.includes(resource.teamId);
}

export function canManageResource(access: ResourceAccess, resource: ResourceAudience): boolean {
  if (!canReadResource(access, resource)) return false;
  if (access.isAdmin) return true;
  if (resource.visibility === "personal") return resource.ownerMembershipId === access.membershipId;
  return resource.visibility === "team" && resource.teamId !== null && access.managedTeamIds.includes(resource.teamId);
}

export function hasResourceCapability(access: ResourceAccess, namespace: string, action: string): boolean {
  return ["self", "team", "workspace"].some((scope) => hasPermission(access.permissions, `${namespace}.${action}.${scope}`));
}

export function canManageContainer(access: ResourceAccess, namespace: string, action: string, resource: ResourceAudience & { legacyAccess?: boolean }): boolean {
  if (resource.legacyAccess && !access.isAdmin) return false;
  if (!canManageResource(access, resource)) return false;
  const scope = resource.visibility === "personal" ? "self" : resource.visibility;
  return hasPermission(access.permissions, `${namespace}.${action}.${scope}`) || hasPermission(access.permissions, `${namespace}.${action}.workspace`);
}

/** Read is inherited from the container; assignment is never a read ACL. */
export function canActOnResource(access: ResourceAccess, namespace: string, action: string, resource: ResourceAudience, assigneeId: string | null): boolean {
  if (!canReadResource(access, resource)) return false;
  if (action === "read") return hasResourceCapability(access, namespace, action);
  if (hasPermission(access.permissions, `${namespace}.${action}.workspace`)) return true;
  if (hasPermission(access.permissions, `${namespace}.${action}.team`) && (resource.visibility !== "team" || (resource.teamId !== null && access.teamIds.includes(resource.teamId)))) return true;
  // Creating inside your own personal space is a self capability even when no assignee exists yet.
  if (action === "create") return resource.visibility === "personal" && resource.ownerMembershipId === access.membershipId && hasPermission(access.permissions, `${namespace}.${action}.self`);
  return assigneeId === access.membershipId && hasPermission(access.permissions, `${namespace}.${action}.self`);
}

export function leadPatchActions(input: { pipelineId?: string; stageId?: string; ownerMembershipId?: string | null }, existing: { pipelineId: string; stageId: string; ownerMembershipId: string | null }): string[] {
  const actions = ["update"];
  if ((input.pipelineId !== undefined && input.pipelineId !== existing.pipelineId) || (input.stageId !== undefined && input.stageId !== existing.stageId)) actions.push("move");
  if (input.ownerMembershipId !== undefined && input.ownerMembershipId !== existing.ownerMembershipId) actions.push("assign");
  return actions;
}

export function workRequestPatchActions(input: { boardId?: string; ownerMembershipId?: string | null; status?: string }, existing: { boardId: string; ownerMembershipId: string | null; status: string }): string[] {
  const actions = ["update"];
  if ((input.boardId !== undefined && input.boardId !== existing.boardId) || (input.ownerMembershipId !== undefined && input.ownerMembershipId !== existing.ownerMembershipId)) actions.push("assign");
  if (input.status !== undefined && input.status !== existing.status) {
    if (input.status === "archived") actions.push("archive");
    if ([input.status, existing.status].some((status) => ["done", "canceled"].includes(status))) actions.push("complete");
  }
  return actions;
}
