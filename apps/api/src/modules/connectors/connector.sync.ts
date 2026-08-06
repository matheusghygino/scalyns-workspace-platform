import type { db } from "@scalyns/db";
import { analyticsDatasets, analyticsMetrics, analyticsDimensions, connectorConfigs, jobberClients, jobberInvoices, jobberJobs, jobberRequests, jobberSyncState, jobberVisits, oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest } from "../../shared/http/errors.js";
import { getConnectorConfig, readJobberOAuthCredentials } from "./connector.service.js";
import { fetchGoogleAdsData, GOOGLE_ADS_DIMENSIONS_MAP, GOOGLE_ADS_METRICS_MAP } from "./providers/google-ads.provider.js";
import { fetchGa4Data, GA4_DIMENSIONS_MAP, GA4_METRICS_MAP } from "./providers/google-analytics.provider.js";

export async function syncConnector(database: typeof db, configId: string, actor: { googleAdsDeveloperToken?: string; jobberClientId?: string; jobberClientSecret?: string; secretsEncryptionKey?: string; workspaceId: string }) {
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

  if (connectorKey === "jobber") {
    return syncJobber(database, config, actor);
  }

  throw badRequest("sync_not_implemented_for_connector");
}

async function syncJobber(
  database: typeof db,
  config: Awaited<ReturnType<typeof getConnectorConfig>>,
  actor: { jobberClientId?: string; jobberClientSecret?: string; secretsEncryptionKey?: string; workspaceId: string },
) {
  const token = await getLatestOAuthToken(database, config.id, actor.workspaceId, "jobber");
  if (!token) throw badRequest("jobber_not_connected");
  const accessToken = decryptSecret(token.accessToken, actor.secretsEncryptionKey) ?? token.accessToken;
  const syncState = await getJobberSyncState(database, config.id, actor.workspaceId);
  const summary = await fetchJobberSummary(accessToken, syncState).catch(async (error) => {
    if (!(error instanceof JobberUnauthorizedError)) throw error;
    const refreshed = await refreshJobberToken(database, config, token, actor);
    return fetchJobberSummary(refreshed.accessToken, syncState);
  });
  await persistJobberSummary(database, config.id, actor.workspaceId, summary);

  const nextConfig = {
    ...config.config,
    jobber: {
      ...objectValue(config.config.jobber),
      account: summary.account,
      lastSyncSummary: jobberSummaryForConfig(summary),
      readOnly: true,
    },
  };

  await database
    .update(connectorConfigs)
    .set({ config: nextConfig, lastError: null, lastSyncAt: new Date(), status: "connected", updatedAt: new Date() })
    .where(and(eq(connectorConfigs.id, config.id), eq(connectorConfigs.workspaceId, actor.workspaceId)));

  return jobberSummaryForConfig(summary);
}

async function getLatestOAuthToken(database: typeof db, connectorConfigId: string, workspaceId: string, provider: string) {
  const [token] = await database
    .select()
    .from(oauthTokens)
    .where(and(eq(oauthTokens.workspaceId, workspaceId), eq(oauthTokens.connectorConfigId, connectorConfigId), eq(oauthTokens.provider, provider)))
    .orderBy(desc(oauthTokens.createdAt))
    .limit(1);
  return token;
}

async function refreshJobberToken(
  database: typeof db,
  config: Awaited<ReturnType<typeof getConnectorConfig>>,
  token: NonNullable<Awaited<ReturnType<typeof getLatestOAuthToken>>>,
  actor: { jobberClientId?: string; jobberClientSecret?: string; secretsEncryptionKey?: string; workspaceId: string },
) {
  const credentials = readJobberOAuthCredentials(config.config, actor);
  const refreshToken = decryptSecret(token.refreshToken ?? undefined, actor.secretsEncryptionKey) ?? token.refreshToken;
  if (!credentials.clientId || !credentials.clientSecret || !refreshToken) throw badRequest("jobber_reconnect_required");
  const response = await fetch("https://api.getjobber.com/api/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }).toString(),
  });
  const data = await response.json() as { access_token?: string; error?: string; expires_in?: number; refresh_token?: string; scope?: string };
  if (!response.ok || !data.access_token) throw badRequest(data.error ?? "jobber_reconnect_required");

  await database.update(oauthTokens).set({
    accessToken: encryptSecret(data.access_token, actor.secretsEncryptionKey) ?? data.access_token,
    expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
    refreshToken: data.refresh_token ? encryptSecret(data.refresh_token, actor.secretsEncryptionKey) : token.refreshToken,
    scope: data.scope ?? token.scope,
    updatedAt: new Date(),
  }).where(eq(oauthTokens.id, token.id));

  return { accessToken: data.access_token };
}

