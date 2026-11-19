import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { archiveAutomation, archiveWebhook, automationDto, automationOptions, createAutomation, createWebhook, getAutomationDto, getAutomationRun, listAutomationRuns, listAutomations, listRecentAutomationRuns, listWebhooks, setAutomationStatus, updateAutomation, updateWebhook } from "./automation.service.js";
import { createAutomationSchema, createWebhookSchema, runAutomationSchema, simulateAutomationSchema, updateAutomationSchema, updateWebhookSchema } from "./automation.validators.js";
import { enqueueManualAutomation } from "./automation.events.js";
import { simulateAutomation } from "./automation.simulate.js";

export function registerAutomationRoutes(router: Router): void {
  router.add("GET", "/automations", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { automations: await listAutomations(context.db, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/automation-runs", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    const limit = Math.min(100, Math.max(1, Number(context.url.searchParams.get("limit")) || 30));
    return { runs: await listRecentAutomationRuns(context.db, context.workspace!.id, limit) };
  });

  router.add("POST", "/automations", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = createAutomationSchema.parse(await readJson(context.request));
    return { automation: automationDto(await createAutomation(context.db, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id })) };
  });

  router.add("GET", "/automations/options", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return automationOptions(context.db, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { automation: await getAutomationDto(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = updateAutomationSchema.parse(await readJson(context.request));
    return { automation: automationDto(await updateAutomation(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id })) };
  });

  router.add("DELETE", "/automations/:id", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    await archiveAutomation(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/automations/:id/activate", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    return { automation: automationDto(await setAutomationStatus(context.db, context.params.id!, "active", { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id })) };
  });

  router.add("POST", "/automations/:id/pause", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    return { automation: automationDto(await setAutomationStatus(context.db, context.params.id!, "paused", { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id })) };
  });

  router.add("GET", "/automations/:id/runs", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return { runs: await listAutomationRuns(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/automations/:id/run", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = runAutomationSchema.parse(await readJson(context.request));
    return { queued: true, ...await enqueueManualAutomation(context.db, { flowId: context.params.id!, leadId: input.leadId, requestId: input.requestId, workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id }) };
  });

  router.add("POST", "/automations/:id/simulate", async (context) => {
    await requirePermission(context, "automations.manage.workspace");
    const input = simulateAutomationSchema.parse(await readJson(context.request));
    return simulateAutomation(context.db, { flowId: context.params.id!, leadId: input.leadId, membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
  });
  router.add("GET", "/automation-runs/:id", async (context) => {
    await requirePermission(context, "automations.read.workspace");
    return getAutomationRun(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, workspaceId: context.workspace!.id });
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
