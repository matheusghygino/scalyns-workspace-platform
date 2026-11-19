import { and, eq, sql } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";

import { readGoogleCalendarCredentials } from "../connectors/connector.service.js";
import type { CalendarEnv } from "./calendar.provider.js";
import { integrationReadWhere } from "../integrations/integration.policy.js";

export interface CalendarRunnerEnv extends CalendarEnv { googleCalendarPollMinutes?: number }

/** Redirect URI convention for every CRM installation (the API always lives behind `/api`). */
export function deriveCalendarRedirectUri(publicUrl: string | undefined, fallback: string | undefined): string | undefined {
  if (publicUrl) return `${publicUrl.replace(/\/+$/, "")}/api/calendar/oauth/callback`;
  return fallback;
}

/**
 * Workspace connector credentials (Integrations screen) take precedence over environment variables.
 * This is what makes Google Calendar configurable from the UI like the other integrations.
 */
export async function resolveCalendarEnv(database: typeof db, workspaceId: string, env: CalendarEnv & { googleCalendarPollMinutes?: number }): Promise<CalendarRunnerEnv> {
  const [row] = await database.select({ config: connectorConfigs.config, pausedAt: connectorConfigs.pausedAt, disconnectedAt: connectorConfigs.disconnectedAt, permitted: integrationReadWhere(workspaceId, "calendar.sync", sql`"connector_configs"."id"`) }).from(connectorConfigs)
    .where(and(eq(connectorConfigs.workspaceId, workspaceId), eq(connectorConfigs.connectorKey, "google_calendar")))
    .limit(1);
  const credentials = readGoogleCalendarCredentials(row?.config ?? {}, env);
  const publicUrl = credentials.publicUrl ?? env.crmPublicUrl ?? env.publicAppUrl;
  return {
    ...env,
    integrationAllowed: !row || Boolean(row.permitted && !row.pausedAt && !row.disconnectedAt),
    crmPublicUrl: publicUrl,
    googleCalendarClientId: credentials.clientId,
    googleCalendarClientSecret: credentials.clientSecret,
    googleCalendarRedirectUri: credentials.redirectUri ?? (credentials.publicUrl ? deriveCalendarRedirectUri(credentials.publicUrl, undefined) : env.googleCalendarRedirectUri),
    googleCalendarWebhookUrl: credentials.webhookUrl,
  };
}

export function isCalendarConfigured(env: CalendarRunnerEnv): boolean {
  // The encryption key is required to store refresh tokens safely; without it the provider refuses to run.
  return env.integrationAllowed !== false && Boolean(env.googleCalendarClientId && env.googleCalendarClientSecret && env.secretsEncryptionKey);
}