class JobberUnauthorizedError extends Error {}
class JobberGraphqlError extends Error {}
class JobberThrottleError extends JobberGraphqlError {
  constructor(message: string, readonly retryAfterMs: number) {
    super(message);
  }
}

const JOBBER_GRAPHQL_VERSION = "2025-04-16";
const JOBBER_MAX_PAGES_PER_ENTITY = 10;
const JOBBER_PAGE_SIZE = 10;
const JOBBER_QUERY_DELAY_MS = 300;
const JOBBER_THROTTLE_MAX_RETRIES = 3;
const JOBBER_THROTTLE_MAX_WAIT_MS = 30_000;

async function getJobberSyncState(database: typeof db, connectorConfigId: string, workspaceId: string) {
  const rows = await database.select().from(jobberSyncState).where(and(eq(jobberSyncState.workspaceId, workspaceId), eq(jobberSyncState.connectorConfigId, connectorConfigId)));
  return Object.fromEntries(rows.map((row) => [row.entity, row]));
}

async function fetchJobberSummary(accessToken: string, syncState: Record<string, { lastCursor: string | null } | undefined>) {
  const errors: Record<string, string> = {};
  const cursors: Record<string, string | null> = {};
  const accountPayload = await jobberGraphql(accessToken, "query ScalynsJobberAccount { account { id name phone createdAt } }").catch((error) => {
    errors.account = errorMessage(error);
    return {};
  });
  const clients = await fetchJobberEntity(accessToken, "clients", "id name isCompany isLead createdAt updatedAt jobberWebUri defaultEmails phones { number }", errors, cursors, syncState.clients?.lastCursor);
  const requests = await fetchJobberEntity(accessToken, "requests", "id title requestStatus source contactName email phone createdAt updatedAt jobberWebUri client { id name }", errors, cursors, syncState.requests?.lastCursor);
  const jobs = await fetchJobberEntity(accessToken, "jobs", "id jobNumber title jobStatus jobType total startAt endAt completedAt createdAt updatedAt jobberWebUri client { id name }", errors, cursors, syncState.jobs?.lastCursor);
  const visits = await fetchJobberEntity(accessToken, "visits", "id title visitStatus isComplete startAt endAt completedAt createdAt job { id jobNumber title } client { id name }", errors, cursors, syncState.visits?.lastCursor);
  const invoices = await fetchJobberEntity(accessToken, "invoices", "id invoiceNumber invoiceStatus subject issuedDate dueDate receivedDate createdAt updatedAt jobberWebUri client { id name }", errors, cursors, syncState.invoices?.lastCursor);
  return {
    account: objectValue(objectValue(accountPayload).account),
    cursors,
    errors,
    fetchedAt: new Date().toISOString(),
    mode: "read_only",
    records: { clients, invoices, jobs, requests, visits },
    samples: { clients: clients.slice(0, 10), invoices: invoices.slice(0, 10), jobs: jobs.slice(0, 10), requests: requests.slice(0, 10), visits: visits.slice(0, 10) },
    sampleCounts: { clients: clients.length, invoices: invoices.length, jobs: jobs.length, requests: requests.length, visits: visits.length },
  };
}

async function fetchJobberEntity(accessToken: string, field: string, selection: string, errors: Record<string, string>, cursors: Record<string, string | null>, cursor: string | null | undefined) {
  const result = await fetchJobberConnectionWithFallback(accessToken, field, selection, errors, cursor ?? undefined);
  cursors[field] = result.hasNextPage ? result.endCursor ?? cursor ?? null : null;
  if (result.hasNextPage) errors[field] = [errors[field], `Paused after ${result.nodes.length} records to avoid Jobber rate limits. Run sync again to continue.`].filter(Boolean).join(" ");
  return result.nodes;
}

