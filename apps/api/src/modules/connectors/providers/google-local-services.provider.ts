import type { db } from "@scalyns/db";
import { oauthTokens } from "@scalyns/db";
import { and, desc, eq } from "drizzle-orm";

import { badRequest } from "../../../shared/http/errors.js";
import { assertIntegrationUse } from "../../integrations/integration.policy.js";
import { readIntegrationToken } from "../../integrations/integration.credentials.js";
import { encryptSecret } from "../../../shared/crypto/secrets.js";

export interface GlsLead {
  leadId: string;
  accountId?: string;
  createTime?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  leadStatus?: string;
  serviceType?: string;
  chargeStatus?: string;
}

export async function fetchGoogleLocalServicesLeads(database: typeof db, input: {
  connectorConfigId: string;
  workspaceId: string;
  startDate: string;
  endDate: string;
  pageSize?: number;
  pageToken?: string;
  managerId: string;
  googleClientId?: string;
  googleClientSecret?: string;
  secretsEncryptionKey?: string;
}): Promise<{ leads: GlsLead[]; nextPageToken?: string }> {
  await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "local_services.read");
  const token = await database
    .select()
    .from(oauthTokens)
    .where(and(eq(oauthTokens.workspaceId, input.workspaceId), eq(oauthTokens.provider, "google"), eq(oauthTokens.connectorConfigId, input.connectorConfigId)))
    .orderBy(desc(oauthTokens.createdAt))
    .limit(1);

  if (!token[0]) throw badRequest("google_oauth_token_not_found");
  if (!token[0].accessToken) throw badRequest("google_oauth_token_expired");

  const accessToken = readIntegrationToken(token[0].accessToken, input.secretsEncryptionKey);
  const managerId = input.managerId.replace(/-/g, "");
  if (!/^\d{6,20}$/.test(managerId)) throw badRequest("google_local_services_manager_required");
  const url = new URL("https://localservices.googleapis.com/v1/detailedLeadReports:search");
  url.searchParams.set("query", `manager_customer_id:${managerId}`);
  url.searchParams.set("pageSize", String(input.pageSize ?? 100));
  if (input.pageToken) url.searchParams.set("pageToken", input.pageToken);
  for (const [name, date] of [["startDate", input.startDate], ["endDate", input.endDate]]) {
    const [year, month, day] = date!.split("-");
    url.searchParams.set(`${name}.year`, String(Number(year)));
    url.searchParams.set(`${name}.month`, String(Number(month)));
    url.searchParams.set(`${name}.day`, String(Number(day)));
  }

  let response = await requestLocalServices(accessToken, url);
  if (response.status === 401 && token[0].refreshToken) {
    const refreshed = await refreshGoogleToken(readIntegrationToken(token[0].refreshToken, input.secretsEncryptionKey), input.googleClientId, input.googleClientSecret);
    if (refreshed.accessToken) {
      await database.update(oauthTokens).set({ accessToken: encryptSecret(refreshed.accessToken, input.secretsEncryptionKey)!, expiresAt: refreshed.expiresAt ? new Date(refreshed.expiresAt) : undefined, updatedAt: new Date() }).where(eq(oauthTokens.id, token[0].id));
      await assertIntegrationUse(database, input.workspaceId, input.connectorConfigId, "local_services.read");
      response = await requestLocalServices(refreshed.accessToken, url);
    }
  }
  if (!response.ok) throw badRequest(`google_local_services_api_error: ${response.status}`);
  const data = await response.json() as Record<string, unknown>;
  if (!data || typeof data !== "object" || (data.detailedLeadReports !== undefined && !Array.isArray(data.detailedLeadReports))) throw badRequest("google_local_services_response_invalid");
  return parseGoogleLocalServicesResponse(data);
}

async function requestLocalServices(accessToken: string, url: URL) {
  return fetch(url, {
    method: "GET",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(30_000), redirect: "error",
  });
}

/** Tolerant parser for the Local Services partner lead report shape, including future response variants. */
export function parseGoogleLocalServicesResponse(data: unknown): { leads: GlsLead[]; nextPageToken?: string } {
  const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  const stringValue = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;

  const root = object(data);
  const reports = array(root.detailedLeadReports).length ? array(root.detailedLeadReports) : array(root.leadReports).length ? array(root.leadReports) : array(root.leads);
  const leads = reports.flatMap((item): GlsLead[] => {
    const row = object(item);
    const contact = object(row.bookingLead ?? row.messageLead ?? row.phoneLead ?? row.contact);
    const leadId = stringValue(row.googleAdsLeadId) ?? stringValue(row.leadId) ?? stringValue(row.id);
    if (!leadId) return [];
    const meta = object(row.metadata);
    return [{
      leadId,
      ...(stringValue(row.accountId) ? { accountId: stringValue(row.accountId) } : {}),
      createTime: stringValue(row.leadCreationTimestamp) ?? stringValue(row.createTime) ?? stringValue(meta.createTime),
      contactName: stringValue(contact.customerName) ?? stringValue(contact.name) ?? stringValue(row.contactName),
      contactPhone: stringValue(contact.consumerPhoneNumber) ?? stringValue(contact.phoneNumber) ?? stringValue(row.contactPhone),
      contactEmail: stringValue(contact.consumerEmail) ?? stringValue(contact.email) ?? stringValue(row.contactEmail),
      leadStatus: stringValue(row.leadStatus) ?? stringValue(row.status),
      serviceType: stringValue(contact.jobType) ?? stringValue(row.leadCategory) ?? stringValue(row.serviceType) ?? stringValue(object(row.service).type),
      chargeStatus: stringValue(row.chargeStatus),
    }];
  });
  return { leads, nextPageToken: stringValue(root.nextPageToken) };
}

async function refreshGoogleToken(refreshToken: string, clientId?: string, clientSecret?: string) {
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId ?? process.env.GOOGLE_CLIENT_ID ?? "",
        client_secret: clientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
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
