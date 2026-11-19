import type { db } from "@scalyns/db";
import { oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { badRequest } from "../../../shared/http/errors.js";
import { assertIntegrationUse } from "../../integrations/integration.policy.js";
import { readIntegrationToken } from "../../integrations/integration.credentials.js";
import { encryptSecret } from "../../../shared/crypto/secrets.js";

interface GoogleAdsFetchInput {
  connectorConfigId: string;
  workspaceId: string;
  customerId: string;
  managerId?: string;
  metric: keyof typeof GOOGLE_ADS_METRICS_MAP;
  dimensions: string[];
  startDate: string;
  endDate: string;
  developerToken?: string;
  secretsEncryptionKey?: string;
}

interface GoogleAdsFetchResult {
  rows: Array<Record<string, unknown>>;
  columns: Array<{ key: string; type: string }>;
  total: number;
}

const resultCache = new Map<string, { until: number; result: Promise<GoogleAdsFetchResult> }>();
export async function fetchGoogleAdsData(database: typeof db, input: GoogleAdsFetchInput): Promise<GoogleAdsFetchResult> {
  const connection = await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "ads.read");
  const key = JSON.stringify([input.workspaceId, input.connectorConfigId, connection.version, input.customerId, input.managerId, [...input.dimensions].sort(), input.startDate, input.endDate]);
  const cached = resultCache.get(key);
  let result: Promise<GoogleAdsFetchResult>;
  if (cached && cached.until > Date.now()) result = cached.result;
  else {
    for (const [entry, value] of resultCache) if (value.until <= Date.now()) resultCache.delete(entry);
    if (resultCache.size >= 100) resultCache.delete(resultCache.keys().next().value!);
    result = fetchGoogleAdsDataUncached(database, input);
    resultCache.set(key, { until: Date.now() + 60_000, result });
    void result.catch(() => { if (resultCache.get(key)?.result === result) resultCache.delete(key); });
  }
  const data = await result;
  return { ...data, rows: data.rows.map((row) => ({ ...row, value: row[input.metric] })) };
}

async function fetchGoogleAdsDataUncached(database: typeof db, input: GoogleAdsFetchInput): Promise<GoogleAdsFetchResult> {
  await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "ads.read");
  const developerToken = input.developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!developerToken) throw badRequest("google_ads_developer_token_missing");

  const token = await database
    .select()
    .from(oauthTokens)
    .where(
      and(
        eq(oauthTokens.workspaceId, input.workspaceId),
        eq(oauthTokens.provider, "google"),
        eq(oauthTokens.connectorConfigId, input.connectorConfigId),
      ),
    )
    .orderBy(desc(oauthTokens.createdAt))
    .limit(1);

  if (!token[0]) throw badRequest("google_oauth_token_not_found");
  if (!token[0].accessToken) throw badRequest("google_oauth_token_expired");

  const customerId = normalizeCustomerId(input.customerId);
  const managerId = input.managerId ? normalizeCustomerId(input.managerId) : undefined;
  const query = buildGoogleAdsQuery(input);

  const result = await requestGoogleAds({
    accessToken: readIntegrationToken(token[0].accessToken, input.secretsEncryptionKey),
    customerId,
    developerToken,
    managerId,
    query,
  });

  if (result.status === 401 && token[0].refreshToken) {
    const refreshed = await refreshGoogleToken(readIntegrationToken(token[0].refreshToken, input.secretsEncryptionKey));
    if (refreshed.accessToken) {
      await database
        .update(oauthTokens)
        .set({ accessToken: encryptSecret(refreshed.accessToken, input.secretsEncryptionKey)!, expiresAt: refreshed.expiresAt ? new Date(refreshed.expiresAt) : undefined, updatedAt: new Date() })
        .where(eq(oauthTokens.id, token[0].id));
      await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "ads.read");
      const retry = await requestGoogleAds({
        accessToken: refreshed.accessToken,
        customerId,
        developerToken,
        managerId,
        query,
      });
      if (!retry.ok) throw badRequest(`google_ads_api_error: ${retry.status}`);
      return parseGoogleAdsResponse(await retry.json(), input);
    }
  }

  if (!result.ok) throw badRequest(`google_ads_api_error: ${result.status}`);
  return parseGoogleAdsResponse(await result.json(), input);
}

async function requestGoogleAds(input: { accessToken: string; customerId: string; developerToken: string; managerId?: string; query: string }) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${input.accessToken}`,
    "content-type": "application/json",
    "developer-token": input.developerToken,
  };
  if (input.managerId) headers["login-customer-id"] = input.managerId;

  return fetch(`https://googleads.googleapis.com/v26/customers/${input.customerId}/googleAds:searchStream`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query: input.query }),
    signal: AbortSignal.timeout(30_000), redirect: "error",
  });
}

