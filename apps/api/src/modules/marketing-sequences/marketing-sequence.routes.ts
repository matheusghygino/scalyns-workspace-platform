import { z } from "zod";

import { requirePermission } from "../../shared/http/middleware.js";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { readJson, type Router } from "../../shared/http/router.js";
import {
  activateMarketingSequence,
  archiveMarketingSequence,
  cancelMarketingEnrollment,
  createMarketingSequence,
  createMarketingSuppression,
  deleteMarketingSuppression,
  enrollLeadInSequence,
  getMarketingSequence,
  handleMarketingClick,
  handleMarketingOpen,
  handleMarketingUnsubscribe,
  importMarketingEnrollments,
  listMarketingBudgets,
  listMarketingSequences,
  listMarketingSequenceDeliveries,
  moveStageLeadsIntoSequence,
  retryMarketingDelivery,
  listMarketingSuppressions,
  pauseMarketingSequence,
  previewMarketingSequence,
  updateMarketingSequence,
} from "./marketing-sequence.service.js";
import { budgetQuerySchema, createSequenceSchema, deliveryListQuerySchema, enrollmentCancelSchema, enrollmentCreateSchema, enrollmentImportSchema, fromStageBulkSchema, sequenceListQuerySchema, sequencePreviewSchema, sequenceTargetSchema, suppressionCreateSchema, updateSequenceSchema } from "./marketing-sequence.validators.js";

const id = z.string().uuid();

