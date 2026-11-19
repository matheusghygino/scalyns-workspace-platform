import { readCompatibleKey, requestCompatible } from "./compatible.provider.js";
import { readDeepSeekKey, requestDeepSeek } from "./deepseek.provider.js";
import { readOpenAiKey, requestOpenAi } from "./openai.provider.js";

export function reportRequestBody(provider: string, model: string, instructions: string, context: Record<string, unknown>, schema: Record<string, unknown>) {
  return provider === "openai" ? {
    model, store: false, background: false, instructions, tools: [], reasoning: { effort: "none" }, max_output_tokens: 4096,
    input: [{ role: "user", content: [{ type: "input_text", text: JSON.stringify(context) }] }],
    text: { format: { type: "json_schema", name: "communication_daily_report", strict: true, schema } },
  } : {
    model, temperature: 0, max_tokens: 4096, ...(model.startsWith("qwen/") ? {} : { response_format: { type: "json_object" } }),
    messages: [{ role: "system", content: instructions }, { role: "user", content: JSON.stringify({ ...context, outputSchema: schema }) }],
  };
}

export function requestReportJson(connection: { connectorKey: string; config: Record<string, unknown> }, body: Record<string, unknown>, encryptionKey?: string) {
  if (connection.connectorKey === "openai") return requestOpenAi(readOpenAiKey(connection.config, encryptionKey), body);
  if (connection.connectorKey === "deepseek") return requestDeepSeek(readDeepSeekKey(connection.config, encryptionKey), body);
  const provider = connection.connectorKey as "groq" | "openrouter";
  return requestCompatible(provider, readCompatibleKey(provider, connection.config, encryptionKey), body);
}