async function fetchJobberConnectionWithFallback(accessToken: string, field: string, selection: string, errors: Record<string, string>, cursor?: string) {
  try {
    return await fetchJobberConnection(accessToken, field, selection, cursor);
  } catch (error) {
    if (error instanceof JobberUnauthorizedError) throw error;
    if (error instanceof JobberThrottleError) {
      errors[field] = errorMessage(error);
      return { endCursor: cursor, hasNextPage: Boolean(cursor), nodes: [] };
    }
    errors[field] = errorMessage(error);
    try {
      const fallback = await fetchJobberConnection(accessToken, field, "id", cursor);
      errors[field] = `${errors[field]} Fallback imported IDs only.`;
      return fallback;
    } catch (fallbackError) {
      if (fallbackError instanceof JobberUnauthorizedError) throw fallbackError;
      if (fallbackError instanceof JobberThrottleError) errors[field] = `${errors[field]} Fallback skipped: ${errorMessage(fallbackError)}`;
      else errors[field] = `${errors[field]} Fallback failed: ${errorMessage(fallbackError)}`;
      return { endCursor: cursor, hasNextPage: Boolean(cursor), nodes: [] };
    }
  }
}

async function fetchJobberConnection(accessToken: string, field: string, selection: string, startingCursor?: string) {
  const nodes: Record<string, unknown>[] = [];
  let cursor = startingCursor;
  let hasNextPage = Boolean(cursor);
  for (let page = 0; page < JOBBER_MAX_PAGES_PER_ENTITY; page += 1) {
    const after = cursor ? `, after: ${JSON.stringify(cursor)}` : "";
    const query = `query ScalynsJobberConnection { ${field}(first: ${JOBBER_PAGE_SIZE}${after}) { nodes { ${selection} } pageInfo { hasNextPage endCursor } } }`;
    const data = await jobberGraphql(accessToken, query);
    const connection = objectValue(data[field]);
    nodes.push(...connectionNodes(connection));
    const pageInfo = objectValue(connection.pageInfo);
    hasNextPage = pageInfo.hasNextPage === true && Boolean(stringValue(pageInfo.endCursor));
    if (!hasNextPage) break;
    cursor = stringValue(pageInfo.endCursor);
    await sleep(JOBBER_QUERY_DELAY_MS);
  }
  return { endCursor: cursor, hasNextPage, nodes };
}

async function jobberGraphql(accessToken: string, query: string) {
  let lastThrottle: JobberThrottleError | undefined;
  for (let attempt = 0; attempt <= JOBBER_THROTTLE_MAX_RETRIES; attempt += 1) {
    try {
      return await jobberGraphqlOnce(accessToken, query);
    } catch (error) {
      if (!(error instanceof JobberThrottleError) || attempt === JOBBER_THROTTLE_MAX_RETRIES) throw error;
      lastThrottle = error;
      await sleep(error.retryAfterMs);
    }
  }
  throw lastThrottle ?? new JobberGraphqlError("jobber_graphql_failed");
}

async function jobberGraphqlOnce(accessToken: string, query: string) {
  const response = await fetch("https://api.getjobber.com/api/graphql", {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", "x-jobber-graphql-version": JOBBER_GRAPHQL_VERSION },
    body: JSON.stringify({ query }),
  });
  if (response.status === 401) throw new JobberUnauthorizedError("jobber_token_expired");
  const body = await response.text();
  const payload = parseJsonObject(body) as { data?: Record<string, unknown>; errors?: Array<{ extensions?: { code?: string }; message?: string }>; extensions?: { cost?: JobberGraphqlCost } };
  const throttle = jobberThrottleError(payload);
  if (throttle) throw throttle;
  if (!response.ok || payload.errors?.length) throw new JobberGraphqlError(jobberGraphqlErrorMessage(response.status, payload, body));
  return payload.data ?? {};
}

interface JobberGraphqlCost {
  requestedQueryCost?: number;
  throttleStatus?: { currentlyAvailable?: number; maximumAvailable?: number; restoreRate?: number };
}

function jobberThrottleError(payload: { errors?: Array<{ extensions?: { code?: string }; message?: string }>; extensions?: { cost?: JobberGraphqlCost } }) {
  const isThrottle = payload.errors?.some((error) => error.message === "Throttled" || error.extensions?.code === "THROTTLED");
  if (!isThrottle) return undefined;
  const cost = payload.extensions?.cost;
  const requested = numberValue(cost?.requestedQueryCost);
  const available = numberValue(cost?.throttleStatus?.currentlyAvailable);
  const restoreRate = numberValue(cost?.throttleStatus?.restoreRate);
  const maximum = numberValue(cost?.throttleStatus?.maximumAvailable);
  const waitMs = throttleWaitMs(requested, available, restoreRate);
  const details = [requested ? `requested=${requested}` : "", available !== undefined ? `available=${available}` : "", restoreRate ? `restoreRate=${restoreRate}/s` : "", maximum ? `max=${maximum}` : ""].filter(Boolean).join(", ");
  const message = `Jobber rate limit reached${details ? ` (${details})` : ""}. Waiting and retrying automatically; if this warning remains, sync again in a minute.`;
  return new JobberThrottleError(message, waitMs);
}

