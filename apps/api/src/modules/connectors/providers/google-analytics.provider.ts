import type { db } from "@scalyns/db";
import { oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { badRequest } from "../../../shared/http/errors.js";
import { assertIntegrationUse } from "../../integrations/integration.policy.js";
import { readIntegrationToken } from "../../integrations/integration.credentials.js";
import { encryptSecret } from "../../../shared/crypto/secrets.js";

interface Ga4FetchInput {
  connectorConfigId: string;
  workspaceId: string;
  propertyId: string;
  metrics: string[];
  dimensions: string[];
  startDate: string;
  endDate: string;
  secretsEncryptionKey?: string;
}

interface Ga4FetchResult {
  rows: Array<Record<string, unknown>>;
  columns: Array<{ key: string; type: string }>;
  total: number;
}

export async function fetchGa4Data(database: typeof db, input: Ga4FetchInput): Promise<Ga4FetchResult> {
  await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "analytics.read");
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

  const accessToken = readIntegrationToken(token[0].accessToken, input.secretsEncryptionKey);
  const propertyId = input.propertyId.startsWith("properties/") ? input.propertyId : `properties/${input.propertyId}`;

  try {
    const response = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/${propertyId}:runReport`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ endDate: input.endDate, startDate: input.startDate }],
          dimensions: input.dimensions.map((name) => ({ name })),
          metrics: input.metrics.map((name) => ({ name })),
          limit: 10000,
        }),
      },
    );

    if (!response.ok) {
      if (response.status === 401 && token[0].refreshToken) {
        const refreshed = await refreshGoogleToken(readIntegrationToken(token[0].refreshToken, input.secretsEncryptionKey));
        if (refreshed.accessToken) {
          await database
            .update(oauthTokens)
            .set({ accessToken: encryptSecret(refreshed.accessToken, input.secretsEncryptionKey)!, expiresAt: refreshed.expiresAt ? new Date(refreshed.expiresAt) : undefined, updatedAt: new Date() })
            .where(eq(oauthTokens.id, token[0].id));

          await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "analytics.read");
          const retryResponse = await fetch(
            `https://analyticsdata.googleapis.com/v1beta/${propertyId}:runReport`,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${refreshed.accessToken}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                dateRanges: [{ endDate: input.endDate, startDate: input.startDate }],
                dimensions: input.dimensions.map((name) => ({ name })),
                metrics: input.metrics.map((name) => ({ name })),
                limit: 10000,
              }),
            },
          );
          if (!retryResponse.ok) throw badRequest(`ga4_api_error: ${retryResponse.status}`);
          const retryData = await retryResponse.json() as Record<string, unknown>;
          return parseGa4Response(retryData, input);
        }
      }
      throw badRequest(`ga4_api_error: ${response.status}`);
    }

    const data = await response.json() as Record<string, unknown>;
    return parseGa4Response(data, input);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ga4_api_error";
    throw badRequest(`ga4_fetch_failed: ${message}`);
  }
}

function parseGa4Response(data: Record<string, unknown>, input: Ga4FetchInput): Ga4FetchResult {
  const gaRows = (data.rows as Array<Record<string, unknown>> | undefined) ?? [];
  const rows = gaRows.map((row: Record<string, unknown>) => {
    const record: Record<string, unknown> = {};
    const dimValues = row.dimensionValues as Array<{ value?: string }> | undefined;
    const metValues = row.metricValues as Array<{ value?: string }> | undefined;
    dimValues?.forEach((dim: { value?: string }, index: number) => {
      if (input.dimensions[index]) record[input.dimensions[index]!] = dim.value ?? "";
    });
    metValues?.forEach((met: { value?: string }, index: number) => {
      if (input.metrics[index]) record[input.metrics[index]!] = met.value ?? "0";
    });
    return record;
  });

  const columns = [
    ...input.dimensions.map((key) => ({ key, type: "text" as const })),
    ...input.metrics.map((key) => ({ key, type: "number" as const })),
  ];

  return { columns, rows, total: rows.length };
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

export const GA4_METRICS_MAP: Record<string, { key: string; label: string; format: string }> = {
  sessions: { key: "sessions", label: "Sessions", format: "number" },
  totalUsers: { key: "total_users", label: "Total users", format: "number" },
  newUsers: { key: "new_users", label: "New users", format: "number" },
  screenPageViews: { key: "pageviews", label: "Page views", format: "number" },
  screenPageViewsPerSession: { key: "pages_per_session", label: "Pages per session", format: "decimal" },
  averageSessionDuration: { key: "avg_session_duration", label: "Avg session duration", format: "decimal" },
  bounceRate: { key: "bounce_rate", label: "Bounce rate", format: "percentage" },
  conversions: { key: "conversions", label: "Conversions", format: "number" },
  totalRevenue: { key: "revenue", label: "Revenue", format: "currency" },
  eventCount: { key: "event_count", label: "Event count", format: "number" },
};

export const GA4_DIMENSIONS_MAP: Record<string, { key: string; label: string }> = {
  date: { key: "date", label: "Date" },
  year: { key: "year", label: "Year" },
  month: { key: "month", label: "Month" },
  week: { key: "week", label: "Week" },
  yearMonth: { key: "year_month", label: "Year/Month" },
  day: { key: "day", label: "Day" },
  dayOfWeek: { key: "day_of_week", label: "Day of week" },
  hour: { key: "hour", label: "Hour" },
  source: { key: "source", label: "Source" },
  medium: { key: "medium", label: "Medium" },
  sourceMedium: { key: "source_medium", label: "Source / Medium" },
  campaign: { key: "campaign", label: "Campaign" },
  channelGrouping: { key: "channel_grouping", label: "Default channel group" },
  country: { key: "country", label: "Country" },
  city: { key: "city", label: "City" },
  deviceCategory: { key: "device_category", label: "Device category" },
  browser: { key: "browser", label: "Browser" },
  operatingSystem: { key: "operating_system", label: "Operating system" },
  landingPagePlusQueryString: { key: "landing_page", label: "Landing page" },
  pagePathPlusQueryString: { key: "page_path", label: "Page path" },
  pageTitle: { key: "page_title", label: "Page title" },
};
