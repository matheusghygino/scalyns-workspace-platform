import { and, eq, sql } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { getConnectorConfig } from "../connectors/connector.service.js";
import type { IntegrationActor } from "../integrations/integration.lifecycle.js";
import { aiMaxOutputTokens, aiOutputJsonSchema } from "./ai.validators.js";
import { aiInstructions, AiProviderError } from "./openai.provider.js";
import { parseDeepSeekJson } from "./ai.report-json.js";

export const deepSeekModel = "deepseek-chat";

export function readDeepSeekKey(config: Record<string, unknown>, encryptionKey?: string): string {
  const nested = config.deepseek && typeof config.deepseek === "object" ? config.deepseek as Record<string, unknown> : {};
  const key = decryptSecret(typeof nested.apiKey === "string" ? nested.apiKey : undefined, encryptionKey);
  if (!key) throw badRequest("ai_key_required");
  return key;
}

export async function testDeepSeekConnector(database: typeof db, id: string, actor: IntegrationActor & { secretsEncryptionKey?: string }) {
  const connection = await getConnectorConfig(database, actor.workspaceId, id);
  if (connection.connectorKey !== "deepseek") throw badRequest("ai_provider_invalid");
  const key = readDeepSeekKey(connection.config, actor.secretsEncryptionKey);
  try {
    const response = await fetch("https://api.deepseek.com/models", { headers: { authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new AiProviderError("ai_access_denied");
    await database.transaction(async (tx) => {
      const [updated] = await tx.update(connectorConfigs).set({ status: "connected", enabled: connection.disconnectedAt ? true : !connection.pausedAt, disconnectedAt: null, pausedAt: connection.disconnectedAt ? null : connection.pausedAt, lastTestedAt: new Date(), lastTestError: null, credentialTestRequired: false, version: sql`${connectorConfigs.version}+1`, updatedAt: new Date() }).where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, connection.version))).returning({ id: connectorConfigs.id });
      if (!updated) throw conflict("integration_changed");
      await createAuditLog(tx as unknown as typeof db, { workspaceId: actor.workspaceId, actorMembershipId: actor.membershipId, actorUserId: actor.userId, action: "integration.test.succeeded", resourceType: "integration", resourceId: id, metadata: { provider: "deepseek", model: deepSeekModel, inference: false } });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "integration_changed") throw error;
    await database.update(connectorConfigs).set({ lastTestedAt: new Date(), lastTestError: "integration_connection_test_failed", version: sql`${connectorConfigs.version}+1`, updatedAt: new Date() }).where(and(eq(connectorConfigs.id, id), eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.version, connection.version)));
    throw badRequest("integration_connection_test_failed");
  }
}

export function deepSeekBody(context: Record<string, unknown>, model = deepSeekModel) {
  return { model, temperature: 0, max_tokens: aiMaxOutputTokens, response_format: { type: "json_object" }, messages: [{ role: "system", content: aiInstructions }, { role: "user", content: JSON.stringify({ ...context, outputSchema: aiOutputJsonSchema }) }] };
}


export async function requestDeepSeek(key: string, body: Record<string, unknown>) {
  let response: Response;
  try { response = await fetch("https://api.deepseek.com/chat/completions", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(60_000) }); }
  catch { throw new AiProviderError("ai_request_uncertain", false, true); }
  if (!response.ok) throw new AiProviderError(response.status === 404 ? "ai_model_unavailable" : response.status === 429 ? "ai_rate_limited" : response.status >= 500 ? "ai_request_uncertain" : "ai_request_rejected", response.status === 429, response.status >= 500);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
  const text = data.choices?.[0]?.message?.content;
  const result = parseDeepSeekJson(text);
  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;
  return { result, usage: data.usage ? { inputTokens, cachedInputTokens: 0, outputTokens, totalTokens: data.usage.total_tokens ?? inputTokens + outputTokens } : null, providerRequestId: null, errorCode: result === null ? "ai_response_invalid" : null };
}

