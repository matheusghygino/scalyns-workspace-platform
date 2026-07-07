import { requirePermission } from "../../shared/http/middleware.js";
import type { Router } from "../../shared/http/router.js";
import { listWorkspaceUsers } from "./user.service.js";

export function registerUserRoutes(router: Router): void {
  router.add("GET", "/users", async (context) => {
    await requirePermission(context, "memberships.read.workspace");
    return { users: await listWorkspaceUsers(context.db, context.workspace!.id) };
  });
}
