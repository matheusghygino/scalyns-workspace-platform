import type { db } from "@scalyns/db";
import { analyticsDatasets, analyticsMetrics, analyticsDimensions, connectorConfigs } from "@scalyns/db";
import { and, eq } from "drizzle-orm";

import { badRequest } from "../../shared/http/errors.js";
import { getConnectorConfig } from "./connector.service.js";
import { fetchGoogleAdsData, GOOGLE_ADS_DIMENSIONS_MAP, GOOGLE_ADS_METRICS_MAP } from "./providers/google-ads.provider.js";
import { fetchGa4Data, GA4_DIMENSIONS_MAP, GA4_METRICS_MAP } from "./providers/google-analytics.provider.js";

export async function syncConnector(database: typeof db, configId: string, actor: { googleAdsDeveloperToken?: string; workspaceId: string }) {
  const config = await getConnectorConfig(database, actor.workspaceId, configId);
  const { connectorKey } = config;

  if (connectorKey === "google_analytics") {
    return syncGoogleAnalytics(database, config, actor);
  }

  if (connectorKey === "google_ads") {
    return syncGoogleAds(database, config, actor);
  }

  if (connectorKey === "csv_json") {
    return syncCsvJson(database, config, actor);
  }

  throw badRequest("sync_not_implemented_for_connector");
}

async function syncGoogleAds(
  database: typeof db,
  config: Awaited<ReturnType<typeof getConnectorConfig>>,
  actor: { googleAdsDeveloperToken?: string; workspaceId: string },
) {
  const customerId = String(config.config?.customerId ?? "");
  const managerId = config.config?.managerId ? String(config.config.managerId) : undefined;
  if (!customerId) throw badRequest("google_ads_customer_id_required");

  const datasetKey = googleAdsDatasetKey(config.id);
  const datasetLabel = config.label || "Google Ads";

  const existingDataset = await database
    .select()
    .from(analyticsDatasets)
    .where(eq(analyticsDatasets.key, datasetKey))
    .limit(1);

  let datasetId: string;
  if (existingDataset[0]) {
    datasetId = existingDataset[0].id;
    await database
      .update(analyticsDatasets)
      .set({ connectorKey: "google_ads", label: datasetLabel, sourceType: "external", status: "available", isSystem: false, description: `Google Ads data for customer ${customerId}`, config: { connectorConfigId: config.id, customerId, managerId }, updatedAt: new Date() })
      .where(eq(analyticsDatasets.id, datasetId));
  } else {
    const created = await database
      .insert(analyticsDatasets)
      .values({
        key: datasetKey,
        label: datasetLabel,
        description: `Google Ads data for customer ${customerId}`,
        sourceType: "external",
        connectorKey: "google_ads",
        status: "available",
        isSystem: false,
        config: { connectorConfigId: config.id, customerId, managerId },
      })
      .returning();
    datasetId = created[0]!.id;
  }

  for (const [, metricDef] of Object.entries(GOOGLE_ADS_METRICS_MAP)) {
    const exists = await database
      .select()
      .from(analyticsMetrics)
      .where(and(eq(analyticsMetrics.datasetKey, datasetKey), eq(analyticsMetrics.key, metricDef.key)))
      .limit(1);
    if (!exists[0]) {
      await database.insert(analyticsMetrics).values({
        datasetKey,
        key: metricDef.key,
        label: metricDef.label,
        valueType: metricDef.format === "currency" ? "currency" : "number",
        aggregation: "sum",
        defaultFormat: metricDef.format,
        isSystem: false,
      });
    }
  }

  for (const [, dimDef] of Object.entries(GOOGLE_ADS_DIMENSIONS_MAP)) {
    const exists = await database
      .select()
      .from(analyticsDimensions)
      .where(and(eq(analyticsDimensions.datasetKey, datasetKey), eq(analyticsDimensions.key, dimDef.key)))
      .limit(1);
    if (!exists[0]) {
      await database.insert(analyticsDimensions).values({
        datasetKey,
        key: dimDef.key,
        label: dimDef.label,
        dataType: "text",
        isFilterable: true,
        isGroupable: true,
      });
    }
  }

  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const result = await fetchGoogleAdsData(database, {
    connectorConfigId: config.id,
    customerId,
    developerToken: actor.googleAdsDeveloperToken,
    dimensions: ["date", "campaign"],
    endDate,
    managerId,
    metric: "clicks",
    startDate,
    workspaceId: actor.workspaceId,
  });

  await database
    .update(connectorConfigs)
    .set({ lastError: null, lastSyncAt: new Date(), status: "connected", updatedAt: new Date() })
    .where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId)));

  return {
    datasetKey,
    datasetId,
    metricsCreated: Object.keys(GOOGLE_ADS_METRICS_MAP).length,
    dimensionsCreated: Object.keys(GOOGLE_ADS_DIMENSIONS_MAP).length,
    rowsFetched: result.total,
    sampleRows: result.rows.slice(0, 5),
  };
}

