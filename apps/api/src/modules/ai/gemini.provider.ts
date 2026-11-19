import { and, eq, sql } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict } from "../../shared/http/errors.js";
import { getConnectorConfig } from "../connectors/connector.service.js";

export const geminiChatModel = "gemini-3.8-flash";
export function readGeminiKey(config: Record<string, unknown>, encryptionKey?: string) {
  const values = config.gemini && typeof config.gemini === "object" ? config.gemini as Record<string, unknown> : {};
  const key = decryptSecret(typeof values.apiKey === "string" ? values.apiKey : undefined, encryptionKey);
  if (!key) throw badRequest("ai_key_required");
  return key;
}
export async function testGeminiConnector(database: typeof db, id: string, actor: { workspaceId: string; secretsEncryptionKey?: string }) {
  const connection = await getConnectorConfig(database, actor.workspaceId, id);
  if (connection.connectorKey !== "gemini") throw badRequest("ai_provider_invalid");
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiChatModel}`, { headers: { "x-goog-api-key": readGeminiKey(connection.config, actor.secretsEncryptionKey) }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error("provider_denied");
    await response.body?.cancel();
    const rows = await database.update(connectorConfigs).set({ status: "connected", enabled: !connection.pausedAt, disconnectedAt: null, credentialTestRequired: false, lastTestedAt: new Date(), lastTestError: null, version: sql`${connectorConfigs.version}+1` }).where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, connection.version))).returning({ id: connectorConfigs.id });
    if (!rows.length) throw conflict("integration_changed");
  } catch (error) {
    if (error instanceof Error && error.message === "integration_changed") throw error;
    await database.update(connectorConfigs).set({ lastTestedAt: new Date(), lastTestError: "integration_connection_test_failed", version: sql`${connectorConfigs.version}+1` }).where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, connection.version)));
    throw badRequest("integration_connection_test_failed");
  }
}