function buildGoogleAdsQuery(input: GoogleAdsFetchInput) {
  const dimensionFields = fieldsForDimensions(input.dimensions);
  const fields = Array.from(new Set([...dimensionFields, "customer.currency_code", "segments.date", "campaign.id", "campaign.name", ...Object.values(GOOGLE_ADS_METRICS_MAP).map((metric) => metric.apiField)]));
  return `select ${fields.join(", ")} from campaign where segments.date between '${input.startDate}' and '${input.endDate}' order by segments.date desc`;
}

function fieldsForDimensions(dimensions: string[]) {
  const fields = new Set<string>();
  for (const dimension of dimensions.length ? dimensions : ["date"]) {
    if (dimension === "date") fields.add("segments.date");
    if (dimension === "campaign") fields.add("campaign.name");
    if (dimension === "device") fields.add("segments.device");
  }
  return Array.from(fields);
}

function parseGoogleAdsResponse(data: unknown, input: GoogleAdsFetchInput): GoogleAdsFetchResult {
  const chunks = Array.isArray(data) ? data : [];
  const metric = GOOGLE_ADS_METRICS_MAP[input.metric];
  const rows: Array<Record<string, unknown>> = [];

  for (const chunk of chunks as Array<{ results?: Array<Record<string, unknown>> }>) {
    for (const item of chunk.results ?? []) {
      const row = parseGoogleAdsRow(item, input.metric, metric.apiField);
      rows.push({ ...row, value: row[input.metric] });
    }
  }

  return {
    columns: [
      ...Array.from(new Set([...(input.dimensions.length ? input.dimensions : ["date"]), "label"])).map((key) => ({ key, type: "text" })),
      { key: input.metric, type: "number" },
      { key: "value", type: "number" },
    ],
    rows,
    total: rows.length,
  };
}

function parseGoogleAdsRow(item: Record<string, unknown>, metric: keyof typeof GOOGLE_ADS_METRICS_MAP, apiField: string) {
  const segments = item.segments as Record<string, unknown> | undefined;
  const campaign = item.campaign as Record<string, unknown> | undefined;
  const metrics = item.metrics as Record<string, unknown> | undefined;
  const row: Record<string, unknown> = {
    campaign: campaign?.name ?? "Campaign",
    campaignId: campaign?.id,
    currency: (item.customer as Record<string, unknown> | undefined)?.currencyCode ?? null,
    date: segments?.date,
    device: segments?.device,
    label: segments?.date ?? campaign?.name ?? segments?.device ?? "Google Ads",
  };
  const metricKey = apiField.split(".")[1] ?? apiField;
  row[metric] = metrics?.[jsonMetricProperty(metricKey)] ?? 0;
  for (const [key, definition] of Object.entries(GOOGLE_ADS_METRICS_MAP)) row[key] = normalizeMetricValue(metrics?.[jsonMetricProperty(definition.apiField.split(".")[1]!)], key as keyof typeof GOOGLE_ADS_METRICS_MAP);
  return row;
}

function normalizeMetricValue(value: unknown, metric: keyof typeof GOOGLE_ADS_METRICS_MAP) {
  const numberValue = Number(value ?? 0);
  if (metric === "cost" || metric === "averageCpc") return numberValue / 1_000_000;
  return numberValue;
}

function jsonMetricProperty(apiKey: string) {
  if (apiKey === "cost_micros") return "costMicros";
  if (apiKey === "average_cpc") return "averageCpc";
  return apiKey;
}

function normalizeCustomerId(value: string) {
  return value.replace(/-/g, "").trim();
}

async function refreshGoogleToken(refreshToken: string) {
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    if (!response.ok) return {};
    const data = await response.json() as { access_token?: string; expires_in?: number };
    return { accessToken: data.access_token, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined };
  } catch {
    return {};
  }
}

export const GOOGLE_ADS_METRICS_MAP = {
  cost: { key: "cost", label: "Cost", format: "currency", apiField: "metrics.cost_micros" },
  clicks: { key: "clicks", label: "Clicks", format: "number", apiField: "metrics.clicks" },
  impressions: { key: "impressions", label: "Impressions", format: "number", apiField: "metrics.impressions" },
  conversions: { key: "conversions", label: "Conversions", format: "decimal", apiField: "metrics.conversions" },
  ctr: { key: "ctr", label: "CTR", format: "percentage", apiField: "metrics.ctr" },
  averageCpc: { key: "averageCpc", label: "Average CPC", format: "currency", apiField: "metrics.average_cpc" },
} as const;

export const GOOGLE_ADS_DIMENSIONS_MAP = {
  date: { key: "date", label: "Date" },
  campaign: { key: "campaign", label: "Campaign" },
  device: { key: "device", label: "Device" },
} as const;
