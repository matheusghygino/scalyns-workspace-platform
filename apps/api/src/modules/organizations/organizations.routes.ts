import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { requireContactPermission } from "../../shared/rbac/contact-scope.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { archiveOrganization, createOrganization, getOrganization, listOrganizations, updateOrganization } from "./organizations.service.js";
import { createOrganizationSchema, listOrganizationsQuerySchema, updateOrganizationSchema } from "./organizations.validators.js";

export function registerOrganizationRoutes(router: Router): void {
  router.add("GET", "/organizations", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    const filters = listOrganizationsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { organizations: await listOrganizations(context.db, context.workspace!.id, filters, { membershipId: context.workspace!.membership.id, scope }) };
  });

  router.add("POST", "/organizations", async (context) => {
    await requirePermission(context, "contacts.create.workspace");
    const input = createOrganizationSchema.parse(await readJson(context.request));
    return createOrganization(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/organizations/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "read");
    return { organization: await getOrganization(context.db, context.workspace!.id, context.params.id!, { membershipId: context.workspace!.membership.id, scope }) };
  });

  router.add("PATCH", "/organizations/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "update");
    const input = updateOrganizationSchema.parse(await readJson(context.request));
    return { organization: await updateOrganization(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/organizations/:id", async (context) => {
    await requireWorkspace(context);
    const scope = await requireContactPermission(context, "archive");
    await archiveOrganization(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, scope, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });
}
