import { and, eq } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";
import { z } from "zod";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { requirePermission } from "../../shared/http/middleware.js";
import type { RequestContext } from "../../shared/http/context.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { createAuditLog } from "../audit/audit.repository.js";
import {
  cancelAiReconciliationRun,
  archiveAiScan,
  enqueueAiAnalysis,
  enqueueAiReconciliation,
  getAiSettings,
  listAiReconciliationRuns,
  saveAiRule,
} from "./ai.service.js";
import { getAiLeadPanel, reviewAiAnalysis } from "./ai.review.js";
import { getAiMonitoring } from "./ai.monitoring.js";
import { testAiInference } from "./ai.connection-test.js";
import { changeDailyReport, enqueueDailyReport, getDailyReport, listDailyReports, refreshDailyReportExecutive } from "./ai.report-service.js";
import { reviewReportActions } from "./ai.report-actions.js";
import { renderAiReportPdf } from "./ai.report-pdf.js";
import {
  aiBudgetSchema,
  aiReconciliationRequestSchema,
  aiReviewSchema,
  aiRuleSchema,
} from "./ai.validators.js";

const id = z.string().uuid();
const actor = (context: RequestContext) => ({
  workspaceId: context.workspace!.id,
  membershipId: context.workspace!.membership.id,
  userId: context.auth!.user.id,
});
async function authorize(
  context: RequestContext,
  action: "read" | "run" | "apply",
  manage = false,
) {
  await requirePermission(context, `ai.analyses.${action}`);
  await requirePermission(context, "app.access.crm.workspace");
  if (manage) await requirePermission(context, "integrations.manage.workspace");
}
export function registerAiRoutes(router: Router) {
  router.add("GET", "/ai/reports", async (context) => {
    await authorize(context, "read");
    return listDailyReports(context.db, actor(context), context.url.searchParams.get("archived") === "true");
  });
  router.add("POST", "/ai/reports", async (context) => {
    await authorize(context, "run");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const input = z.object({ ruleId: id, from: z.string(), to: z.string(), requestId: id }).strict().parse(await readJson(context.request));
    return enqueueDailyReport(context.db, input, actor(context));
  });
  router.add("GET", "/ai/reports/:id", async (context) => {
    await authorize(context, "read");
    return getDailyReport(context.db, id.parse(context.params.id), actor(context));
  });
  router.add("GET", "/ai/reports/:id/pdf", async (context) => {
    await authorize(context, "read");
    const report = await getDailyReport(context.db, id.parse(context.params.id), actor(context));
    if (!["ready", "partial"].includes(report.state)) throw conflict("ai_report_not_ready");
    const buffer = await renderAiReportPdf(report, (context.env.crmPublicUrl ?? context.env.publicAppUrl ?? "").replace(/\/$/, ""));
    context.response.setHeader("content-type", "application/pdf");
    context.response.setHeader("content-disposition", `attachment; filename="daily-report-${report.from}.pdf"`);
    context.response.end(buffer);
  });
  router.add("POST", "/ai/reports/:id/executive", async (context) => {
    await authorize(context, "run");
    return refreshDailyReportExecutive(context.db, id.parse(context.params.id), actor(context));
  });
  router.add("POST", "/ai/reports/:id/state", async (context) => {
    await authorize(context, "run");
    const { model, operation } = z.object({ model: z.string().max(160).optional(), operation: z.enum(["cancel", "archive", "retry"]) }).strict().parse(await readJson(context.request));
    return changeDailyReport(context.db, id.parse(context.params.id), operation, actor(context), model);
  });
  router.add("POST", "/ai/reports/:id/actions", async (context) => {
    await authorize(context, "apply");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const input = z.object({ changes: z.array(z.object({ id, expectedVersion: z.number().int().positive(), action: z.enum(["apply", "discard"]), ownerMembershipId: id.nullable().optional(), dueAt: z.string().datetime({ offset: true }).nullable().optional(), boardId: id.optional() }).strict()).min(1).max(500) }).strict().parse(await readJson(context.request));
    return reviewReportActions(context.db, id.parse(context.params.id), input.changes, actor(context));
  });
  router.add("GET", "/ai/settings", async (context) => {
    await authorize(context, "read");
    return getAiSettings(context.db, actor(context), context.env.integrationRuntimeEnabled);
  });
  router.add("GET", "/ai/monitoring", async (context) => {
    await authorize(context, "read");
    return getAiMonitoring(context.db, actor(context));
  });
  router.add("POST", "/ai/rules", async (context) => {
    await authorize(context, "run", true);
    return {
      rule: await saveAiRule(
        context.db,
        aiRuleSchema.parse(await readJson(context.request)),
        actor(context),
      ),
    };
  });
  router.add("PATCH", "/ai/rules/:id", async (context) => {
    await authorize(context, "run", true);
    const { expectedVersion, ...input } = aiRuleSchema
      .extend({ expectedVersion: z.number().int().positive() })
      .parse(await readJson(context.request));
    return {
      rule: await saveAiRule(context.db, input, actor(context), {
        id: id.parse(context.params.id),
        expectedVersion,
      }),
    };
  });
  router.add("POST", "/ai/connections/:id/test-inference", async (context) => {
    await authorize(context, "run");
    return await testAiInference(
      context.db,
      id.parse(context.params.id),
      actor(context),
      context.env,
    );
  });
  router.add("PATCH", "/ai/connections/:id/budget", async (context) => {
    await authorize(context, "run", true);
    const input = z
      .object({ expectedVersion: z.number().int().positive(), budget: aiBudgetSchema })
      .strict()
      .parse(await readJson(context.request));
    const connectionId = id.parse(context.params.id);
    const currentActor = actor(context);
    await context.db.transaction(async (tx) => {
      const [connection] = await tx
        .select()
        .from(connectorConfigs)
        .where(
          and(
            eq(connectorConfigs.id, connectionId),
            eq(connectorConfigs.workspaceId, currentActor.workspaceId),
          ),
        )
        .for("update");
      if (
        !connection ||
        !["openai", "deepseek", "groq", "openrouter"].includes(connection.connectorKey)
      )
        throw notFound("connector_config_not_found");
      if (connection.version !== input.expectedVersion) throw conflict("integration_changed");
      await tx
        .update(connectorConfigs)
        .set({
          config: { ...connection.config, aiBudget: input.budget },
          version: connection.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(connectorConfigs.id, connectionId));
      await createAuditLog(tx as unknown as typeof db, {
        action: "integration.ai_budget.updated",
        workspaceId: currentActor.workspaceId,
        actorMembershipId: currentActor.membershipId,
        actorUserId: currentActor.userId,
        resourceType: "integration",
        resourceId: connectionId,
        metadata: { budget: input.budget },
      });
    });
    return { saved: true };
  });
  router.add("GET", "/ai/leads/:id", async (context) => {
    await authorize(context, "read");
    return getAiLeadPanel(
      context.db,
      id.parse(context.params.id),
      actor(context),
      context.env.integrationRuntimeEnabled,
    );
  });
  router.add("GET", "/ai/reconciliation/runs", async (context) => {
    await authorize(context, "read");
    return { runs: await listAiReconciliationRuns(context.db, context.workspace!.id) };
  });
  router.add("POST", "/ai/reconciliation", async (context) => {
    await authorize(context, "run");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const { ruleId, from, to } = aiReconciliationRequestSchema.parse(await readJson(context.request));
    return { queued: true, ...(await enqueueAiReconciliation(context.db, ruleId, actor(context), from && to ? { from, to } : undefined)) };
  });
  router.add("POST", "/ai/reconciliation/runs/:id/cancel", async (context) => {
    await authorize(context, "run");
    return await cancelAiReconciliationRun(
      context.db,
      id.parse(context.params.id),
      actor(context),
    );
  });
  router.add("POST", "/ai/reconciliation/runs/:id/archive", async (context) => {
    await authorize(context, "run");
    return archiveAiScan(context.db, id.parse(context.params.id), actor(context));
  });
  router.add("POST", "/ai/analyses", async (context) => {
    await authorize(context, "run");
    if (!context.env.integrationRuntimeEnabled) throw badRequest("integration_runtime_disabled");
    const input = z
      .object({ ruleId: id, leadId: id, conversationId: id, requestId: id })
      .strict()
      .parse(await readJson(context.request));
    return {
      queued: true,
      ...(await enqueueAiAnalysis(context.db, { ...input, trigger: "manual" }, actor(context))),
    };
  });
  router.add("POST", "/ai/analyses/:id/review", async (context) => {
    await authorize(context, "apply");
    const input = aiReviewSchema.parse(await readJson(context.request));
    if (input.action === "apply" && !context.env.integrationRuntimeEnabled)
      throw badRequest("integration_runtime_disabled");
    return reviewAiAnalysis(context.db, id.parse(context.params.id), input, actor(context));
  });
}
