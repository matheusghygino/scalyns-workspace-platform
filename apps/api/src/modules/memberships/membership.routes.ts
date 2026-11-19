import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { updateMembershipAppsSchema } from "../workspaces/workspace.validators.js";
import { listMemberships, updateMembership, updateMembershipApps } from "./membership.service.js";
import { updateMembershipSchema } from "./membership.validators.js";

export function registerMembershipRoutes(router: Router): void {
  router.add("GET", "/memberships", async (context) => {
    await requirePermission(context, "memberships.read.workspace");
    return { memberships: await listMemberships(context.db, context.workspace!.id) };
  });

  router.add("PATCH", "/memberships/:id", async (context) => {
    await requirePermission(context, "memberships.update.workspace");
    const input = updateMembershipSchema.parse(await readJson(context.request));
    return {
      membership: await updateMembership(context.db, context.workspace!.id, context.params.id!, input, {
        membershipId: context.workspace!.membership.id,
        userId: context.auth!.user.id,
      }),
    };
  });

  router.add("PATCH", "/memberships/:id/apps", async (context) => {
    await requirePermission(context, "memberships.update.workspace");
    const input = updateMembershipAppsSchema.parse(await readJson(context.request));
    return updateMembershipApps(context.db, context.workspace!.id, context.params.id!, input, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
    });
  });
}
