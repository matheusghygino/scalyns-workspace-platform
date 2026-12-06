import { z } from "zod";
import { assistantCommands } from "@scalyns/api-contracts";

import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import {
  applyReconciliationCase,
  contactOperationalTimeline,
  dismissReconciliationCase,
  getReconciliationCase,
  getReconciliationConfig,
  applyEligibleReconciliationCases,
  listReconciliationCases,
  listReconciliationChanges,
  listReconciliationLogs,
  listReconciliationReviewCases,
  markCasePrepared,
  previewReconciliationBatch,
  reconciliationOverview,
  reclassifyReconciliationCases,
  revertReconciliationEffect,
  updateReconciliationConfig,
} from "./reconciliation.service.js";
import { getReconciliationScanRun, listReconciliationScanRuns, requestReconciliationScan } from "./reconciliation.runs.js";

const configSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(["observe", "assisted", "controlled_automatic"]).optional(),
  timezone: z.string().min(1).max(100).optional(),
  rules: z.record(z.unknown()).optional(),
}).strict();

const applySchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  idempotencyKey: z.string().min(8).max(200).optional(),
}).strict();

const dismissSchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  reason: z.string().max(2000).optional(),
}).strict();

const prepareSchema = z.object({ expectedVersion: z.number().int().positive() }).strict();
const scanSchema = z.object({ full: z.boolean().default(false) }).strict();
const scanRunSchema = z.object({ mode: z.enum(["incremental", "full", "reprocess"]).default("incremental"), requestId: z.string().uuid().optional(), scope: z.record(z.unknown()).optional() }).strict();

const eligibleSchema = z.object({ caseIds: z.array(z.string().uuid()).max(200).optional(), limit: z.number().int().min(1).max(200).default(50) }).strict();
const reclassifySchema = assistantCommands.crm_prepare_reconciliation_contact_only_reclassify.input;
const batchPreviewSchema = z.object({ caseIds: z.array(z.string().uuid()).min(1).max(50) }).strict();

