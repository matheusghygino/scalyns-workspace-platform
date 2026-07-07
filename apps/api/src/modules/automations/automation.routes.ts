import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { archiveAutomation, archiveWebhook, createAutomation, createWebhook, getAutomation, listAutomationRuns, listAutomations, listWebhooks, setAutomationStatus, updateAutomation, updateWebhook } from "./automation.service.js";
import { createAutomationSchema, createWebhookSchema, updateAutomationSchema, updateWebhookSchema } from "./automation.validators.js";

export function registerAutomationRoutes(router: Router): void {
  router.add("GET", "/automations", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { automations: await listAutomations(context.db, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/automations", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = createAutomationSchema.parse(await readJson(context.request));
    return { automation: await createAutomation(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { automation: await getAutomation(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = updateAutomationSchema.parse(await readJson(context.request));
    return { automation: await updateAutomation(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    await archiveAutomation(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/automations/:id/activate", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    return { automation: await setAutomationStatus(context.db, context.params.id!, "active", { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/automations/:id/pause", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    return { automation: await setAutomationStatus(context.db, context.params.id!, "paused", { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/automations/:id/runs", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { runs: await listAutomationRuns(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/webhooks", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { webhooks: await listWebhooks(context.db, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/webhooks", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = createWebhookSchema.parse(await readJson(context.request));
    return { webhook: await createWebhook(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/webhooks/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = updateWebhookSchema.parse(await readJson(context.request));
    return { webhook: await updateWebhook(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/webhooks/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    await archiveWebhook(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });
}
