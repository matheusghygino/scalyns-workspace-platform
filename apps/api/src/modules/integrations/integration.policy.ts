import { and, eq, sql, type SQLWrapper } from "drizzle-orm";
import { connectorConfigs, integrationAppGrants, workspaceApps, type db } from "@scalyns/db";
import { ApiError, forbidden, notFound } from "../../shared/http/errors.js";

export function isIntegrationOperationBlocked(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && ["integration_paused", "integration_disconnected", "integration_capability_denied", "integration_credential_test_required"].includes(error.message);
}

/** Historical reads remain possible while paused/disconnected, if the read grant is retained. */
export function integrationReadWhere(workspaceId: string, capability: string, connectionColumn: SQLWrapper, appKey = "crm") {
  return sql`exists (select 1 from integration_app_grants ig
    inner join connector_configs ic on ic.id = ig.connector_config_id and ic.workspace_id = ig.workspace_id
    inner join workspace_apps ia on ia.workspace_id = ig.workspace_id and ia.app_key = ig.app_key and ia.status = 'enabled'
    where ig.workspace_id = ${workspaceId} and ig.app_key = ${appKey} and ig.enabled = true
      and ig.capabilities @> ${JSON.stringify([capability])}::jsonb and ic.id = ${connectionColumn})`;
}

export async function hasIntegrationGrant(database: typeof db, workspaceId: string, connectionId: string, capability: string, appKey = "crm"): Promise<boolean> {
  const [grant] = await database.select({ id: integrationAppGrants.id }).from(integrationAppGrants)
    .innerJoin(workspaceApps, and(eq(workspaceApps.workspaceId, integrationAppGrants.workspaceId), eq(workspaceApps.appKey, integrationAppGrants.appKey), eq(workspaceApps.status, "enabled")))
    .innerJoin(connectorConfigs, and(eq(connectorConfigs.id, integrationAppGrants.connectorConfigId), eq(connectorConfigs.workspaceId, integrationAppGrants.workspaceId)))
    .where(and(eq(integrationAppGrants.workspaceId, workspaceId), eq(integrationAppGrants.connectorConfigId, connectionId), eq(integrationAppGrants.appKey, appKey), eq(integrationAppGrants.enabled, true), sql`${integrationAppGrants.capabilities} @> ${JSON.stringify([capability])}::jsonb`)).limit(1);
  return Boolean(grant);
}

export async function assertIntegrationUse(database: typeof db, workspaceId: string, connectionId: string, capability: string, options: { historical?: boolean; appKey?: string } = {}) {
  const [connection] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.id, connectionId), eq(connectorConfigs.workspaceId, workspaceId))).limit(1);
  if (!connection) throw notFound("connector_config_not_found");
  if (!await hasIntegrationGrant(database, workspaceId, connectionId, capability, options.appKey ?? "crm")) throw forbidden("integration_capability_denied");
  if (!options.historical) {
    if (connection.disconnectedAt) throw forbidden("integration_disconnected");
    if (connection.pausedAt) throw forbidden("integration_paused");
    if (connection.credentialTestRequired) throw forbidden("integration_credential_test_required");
  }
  return connection;
}
