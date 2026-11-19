import { and, eq, sql } from "drizzle-orm";
import {
  connectorConfigs,
  integrationAppGrants,
  integrationOauthStates,
  oauthTokens,
  workspaceApps,
  type db,
} from "@scalyns/db";
import { badRequest, conflict, notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { consumerCapabilities } from "./integration.catalog.js";
import { removeIntegrationSecrets } from "./integration.credentials.js";

export type IntegrationActor = { workspaceId: string; membershipId?: string; userId?: string };

export async function changeIntegrationLifecycle(
  database: typeof db,
  id: string,
  action: "pause" | "resume" | "disconnect",
  actor: IntegrationActor,
  expectedVersion?: number,
) {
  return database.transaction(async (tx) => {
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId)))
      .for("update");
    if (!connection) throw notFound("connector_config_not_found");
    if (expectedVersion !== undefined && connection.version !== expectedVersion)
      throw conflict("integration_changed");
    if (action === "resume" && connection.disconnectedAt)
      throw badRequest("integration_reconnect_required");
    const now = new Date();
    const [updated] = await tx
      .update(connectorConfigs)
      .set({
        pausedAt: action === "resume" ? null : now,
        enabled: action === "resume",
        ...(action === "disconnect"
          ? {
              config: removeIntegrationSecrets(connection.config),
              disconnectedAt: now,
              status: "disconnected",
              lastTestedAt: null,
              lastTestError: null,
              credentialTestRequired: ["quo", "openai", "deepseek", "groq", "openrouter"].includes(
                connection.connectorKey,
              ),
            }
          : {}),
        version: sql`${connectorConfigs.version} + 1`,
        updatedAt: now,
      })
      .where(eq(connectorConfigs.id, id))
      .returning();
    // In-flight OAuth must not reactivate a connection after an administrative decision.
    await tx.delete(integrationOauthStates).where(eq(integrationOauthStates.connectorConfigId, id));
    if (action === "disconnect")
      await tx
        .delete(oauthTokens)
        .where(
          and(
            eq(oauthTokens.connectorConfigId, id),
            eq(oauthTokens.workspaceId, actor.workspaceId),
          ),
        );
    await createAuditLog(tx as unknown as typeof db, {
      action: `integration.${action}`,
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      resourceId: id,
      resourceType: "integration",
      workspaceId: actor.workspaceId,
      metadata: {
        provider: connection.connectorKey,
        localCredentialRemoval: action === "disconnect",
        remoteRevocation: false,
      },
    });
    return updated!;
  });
}

export async function setIntegrationGrant(
  database: typeof db,
  id: string,
  input: { appKey: string; enabled: boolean; capabilities: string[]; expectedVersion: number },
  actor: IntegrationActor,
) {
  return database.transaction(async (tx) => {
    const [connection] = await tx
      .select()
      .from(connectorConfigs)
      .where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId)))
      .for("update");
    if (!connection) throw notFound("connector_config_not_found");
    if (connection.version !== input.expectedVersion) throw conflict("integration_changed");
    const allowed = consumerCapabilities(connection.connectorKey, input.appKey);
    if (!allowed.length) throw badRequest("integration_consumer_unavailable");
    if (input.capabilities.some((capability) => !allowed.includes(capability)))
      throw badRequest("integration_capability_unavailable");
    if (input.enabled) {
      const [app] = await tx
        .select({ id: workspaceApps.id })
        .from(workspaceApps)
        .where(
          and(
            eq(workspaceApps.workspaceId, actor.workspaceId),
            eq(workspaceApps.appKey, input.appKey),
            eq(workspaceApps.status, "enabled"),
          ),
        );
      if (!app) throw badRequest("integration_app_disabled");
    }
    const capabilities = [...new Set(input.capabilities)].sort();
    const now = new Date();
    await tx
      .insert(integrationAppGrants)
      .values({
        connectorConfigId: id,
        workspaceId: actor.workspaceId,
        appKey: input.appKey,
        capabilities,
        enabled: input.enabled,
        updatedByMembershipId: actor.membershipId,
      })
      .onConflictDoUpdate({
        target: [integrationAppGrants.connectorConfigId, integrationAppGrants.appKey],
        set: {
          capabilities,
          enabled: input.enabled,
          updatedByMembershipId: actor.membershipId,
          updatedAt: now,
        },
      });
    await tx
      .update(connectorConfigs)
      .set({ version: sql`${connectorConfigs.version} + 1`, updatedAt: now })
      .where(eq(connectorConfigs.id, id));
    await createAuditLog(tx as unknown as typeof db, {
      action: "integration.grant.updated",
      actorMembershipId: actor.membershipId,
      actorUserId: actor.userId,
      workspaceId: actor.workspaceId,
      resourceType: "integration",
      resourceId: id,
      metadata: { appKey: input.appKey, capabilities, enabled: input.enabled },
    });
  });
}
