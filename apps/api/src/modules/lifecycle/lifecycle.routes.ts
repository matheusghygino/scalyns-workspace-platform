import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { z } from "zod";
import { getLifecycleConfig, reconcileCustomerLifecycle, updateLifecycleConfig } from "./lifecycle.service.js";
import { mergeContactGroup, mergeDuplicateContacts, reconcileDuplicateRecords, reconciliationOverview } from "./reconciliation.service.js";

const lifecycleConfigSchema = z.object({
  inactiveDays: z.number().int().positive().optional(),
  cadenceToleranceDays: z.number().int().nonnegative().optional(),
  recurringIntervalMinDays: z.number().int().positive().optional(),
  recurringIntervalMaxDays: z.number().int().positive().optional(),
}).strict();
const mergeContactGroupSchema = z.object({ contactIds: z.array(z.string().uuid()).min(2).max(100) }).strict();

export function registerLifecycleRoutes(router: Router): void {
  router.add("GET", "/lifecycle/config", async (context) => {
    await requirePermission(context, "integrations.read.workspace");
    return { config: await getLifecycleConfig(context.db, context.workspace!.id) };
  });

  router.add("PATCH", "/lifecycle/config", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    const input = lifecycleConfigSchema.parse(await readJson(context.request));
    return { config: await updateLifecycleConfig(context.db, context.workspace!.id, input) };
  });

  router.add("POST", "/lifecycle/reconcile", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    return await reconcileCustomerLifecycle(context.db, context.workspace!.id, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/reconciliation", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    return reconciliationOverview(context.db, context.workspace!.id);
  });

  router.add("POST", "/reconciliation/merge-contacts", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    return mergeDuplicateContacts(context.db, context.workspace!.id, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/reconciliation/merge-contact-group", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    await requirePermission(context, "leads.update.workspace");
    const input = mergeContactGroupSchema.parse(await readJson(context.request));
    return mergeContactGroup(context.db, context.workspace!.id, input.contactIds, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/reconciliation/reconcile-duplicates", async (context) => {
    await requirePermission(context, "contacts.update.workspace");
    await requirePermission(context, "leads.update.workspace");
    const actor = { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
    const duplicates = await reconcileDuplicateRecords(context.db, context.workspace!.id, actor);
    const lifecycle = await reconcileCustomerLifecycle(context.db, context.workspace!.id, actor);
    return { ...duplicates, lifecycle };
  });
}
