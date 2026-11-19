import { and, eq, sql } from "drizzle-orm";
import { connectorConfigs, type db } from "@scalyns/db";
import { decryptSecret } from "../../shared/crypto/secrets.js";
import { badRequest, conflict } from "../../shared/http/errors.js";
import { getConnectorConfig } from "../connectors/connector.service.js";
import type { IntegrationActor } from "../integrations/integration.lifecycle.js";
import { aiMaxOutputTokens, aiOutputJsonSchema } from "./ai.validators.js";
import { aiInstructions, AiProviderError } from "./openai.provider.js";

export const compatibleModels = {
  groq: "openai/gpt-oss-20b",
  openrouter: "openai/gpt-oss-20b:free",
} as const;

type CompatibleProvider = keyof typeof compatibleModels;

const providerConfig = {
  groq: { namespace: "groq", baseUrl: "https://api.groq.com/openai/v1" },
  openrouter: { namespace: "openrouter", baseUrl: "https://openrouter.ai/api/v1" },
} as const;

export function readCompatibleKey(
  provider: CompatibleProvider,
  config: Record<string, unknown>,
  encryptionKey?: string,
) {
  const nested = config[providerConfig[provider].namespace];
  const values = nested && typeof nested === "object" ? (nested as Record<string, unknown>) : {};
  const key = decryptSecret(
    typeof values.apiKey === "string" ? values.apiKey : undefined,
    encryptionKey,
  );
  if (!key) throw badRequest("ai_key_required");
  return key;
}

export function configuredCompatibleModel(
  provider: CompatibleProvider,
  config: Record<string, unknown>,
) {
  const nested = config[providerConfig[provider].namespace];
  const values = nested && typeof nested === "object" ? (nested as Record<string, unknown>) : {};
  return typeof values.model === "string" && values.model.trim()
    ? values.model.trim()
    : compatibleModels[provider];
}

export async function testCompatibleConnector(
  database: typeof db,
  id: string,
  provider: CompatibleProvider,
  actor: IntegrationActor & { secretsEncryptionKey?: string },
) {
  const connection = await getConnectorConfig(database, actor.workspaceId, id);
  if (connection.connectorKey !== provider) throw badRequest("ai_provider_invalid");
  const key = readCompatibleKey(provider, connection.config, actor.secretsEncryptionKey);
  try {
    const response = await fetch(`${providerConfig[provider].baseUrl}/models`, {
      headers: { authorization: `Bearer ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok)
      throw new AiProviderError(
        response.status === 401 || response.status === 403
          ? "ai_access_denied"
          : "ai_provider_test_failed",
      );
    await database.transaction(async (tx) => {
      const [updated] = await tx
        .update(connectorConfigs)
        .set({
          status: "connected",
          enabled: connection.disconnectedAt ? true : !connection.pausedAt,
          disconnectedAt: null,
          pausedAt: connection.disconnectedAt ? null : connection.pausedAt,
          lastTestedAt: new Date(),
          lastTestError: null,
          credentialTestRequired: false,
          version: sql`${connectorConfigs.version}+1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(connectorConfigs.id, id),
            eq(connectorConfigs.workspaceId, actor.workspaceId),
            eq(connectorConfigs.version, connection.version),
          ),
        )
        .returning({ id: connectorConfigs.id });
      if (!updated) throw conflict("integration_changed");
    });
  } catch (error) {
    if (error instanceof Error && error.message === "integration_changed") throw error;
    await database
      .update(connectorConfigs)
      .set({
        lastTestedAt: new Date(),
        lastTestError: "integration_connection_test_failed",
        version: sql`${connectorConfigs.version}+1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(connectorConfigs.id, id),
          eq(connectorConfigs.workspaceId, actor.workspaceId),
          eq(connectorConfigs.version, connection.version),
        ),
      );
    throw badRequest("integration_connection_test_failed");
  }
}

export function compatibleBody(context: Record<string, unknown>, model: string) {
  return {
    model,
    temperature: 0,
    max_tokens: aiMaxOutputTokens,
    ...(model.startsWith("qwen/") ? {} : { response_format: { type: "json_object" } }),
    messages: [
      {
        role: "system",
        content: aiInstructions,
      },
      { role: "user", content: JSON.stringify({ ...context, outputSchema: aiOutputJsonSchema }) },
    ],
  };
}

export async function requestCompatible(
  provider: CompatibleProvider,
  key: string,
  body: Record<string, unknown>,
) {
  let response: Response;
  try {
    response = await fetch(`${providerConfig[provider].baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...(provider === "openrouter"
          ? { "HTTP-Referer": "https://scalyns.com", "X-Title": "Scalyns CRM" }
          : {}),
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new AiProviderError("ai_request_uncertain", false, true);
  }
  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");
    const retryAfterMs =
      retryAfter && /^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : 0;
    throw new AiProviderError(
      response.status === 401 || response.status === 403
        ? "ai_access_denied"
        : response.status === 404
          ? "ai_model_unavailable"
          : response.status === 429
            ? "ai_rate_limited"
            : response.status >= 500
              ? "ai_request_uncertain"
              : "ai_request_rejected",
      response.status === 429,
      response.status >= 500,
      retryAfterMs,
    );
  }
  const requestId =
    response.headers.get("x-request-id") ?? response.headers.get("x-groq-request-id");
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content;
  let result: unknown = null;
  try {
    if (text) result = JSON.parse(text);
  } catch {
    /* The caller validates provider output. */
  }
  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;
  return {
    result,
    usage: data.usage ? {
      inputTokens,
      cachedInputTokens: 0,
      outputTokens,
      totalTokens: data.usage?.total_tokens ?? inputTokens + outputTokens,
    } : null,
    providerRequestId: requestId,
    errorCode: result === null ? "ai_response_invalid" : null,
  };
}