function actor(context: Parameters<Parameters<Router["add"]>[2]>[0]) {
  return { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
}

function requireSequences(context: Parameters<Parameters<Router["add"]>[2]>[0]) {
  if (!context.env.marketingSequencesEnabled) throw notFound("marketing_sequences_disabled");
}

export function registerMarketingSequenceRoutes(router: Router): void {
  router.add("GET", "/marketing/sequences", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    const query = sequenceListQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { sequences: await listMarketingSequences(context.db, context.workspace!.id, query) };
  });

  router.add("POST", "/marketing/sequences", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    const input = createSequenceSchema.parse(await readJson(context.request));
    return { sequence: await createMarketingSequence(context.db, input, actor(context)) };
  });

  router.add("GET", "/marketing/sequences/:id", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    return { sequence: await getMarketingSequence(context.db, context.workspace!.id, id.parse(context.params.id)) };
  });

  router.add("PATCH", "/marketing/sequences/:id", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    const sequenceId = id.parse(context.params.id);
    const body = await readJson(context.request) as Record<string, unknown>;
    const input = updateSequenceSchema.parse({ ...body, sequenceId });
    return { sequence: await updateMarketingSequence(context.db, sequenceId, input, actor(context)) };
  });

  router.add("POST", "/marketing/sequences/:id/activate", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = sequenceTargetSchema.parse({ ...(await readJson(context.request) as Record<string, unknown>), sequenceId });
    return { sequence: await activateMarketingSequence(context.db, sequenceId, actor(context), input.expectedVersion) };
  });

  router.add("POST", "/marketing/sequences/:id/pause", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = sequenceTargetSchema.parse({ ...(await readJson(context.request) as Record<string, unknown>), sequenceId });
    return { sequence: await pauseMarketingSequence(context.db, sequenceId, actor(context), input.expectedVersion) };
  });

  router.add("POST", "/marketing/sequences/:id/archive", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = sequenceTargetSchema.parse({ ...(await readJson(context.request) as Record<string, unknown>), sequenceId });
    return { sequence: await archiveMarketingSequence(context.db, sequenceId, actor(context), input.expectedVersion) };
  });

  router.add("POST", "/marketing/sequences/:id/enrollments", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = enrollmentCreateSchema.parse({ ...(await readJson(context.request) as Record<string, unknown>), sequenceId });
    return { enrollment: await enrollLeadInSequence(context.db, sequenceId, input, actor(context)) };
  });

  router.add("POST", "/marketing/sequences/:id/enrollments/import", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = enrollmentImportSchema.parse(await readJson(context.request));
    return await importMarketingEnrollments(context.db, sequenceId, input, actor(context));
  });

  router.add("POST", "/marketing/sequences/:id/enrollments/from-stage", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    await requirePermission(context, "leads.move.workspace");
    const sequenceId = id.parse(context.params.id);
    const input = fromStageBulkSchema.parse(await readJson(context.request));
    return await moveStageLeadsIntoSequence(context.db, sequenceId, input, actor(context));
  });
  router.add("GET", "/marketing/sequences/:id/deliveries", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    const sequenceId = id.parse(context.params.id);
    const query = deliveryListQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { deliveries: await listMarketingSequenceDeliveries(context.db, sequenceId, context.workspace!.id, query) };
  });

  router.add("POST", "/marketing/deliveries/:id/retry", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    return { delivery: await retryMarketingDelivery(context.db, id.parse(context.params.id), actor(context)) };
  });
  router.add("POST", "/marketing/enrollments/:id/cancel", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.send.workspace");
    const enrollmentId = id.parse(context.params.id);
    const input = enrollmentCancelSchema.parse({ ...(await readJson(context.request) as Record<string, unknown>), enrollmentId });
    return { enrollment: await cancelMarketingEnrollment(context.db, enrollmentId, actor(context), input.reason ?? "manual") };
  });

  router.add("GET", "/marketing/sequences/:id/preview", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    const sequenceId = id.parse(context.params.id);
    const query = sequencePreviewSchema.parse(Object.fromEntries(context.url.searchParams));
    return await previewMarketingSequence(context.db, sequenceId, context.workspace!.id, query.limit);
  });

  router.add("GET", "/marketing/suppressions", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    return { suppressions: await listMarketingSuppressions(context.db, context.workspace!.id) };
  });

  router.add("POST", "/marketing/suppressions", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    const input = suppressionCreateSchema.parse(await readJson(context.request));
    return { suppression: await createMarketingSuppression(context.db, input, actor(context)) };
  });

  router.add("DELETE", "/marketing/suppressions/:id", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.manage.workspace");
    return { suppression: await deleteMarketingSuppression(context.db, id.parse(context.params.id), actor(context)) };
  });

  router.add("GET", "/marketing/budgets", async (context) => {
    requireSequences(context);
    await requirePermission(context, "email.sequences.read.workspace");
    const query = budgetQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { budgets: await listMarketingBudgets(context.db, context.workspace!.id, query) };
  });

  router.add("GET", "/marketing/track/open/:token", async (context) => {
    await handleMarketingOpen(context.db, decodeURIComponent(context.params.token!));
    context.response.writeHead(200, { "cache-control": "no-store", "content-type": "image/gif" });
    context.response.end(Buffer.from("R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64"));
  });

  router.add("GET", "/marketing/track/click/:token", async (context) => {
    const target = context.url.searchParams.get("url");
    if (!target) throw badRequest("marketing_click_target_required");
    const redirect = await handleMarketingClick(context.db, decodeURIComponent(context.params.token!), target);
    if (!redirect) throw badRequest("marketing_click_target_invalid");
    context.response.writeHead(302, { location: redirect, "cache-control": "no-store" });
    context.response.end();
  });

  const unsubscribe = async (context: Parameters<Parameters<Router["add"]>[2]>[0]) => {
    await handleMarketingUnsubscribe(context.db, decodeURIComponent(context.params.token!));
    context.response.writeHead(200, { "cache-control": "no-store", "content-type": "text/html; charset=utf-8" });
    context.response.end("<html><body><h1>Unsubscribed</h1><p>You will no longer receive these marketing emails.</p></body></html>");
  };
  router.add("GET", "/marketing/unsubscribe/:token", unsubscribe);
  router.add("POST", "/marketing/unsubscribe/:token", unsubscribe);
}
