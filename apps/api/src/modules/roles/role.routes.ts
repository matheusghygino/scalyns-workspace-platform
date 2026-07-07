import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { createRole, deleteRole, listPermissions, listRoles, updateRole } from "./role.service.js";
import { createRoleSchema, updateRoleSchema } from "./role.validators.js";

export function registerRoleRoutes(router: Router): void {
  router.add("GET", "/roles", async (context) => {
    await requirePermission(context, "roles.read.workspace");
    return { roles: await listRoles(context.db, context.workspace!.id) };
  });

  router.add("GET", "/permissions", async (context) => {
    await requirePermission(context, "roles.read.workspace");
    return { permissions: await listPermissions(context.db) };
  });

  router.add("POST", "/roles", async (context) => {
    await requirePermission(context, "roles.create.workspace");
    const input = createRoleSchema.parse(await readJson(context.request));
    return { role: await createRole(context.db, context.workspace!.id, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("PATCH", "/roles/:id", async (context) => {
    await requirePermission(context, "roles.update.workspace");
    const input = updateRoleSchema.parse(await readJson(context.request));
    return { role: await updateRole(context.db, context.workspace!.id, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("DELETE", "/roles/:id", async (context) => {
    await requirePermission(context, "roles.delete.workspace");
    await deleteRole(context.db, context.workspace!.id, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
    return { ok: true };
  });
}
