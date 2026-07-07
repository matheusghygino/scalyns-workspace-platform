import { requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { requireAnalyticsView } from "../../shared/rbac/analytics-scope.js";
import { connectorConfigs } from "@scalyns/db";
import { and, eq } from "drizzle-orm";
import { datasets, googleAdsDatasetKey } from "./analytics.catalog.js";
import { runAnalyticsQuery } from "./analytics.query-engine.js";
import { analyticsQuerySchema } from "./analytics.validators.js";

export function registerAnalyticsRoutes(router: Router): void {
  router.add("GET", "/analytics/datasets", async (context) => {
    await requireWorkspace(context);
    await requireAnalyticsView(context);
    const googleAdsBase = datasets.find((dataset) => dataset.key === "google_ads");
    const googleAdsConfigs = googleAdsBase ? await context.db
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.workspaceId, context.workspace!.id), eq(connectorConfigs.connectorKey, "google_ads"), eq(connectorConfigs.status, "connected"))) : [];
    return {
      datasets: [
        ...datasets.filter((dataset) => dataset.key !== "google_ads"),
        ...googleAdsConfigs.map((config) => ({
          ...googleAdsBase!,
          description: `Google Ads account ${String(config.config?.customerId ?? "")}`,
          key: googleAdsDatasetKey(config.id),
          label: config.label,
        })),
      ],
    };
  });

  router.add("GET", "/analytics/metrics", async (context) => {
    await requireWorkspace(context);
    await requireAnalyticsView(context);
    const datasetKey = context.url.searchParams.get("dataset");
    return { metrics: datasets.flatMap((dataset) => datasetKey && dataset.key !== datasetKey ? [] : dataset.metrics.map((metric) => ({ ...metric, datasetKey: dataset.key }))) };
  });

  router.add("GET", "/analytics/dimensions", async (context) => {
    await requireWorkspace(context);
    await requireAnalyticsView(context);
    const datasetKey = context.url.searchParams.get("dataset");
    return { dimensions: datasets.flatMap((dataset) => datasetKey && dataset.key !== datasetKey ? [] : dataset.dimensions.map((key) => ({ datasetKey: dataset.key, key }))) };
  });

  router.add("POST", "/analytics/query", async (context) => {
    await requireWorkspace(context);
    const scope = await requireAnalyticsView(context);
    const input = analyticsQuerySchema.parse(await readJson(context.request));
    return runAnalyticsQuery(context.db, input, { membershipId: context.workspace!.membership.id, scope, workspaceId: context.workspace!.id });
  });
}