function throttleWaitMs(requested: number | undefined, available: number | undefined, restoreRate: number | undefined) {
  if (!requested || available === undefined || !restoreRate) return 5_000;
  return Math.max(1_000, Math.min(Math.ceil(((requested - available) / restoreRate) * 1000) + 500, JOBBER_THROTTLE_MAX_WAIT_MS));
}

function parseJsonObject(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return objectValue(parsed);
  } catch {
    return {};
  }
}

function jobberGraphqlErrorMessage(status: number, payload: { errors?: Array<{ message?: string }> }, body: string) {
  const graphQlErrors = payload.errors?.map((error) => error.message).filter(Boolean).join("; ");
  if (graphQlErrors) return graphQlErrors;
  const trimmedBody = body.trim();
  if (trimmedBody) return `jobber_graphql_http_${status}: ${trimmedBody.slice(0, 500)}`;
  return `jobber_graphql_http_${status}`;
}

async function persistJobberSummary(database: typeof db, connectorConfigId: string, workspaceId: string, summary: Awaited<ReturnType<typeof fetchJobberSummary>>) {
  const syncedAt = new Date(summary.fetchedAt);
  const records = objectValue(summary.records);
  await Promise.all([
    upsertJobberClients(database, connectorConfigId, workspaceId, arrayValue(records.clients), syncedAt),
    upsertJobberRequests(database, connectorConfigId, workspaceId, arrayValue(records.requests), syncedAt),
    upsertJobberJobs(database, connectorConfigId, workspaceId, arrayValue(records.jobs), syncedAt),
    upsertJobberVisits(database, connectorConfigId, workspaceId, arrayValue(records.visits), syncedAt),
    upsertJobberInvoices(database, connectorConfigId, workspaceId, arrayValue(records.invoices), syncedAt),
  ]);
  const errors = objectValue(summary.errors);
  const cursors = objectValue(summary.cursors);
  await Promise.all(Object.entries(summary.sampleCounts).map(([entity]) => database.insert(jobberSyncState).values({ connectorConfigId, entity, lastCursor: stringValue(cursors[entity]) ?? null, lastError: stringValue(errors[entity]), lastSyncedAt: syncedAt, workspaceId }).onConflictDoUpdate({ target: [jobberSyncState.connectorConfigId, jobberSyncState.entity], set: { lastCursor: stringValue(cursors[entity]) ?? null, lastError: stringValue(errors[entity]) ?? null, lastSyncedAt: syncedAt, updatedAt: new Date() } })));
}

function jobberSummaryForConfig(summary: Awaited<ReturnType<typeof fetchJobberSummary>>) {
  const { records: _records, ...summaryForConfig } = summary;
  return summaryForConfig;
}

async function upsertJobberClients(database: typeof db, connectorConfigId: string, workspaceId: string, rows: Record<string, unknown>[], syncedAt: Date) {
  for (const row of rows) {
    const jobberId = stringValue(row.id);
    if (!jobberId) continue;
    const phones = arrayValue(row.phones);
    const defaultEmails = arrayValue(row.defaultEmails);
    const payload = {
      connectorConfigId,
      isCompany: textValue(row.isCompany),
      isLead: textValue(row.isLead),
      jobberCreatedAt: dateValue(row.createdAt),
      jobberId,
      jobberUpdatedAt: dateValue(row.updatedAt),
      jobberWebUri: stringValue(row.jobberWebUri),
      name: stringValue(row.name),
      primaryEmail: stringValue(defaultEmails[0]),
      primaryPhone: stringValue(objectValue(phones[0]).number),
      rawPayload: row,
      syncedAt,
      workspaceId,
    };
    await database.insert(jobberClients).values(payload).onConflictDoUpdate({ target: [jobberClients.connectorConfigId, jobberClients.jobberId], set: { ...payload, updatedAt: new Date() } });
  }
}

