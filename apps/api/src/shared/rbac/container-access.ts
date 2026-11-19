import type { db } from "@scalyns/db";

import { forbidden } from "../http/errors.js";
import { canManageContainer, type ResourceAccess, type ResourceAudience, type ResourceVisibility } from "./resource-policy.js";
import { validateResourceAudience } from "./resource-access.js";

export interface AudienceInput {
  visibility?: ResourceVisibility;
  ownerMembershipId?: string | null;
  teamId?: string | null;
}

export async function prepareContainerAudience(database: typeof db, access: ResourceAccess, namespace: string, action: string, input: AudienceInput, existing?: ResourceAudience & { legacyAccess: boolean }) {
  if (existing && !canManageContainer(access, namespace, action, existing)) throw forbidden("resource_management_denied");
  const visibility = input.visibility ?? existing?.visibility ?? "personal";
  const resource = {
    workspaceId: access.workspaceId,
    visibility: visibility as ResourceVisibility,
    // Explicit null (general/team audiences) falls back to the existing owner or the acting member;
    // containers always keep an accountable owner for auditing.
    ownerMembershipId: input.ownerMembershipId ?? existing?.ownerMembershipId ?? access.membershipId,
    teamId: visibility === "team" ? input.teamId === undefined ? existing?.teamId ?? null : input.teamId : null,
  };
  if (!canManageContainer(access, namespace, action, resource)) throw forbidden("resource_management_denied");
  await validateResourceAudience(database, resource);
  return { ...resource, legacyAccess: existing?.legacyAccess === true && input.visibility === undefined };
}

export function resourceAuditMetadata(access: ResourceAccess, resource: ResourceAudience) {
  return { visibility: resource.visibility, ownerMembershipId: resource.ownerMembershipId, teamId: resource.teamId,
    adminIntervention: access.isAdmin && (resource.visibility === "personal" ? resource.ownerMembershipId !== access.membershipId : resource.visibility === "team" && !access.managedTeamIds.includes(resource.teamId ?? "")) };
}
