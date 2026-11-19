import type { AiConnectionTest } from "@scalyns/api-contracts";
import type { db } from "@scalyns/db";
import type { ApiEnv } from "../../shared/env.js";
import { badRequest } from "../../shared/http/errors.js";
import { assertIntegrationUse } from "../integrations/integration.policy.js";
import { assertAiActor, type AiActor } from "./ai.policy.js";
import { aiModel } from "./ai.validators.js";
import { readCompatibleKey, configuredCompatibleModel, compatibleModels } from "./compatible.provider.js";
import { deepSeekModel, readDeepSeekKey } from "./deepseek.provider.js";
import { readOpenAiKey } from "./openai.provider.js";

const testPrompt = "Reply with exactly this word and nothing else: SCALYNS_OK";

function statusCode(status: number) {
  if (status === 401 || status === 403) return "ai_access_denied";
  if (status === 429) return "ai_rate_limited";
  return status >= 500 ? "ai_request_uncertain" : "ai_request_rejected";
}

function usage(inputTokens = 0, outputTokens = 0, totalTokens = 0) {
  return {
    inputTokens,
    outputTokens,
    totalTokens: totalTokens || inputTokens + outputTokens,
  };
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      body: JSON.stringify(body),
      headers,
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw badRequest("ai_request_uncertain");
  }
  if (!response.ok) throw badRequest(statusCode(response.status));
  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    throw badRequest("ai_response_invalid");
  }
  return {
    data,
    requestId:
      response.headers.get("x-request-id") ??
      response.headers.get("x-groq-request-id") ??
      null,
  };
}

function openAiOutput(data: Record<string, unknown>) {
  const output = Array.isArray(data.output)
    ? (data.output as Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>)
    : [];
  return output
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((item) => item.type === "output_text")
    .map((item) => item.text ?? "")
    .join("");
}

function chatOutput(data: Record<string, unknown>) {
  const choices = Array.isArray(data.choices)
    ? (data.choices as Array<{ message?: { content?: string } }>)
    : [];
  return choices[0]?.message?.content ?? "";
}

export async function testAiInference(
  database: typeof db,
  connectionId: string,
  actor: AiActor,
  env: ApiEnv,
): Promise<AiConnectionTest> {
  await assertAiActor(database, actor, "run");
  const connection = await assertIntegrationUse(
    database,
    actor.workspaceId,
    connectionId,
    "ai.analyze",
  );
  if (!["openai", "deepseek", "groq", "openrouter"].includes(connection.connectorKey))
    throw badRequest("ai_provider_invalid");
  const startedAt = Date.now();
  try {
    if (connection.connectorKey === "openai") {
      const { data, requestId } = await post(
        "https://api.openai.com/v1/responses",
        {
          authorization: `Bearer ${readOpenAiKey(connection.config, env.secretsEncryptionKey)}`,
          "content-type": "application/json",
        },
        {
          input: [{ role: "user", content: [{ type: "input_text", text: testPrompt }] }],
          max_output_tokens: 16,
          model: aiModel,
          store: false,
          tools: [],
        },
      );
      const dataUsage = (data.usage ?? {}) as {
        input_tokens?: number;
        output_tokens?: number;
        total_tokens?: number;
      };
      return {
        latencyMs: Date.now() - startedAt,
        model: aiModel,
        ok: true,
        output: openAiOutput(data) || null,
        provider: connection.connectorKey,
        requestId,
        usage: usage(dataUsage.input_tokens, dataUsage.output_tokens, dataUsage.total_tokens),
      };
    }
    if (connection.connectorKey === "deepseek") {
      const nested = (connection.config.deepseek ?? {}) as { model?: unknown };
      const model =
        typeof nested.model === "string" && nested.model.trim()
          ? nested.model.trim()
          : deepSeekModel;
      const { data, requestId } = await post(
        "https://api.deepseek.com/chat/completions",
        {
          authorization: `Bearer ${readDeepSeekKey(connection.config, env.secretsEncryptionKey)}`,
          "content-type": "application/json",
        },
        {
          max_tokens: 16,
          messages: [{ content: testPrompt, role: "user" }],
          model,
          stream: false,
          temperature: 0,
        },
      );
      const dataUsage = (data.usage ?? {}) as {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
      return {
        latencyMs: Date.now() - startedAt,
        model,
        ok: true,
        output: chatOutput(data) || null,
        provider: connection.connectorKey,
        requestId,
        usage: usage(
          dataUsage.prompt_tokens,
          dataUsage.completion_tokens,
          dataUsage.total_tokens,
        ),
      };
    }
    const provider = connection.connectorKey as "groq" | "openrouter";
    const model = configuredCompatibleModel(provider, connection.config) || compatibleModels[provider];
    const baseUrl =
      provider === "groq"
        ? "https://api.groq.com/openai/v1"
        : "https://openrouter.ai/api/v1";
    const { data, requestId } = await post(
      `${baseUrl}/chat/completions`,
      {
        authorization: `Bearer ${readCompatibleKey(provider, connection.config, env.secretsEncryptionKey)}`,
        "content-type": "application/json",
        ...(provider === "openrouter"
          ? { "HTTP-Referer": "https://scalyns.com", "X-Title": "Scalyns CRM" }
          : {}),
      },
      {
        max_tokens: 16,
        messages: [{ content: testPrompt, role: "user" }],
        model,
        stream: false,
        temperature: 0,
      },
    );
    const dataUsage = (data.usage ?? {}) as {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
    return {
      latencyMs: Date.now() - startedAt,
      model,
      ok: true,
      output: chatOutput(data) || null,
      provider,
      requestId,
      usage: usage(dataUsage.prompt_tokens, dataUsage.completion_tokens, dataUsage.total_tokens),
    };
  } catch (error) {
    if (error instanceof Error && /^ai_/.test(error.message)) throw error;
    throw badRequest("ai_request_uncertain");
  }
}