async function upsertJobberRequests(database: typeof db, connectorConfigId: string, workspaceId: string, rows: Record<string, unknown>[], syncedAt: Date) {
  for (const row of rows) {
    const jobberId = stringValue(row.id);
    if (!jobberId) continue;
    const client = objectValue(row.client);
    const payload = { clientJobberId: stringValue(client.id), clientName: stringValue(client.name), connectorConfigId, contactName: stringValue(row.contactName), email: stringValue(row.email), jobberCreatedAt: dateValue(row.createdAt), jobberId, jobberUpdatedAt: dateValue(row.updatedAt), jobberWebUri: stringValue(row.jobberWebUri), phone: stringValue(row.phone), rawPayload: row, requestStatus: stringValue(row.requestStatus), source: stringValue(row.source), syncedAt, title: stringValue(row.title), workspaceId };
    await database.insert(jobberRequests).values(payload).onConflictDoUpdate({ target: [jobberRequests.connectorConfigId, jobberRequests.jobberId], set: { ...payload, updatedAt: new Date() } });
  }
}

async function upsertJobberJobs(database: typeof db, connectorConfigId: string, workspaceId: string, rows: Record<string, unknown>[], syncedAt: Date) {
  for (const row of rows) {
    const jobberId = stringValue(row.id);
    if (!jobberId) continue;
    const client = objectValue(row.client);
    const payload = { clientJobberId: stringValue(client.id), clientName: stringValue(client.name), completedAt: dateValue(row.completedAt), connectorConfigId, endAt: dateValue(row.endAt), jobberCreatedAt: dateValue(row.createdAt), jobberId, jobberUpdatedAt: dateValue(row.updatedAt), jobberWebUri: stringValue(row.jobberWebUri), jobNumber: stringValue(row.jobNumber), jobStatus: stringValue(row.jobStatus), jobType: stringValue(row.jobType), rawPayload: row, startAt: dateValue(row.startAt), syncedAt, title: stringValue(row.title), total: textValue(row.total), workspaceId };
    await database.insert(jobberJobs).values(payload).onConflictDoUpdate({ target: [jobberJobs.connectorConfigId, jobberJobs.jobberId], set: { ...payload, updatedAt: new Date() } });
  }
}

async function upsertJobberVisits(database: typeof db, connectorConfigId: string, workspaceId: string, rows: Record<string, unknown>[], syncedAt: Date) {
  for (const row of rows) {
    const jobberId = stringValue(row.id);
    if (!jobberId) continue;
    const client = objectValue(row.client);
    const job = objectValue(row.job);
    const payload = { clientJobberId: stringValue(client.id), clientName: stringValue(client.name), completedAt: dateValue(row.completedAt), connectorConfigId, endAt: dateValue(row.endAt), isComplete: textValue(row.isComplete), jobJobberId: stringValue(job.id), jobNumber: stringValue(job.jobNumber), jobberCreatedAt: dateValue(row.createdAt), jobberId, jobberWebUri: stringValue(row.jobberWebUri), rawPayload: row, startAt: dateValue(row.startAt), syncedAt, title: stringValue(row.title), visitStatus: stringValue(row.visitStatus), workspaceId };
    await database.insert(jobberVisits).values(payload).onConflictDoUpdate({ target: [jobberVisits.connectorConfigId, jobberVisits.jobberId], set: { ...payload, updatedAt: new Date() } });
  }
}

async function upsertJobberInvoices(database: typeof db, connectorConfigId: string, workspaceId: string, rows: Record<string, unknown>[], syncedAt: Date) {
  for (const row of rows) {
    const jobberId = stringValue(row.id);
    if (!jobberId) continue;
    const client = objectValue(row.client);
    const payload = { clientJobberId: stringValue(client.id), clientName: stringValue(client.name), connectorConfigId, dueDate: dateValue(row.dueDate), invoiceNumber: stringValue(row.invoiceNumber), invoiceStatus: stringValue(row.invoiceStatus), issuedDate: dateValue(row.issuedDate), jobberCreatedAt: dateValue(row.createdAt), jobberId, jobberUpdatedAt: dateValue(row.updatedAt), jobberWebUri: stringValue(row.jobberWebUri), rawPayload: row, receivedDate: dateValue(row.receivedDate), subject: stringValue(row.subject), syncedAt, workspaceId };
    await database.insert(jobberInvoices).values(payload).onConflictDoUpdate({ target: [jobberInvoices.connectorConfigId, jobberInvoices.jobberId], set: { ...payload, updatedAt: new Date() } });
  }
}

function connectionNodes(value: unknown) {
  const nodes = objectValue(value).nodes;
  return Array.isArray(nodes) ? nodes.filter((item) => item && typeof item === "object") : [];
}

function arrayValue(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function textValue(value: unknown) {
  if (value === null || value === undefined) return undefined;
  return String(value);
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function dateValue(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "jobber_sync_failed";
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