export function registerReconciliationRoutes(router: Router): void {
  router.add("GET", "/reconciliation/overview", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return reconciliationOverview(context.db, context.workspace!.id);
  });

  router.add("GET", "/reconciliation/config", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return { config: await getReconciliationConfig(context.db, context.workspace!.id) };
  });

  router.add("PATCH", "/reconciliation/config", async (context) => {
    await requirePermission(context, "reconciliation.manage.workspace");
    const input = configSchema.parse(await readJson(context.request));
    const config = await updateReconciliationConfig(context.db, context.workspace!.id, input);
    return { config };
  });

  router.add("GET", "/reconciliation/cases", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return listReconciliationCases(context.db, context.workspace!.id, {
      status: context.url.searchParams.get("status") ?? undefined,
      caseType: context.url.searchParams.get("caseType") ?? undefined,
      severity: context.url.searchParams.get("severity") ?? undefined,
      provider: context.url.searchParams.get("provider") ?? undefined,
      search: context.url.searchParams.get("search") ?? undefined,
      limit: Number(context.url.searchParams.get("limit") ?? 50),
      offset: Number(context.url.searchParams.get("offset") ?? 0),
    });
  });

  router.add("GET", "/reconciliation/cases/:id", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return getReconciliationCase(context.db, context.workspace!.id, context.params.id!);
  });

  router.add("POST", "/reconciliation/cases/:id/prepare", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    const input = prepareSchema.parse(await readJson(context.request));
    return { case: await markCasePrepared(context.db, context.workspace!.id, context.params.id!, input.expectedVersion) };
  });

  router.add("POST", "/reconciliation/cases/:id/apply", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    const input = applySchema.parse(await readJson(context.request));
    const idempotencyKey = context.request.headers["idempotency-key"]?.toString() ?? input.idempotencyKey;
    return applyReconciliationCase(context.db, context.workspace!.id, context.params.id!, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
      workspaceId: context.workspace!.id,
    }, { expectedVersion: input.expectedVersion, idempotencyKey });
  });

  router.add("POST", "/reconciliation/cases/:id/dismiss", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    const input = dismissSchema.parse(await readJson(context.request));
    return dismissReconciliationCase(context.db, context.workspace!.id, context.params.id!, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
      workspaceId: context.workspace!.id,
    }, input);
  });

  router.add("GET", "/reconciliation/logs", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return listReconciliationLogs(context.db, context.workspace!.id, {
      limit: Number(context.url.searchParams.get("limit") ?? 50),
      offset: Number(context.url.searchParams.get("offset") ?? 0),
      state: context.url.searchParams.get("state") ?? undefined,
    });
  });

  router.add("POST", "/reconciliation/scan", async (context) => {
    await requirePermission(context, "reconciliation.manage.workspace");
    const input = scanSchema.parse(await readJson(context.request));
    return requestReconciliationScan(context.db, context.workspace!.id, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, { mode: input.full ? "full" : "incremental", trigger: "direct" });
  });

  router.add("POST", "/reconciliation/scan-runs", async (context) => {
    await requirePermission(context, "reconciliation.manage.workspace");
    const input = scanRunSchema.parse(await readJson(context.request));
    return requestReconciliationScan(context.db, context.workspace!.id, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, input);
  });

  router.add("GET", "/reconciliation/scan-runs", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    const runs = await listReconciliationScanRuns(context.db, context.workspace!.id, { limit: Number(context.url.searchParams.get("limit") ?? 20), offset: Number(context.url.searchParams.get("offset") ?? 0) });
    return { runs };
  });

  router.add("GET", "/reconciliation/scan-runs/:id", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return { run: await getReconciliationScanRun(context.db, context.workspace!.id, context.params.id!) };
  });

  router.add("GET", "/reconciliation/changes", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return { changes: await listReconciliationChanges(context.db, context.workspace!.id, {
      caseId: context.url.searchParams.get("caseId") ?? undefined,
      status: context.url.searchParams.get("status") ?? undefined,
      limit: Number(context.url.searchParams.get("limit") ?? 50),
      offset: Number(context.url.searchParams.get("offset") ?? 0),
    }) };
  });

  router.add("GET", "/reconciliation/review", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return listReconciliationReviewCases(context.db, context.workspace!.id, { limit: Number(context.url.searchParams.get("limit") ?? 50), offset: Number(context.url.searchParams.get("offset") ?? 0) });
  });

  router.add("POST", "/reconciliation/preview-batch", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    const input = batchPreviewSchema.parse(await readJson(context.request));
    return { cases: await previewReconciliationBatch(context.db, context.workspace!.id, input.caseIds) };
  });

  router.add("POST", "/reconciliation/reclassify-contact-only", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    const input = reclassifySchema.parse(await readJson(context.request));
    return reclassifyReconciliationCases(context.db, context.workspace!.id, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
      workspaceId: context.workspace!.id,
    }, input);
  });

  router.add("POST", "/reconciliation/apply-eligible", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    const input = eligibleSchema.parse(await readJson(context.request));
    return applyEligibleReconciliationCases(context.db, context.workspace!.id, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
      workspaceId: context.workspace!.id,
    }, input);
  });

  router.add("POST", "/reconciliation/effects/:id/revert", async (context) => {
    await requirePermission(context, "reconciliation.apply.workspace");
    return revertReconciliationEffect(context.db, context.workspace!.id, context.params.id!, {
      membershipId: context.workspace!.membership.id,
      userId: context.auth!.user.id,
      workspaceId: context.workspace!.id,
    });
  });

  router.add("GET", "/reconciliation/contacts/:id/timeline", async (context) => {
    await requirePermission(context, "reconciliation.read.workspace");
    return contactOperationalTimeline(context.db, context.workspace!.id, context.params.id!, Number(context.url.searchParams.get("limit") ?? 200));
  });
}