function googleAdsDatasetKey(configId: string) {
  return `google_ads_${configId}`;
}

async function syncGoogleAnalytics(
  database: typeof db,
  config: Awaited<ReturnType<typeof getConnectorConfig>>,
  actor: { workspaceId: string },
) {
  const propertyId = String(config.config?.propertyId ?? "");
  if (!propertyId) throw badRequest("ga4_property_id_required");

  const datasetKey = `website_analytics`;
  const datasetLabel = config.label || "Website Analytics";

  const existingDataset = await database
    .select()
    .from(analyticsDatasets)
    .where(eq(analyticsDatasets.key, datasetKey))
    .limit(1);

  let datasetId: string;
  if (existingDataset[0]) {
    datasetId = existingDataset[0].id;
    await database
      .update(analyticsDatasets)
      .set({ connectorKey: "google_analytics", label: datasetLabel, sourceType: "external_future", status: "available", isSystem: false, description: `GA4 data for property ${propertyId}`, updatedAt: new Date() })
      .where(eq(analyticsDatasets.id, datasetId));
  } else {
    const created = await database
      .insert(analyticsDatasets)
      .values({
        key: datasetKey,
        label: datasetLabel,
        description: `GA4 data for property ${propertyId}`,
        sourceType: "external_future",
        connectorKey: "google_analytics",
        status: "available",
        isSystem: false,
        config: { connectorConfigId: config.id, propertyId },
      })
      .returning();
    datasetId = created[0]!.id;
  }

  for (const [, metricDef] of Object.entries(GA4_METRICS_MAP)) {
    const exists = await database
      .select()
      .from(analyticsMetrics)
      .where(and(eq(analyticsMetrics.datasetKey, datasetKey), eq(analyticsMetrics.key, metricDef.key)))
      .limit(1);
    if (!exists[0]) {
      await database.insert(analyticsMetrics).values({
        datasetKey,
        key: metricDef.key,
        label: metricDef.label,
        valueType: "number",
        aggregation: "sum",
        defaultFormat: metricDef.format,
        isSystem: false,
      });
    }
  }

  for (const [, dimDef] of Object.entries(GA4_DIMENSIONS_MAP)) {
    const exists = await database
      .select()
      .from(analyticsDimensions)
      .where(and(eq(analyticsDimensions.datasetKey, datasetKey), eq(analyticsDimensions.key, dimDef.key)))
      .limit(1);
    if (!exists[0]) {
      await database.insert(analyticsDimensions).values({
        datasetKey,
        key: dimDef.key,
        label: dimDef.label,
        dataType: "text",
        isFilterable: true,
        isGroupable: true,
      });
    }
  }

  const result = await fetchGa4Data(database, {
    connectorConfigId: config.id,
    workspaceId: actor.workspaceId,
    propertyId,
    metrics: ["sessions", "totalUsers", "screenPageViews", "bounceRate", "eventCount"],
    dimensions: ["date"],
    startDate: "2024-01-01",
    endDate: new Date().toISOString().slice(0, 10),
  });

  await database
    .update(connectorConfigs)
    .set({ lastSyncAt: new Date(), status: "connected", updatedAt: new Date() })
    .where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId)));

  return {
    datasetKey,
    datasetId,
    metricsCreated: Object.keys(GA4_METRICS_MAP).length,
    dimensionsCreated: Object.keys(GA4_DIMENSIONS_MAP).length,
    rowsFetched: result.total,
    sampleRows: result.rows.slice(0, 5),
  };
}

async function syncCsvJson(
  database: typeof db,
  config: Awaited<ReturnType<typeof getConnectorConfig>>,
  actor: { workspaceId: string },
) {
  await database
    .update(connectorConfigs)
    .set({ lastSyncAt: new Date(), status: "connected", updatedAt: new Date() })
    .where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId)));

  return {
    message: "CSV/JSON connector configured. Upload data via the connector interface.",
    datasetKey: config.config?.datasetId ?? "custom_import",
  };
}
