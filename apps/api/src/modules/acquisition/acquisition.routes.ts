import { requirePermission } from "../../shared/http/middleware.js";
import type { Router } from "../../shared/http/router.js";
import { z } from "zod";
import { acquisitionSummary, listAcquisitionLeadRows, reconcileAcquisitionLeads } from "./acquisition.service.js";

const leadsQuerySchema = z.object({
  status: z.enum(["all", "unmatched", "won", "open"]).default("unmatched"),
  source: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function registerAcquisitionRoutes(router: Router): void {
  router.add("GET", "/acquisition/summary", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    return { sources: await acquisitionSummary(context.db, context.workspace!.id) };
  });

  router.add("GET", "/acquisition/leads", async (context) => {
    await requirePermission(context, "analytics.view.workspace");
    const query = leadsQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    return { leads: await listAcquisitionLeadRows(context.db, context.workspace!.id, query) };
  });

  router.add("POST", "/acquisition/reconcile", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const result = await reconcileAcquisitionLeads(context.db, context.workspace!.id);
    return { ...result, sources: await acquisitionSummary(context.db, context.workspace!.id) };
  });
}
