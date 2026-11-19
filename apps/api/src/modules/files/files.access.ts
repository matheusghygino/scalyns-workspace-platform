import type { RequestContext } from "../../shared/http/context.js";
import { forbidden } from "../../shared/http/errors.js";
import { requireActivityPermission } from "../../shared/rbac/activity-scope.js";
import { requireLeadPermission } from "../../shared/rbac/lead-scope.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { hasResourceCapability } from "../../shared/rbac/resource-policy.js";
import { getActivity } from "../activities/activity.service.js";
import { getLead } from "../pipelines/pipeline.service.js";
import { getWorkRequest } from "../work-requests/work-request.service.js";
import { authorizeFileParent } from "./files.authorization.js";
import type { FileParent } from "./files.types.js";

export function fileActor(context: RequestContext) {
  return { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
}

export async function requireFileParent(context: RequestContext, parent: FileParent, action: "read" | "update") {
  const actor = fileActor(context);
  await authorizeFileParent(actor, parent, action, async (resource, capability) => {
    const common = { membershipId: actor.membershipId, workspaceId: actor.workspaceId };
    if (resource.entityType === "lead") {
      const scope = await requireLeadPermission(context, capability);
      return getLead(context.db, { ...common, leadId: resource.entityId, scope });
    }
    if (resource.entityType === "activity") {
      const scope = await requireActivityPermission(context, capability);
      return getActivity(context.db, { ...common, activityId: resource.entityId, scope });
    }
    const access = await resolveResourceAccess(context.db, actor.workspaceId, actor.membershipId);
    if (!hasResourceCapability(access, "work_requests", capability)) throw forbidden("permission_denied");
    return getWorkRequest(context.db, { access, workRequestId: resource.entityId });
  });
}
