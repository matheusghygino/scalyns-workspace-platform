import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { createField, deleteField, listFields, updateField } from "./fields.service.js";
import { createFieldSchema, listFieldsQuerySchema, updateFieldSchema } from "./fields.validators.js";

export function registerFieldRoutes(router: Router): void {
  router.add("GET", "/fields", async (context) => {
    // Operational forms need field definitions; changing them remains administrative.
    await requireWorkspace(context);
    const query = listFieldsQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { fields: await listFields(context.db, context.workspace!.id, query.entity) };
  });

  router.add("POST", "/fields", async (context) => {
    await requirePermission(context, "settings.manage_custom_fields.workspace");
    const input = createFieldSchema.parse(await readJson(context.request));
    return { field: await createField(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/fields/:id", async (context) => {
    await requirePermission(context, "settings.manage_custom_fields.workspace");
    const input = updateFieldSchema.parse(await readJson(context.request));
    return { field: await updateField(context.db, context.params.id!, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/fields/:id", async (context) => {
    await requirePermission(context, "settings.manage_custom_fields.workspace");
    await deleteField(context.db, context.params.id!, { workspaceId: context.workspace!.id });
    return { ok: true };
  });
}
