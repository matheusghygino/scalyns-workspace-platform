import { assistantMcpCommandScopes, assistantResultSchema, requiredAssistantScopes, type AssistantMcpCommandName, type AssistantQueryResult, type AssistantToolName } from "@scalyns/api-contracts";
import type { ScalynsMcpConfig } from "../config/mcp-config.js";
import type { McpAuthInfo, McpExecutionContext } from "../context/mcp-context.js";
import { exchangeAccessToken } from "../auth/token-exchange.js";
import { combineSignals, boundedJson } from "../security/http.js";
import { RemoteApiError, remoteErrorFromResponse } from "../security/remote-errors.js";
import type { FetchLike } from "../auth/introspection.js";

export interface WorkspaceApiAdapter {
  query(name: AssistantToolName, input: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal?: AbortSignal): Promise<AssistantQueryResult>;
  command(name: AssistantMcpCommandName, input: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal?: AbortSignal): Promise<AssistantQueryResult>;
}

export class HttpWorkspaceApiAdapter implements WorkspaceApiAdapter {
  constructor(private readonly config: ScalynsMcpConfig, private readonly fetchImpl: FetchLike = fetch) {}

  async query(name: AssistantToolName, input: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal?: AbortSignal) {
    return this.call("query", "assistant-query", name, requiredAssistantScopes(name, input), input, auth, context, signal, true);
  }

  async command(name: AssistantMcpCommandName, input: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal?: AbortSignal) {
    return this.call("command", "assistant-command", name, assistantMcpCommandScopes(name), input, auth, context, signal, false);
  }

  private async call(kind: "query" | "command", endpoint: string, name: string, scopes: readonly string[], input: unknown, auth: McpAuthInfo, context: McpExecutionContext, signal: AbortSignal | undefined, canRetry: boolean): Promise<AssistantQueryResult> {
    const run = async () => {
      const delegated = await exchangeAccessToken(this.config, auth, scopes, this.fetchImpl, signal);
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.config.apiBaseUrl.replace(/\/$/, "")}/${endpoint}/${encodeURIComponent(name)}`, {
          method: "POST",
          headers: { authorization: `Bearer ${delegated}`, "content-type": "application/json", "x-request-id": context.correlationId },
          body: JSON.stringify(input),
          redirect: "error",
          signal: combineSignals(signal, this.config.requestTimeoutMs ?? 10_000),
        });
      } catch (error) {
        if (isCancellation(error)) throw new RemoteApiError(408, "request_timeout");
        throw new RemoteApiError(503, kind === "command" ? "write_unavailable" : "query_unavailable");
      }
      if (!response.ok) throw await remoteErrorFromResponse(response, kind);
      try {
        return assistantResultSchema.parse(await boundedJson(response));
      } catch {
        throw new RemoteApiError(503, kind === "command" ? "write_unavailable" : "query_unavailable");
      }
    };
    try {
      return await run();
    } catch (error) {
      const normalized = normalizeError(error, kind);
      if (!canRetry || !isRetryable(normalized)) throw normalized;
      return run().catch((retryError) => { throw normalizeError(retryError, kind); });
    }
  }
}

function normalizeError(error: unknown, kind: "query" | "command"): RemoteApiError {
  if (error instanceof RemoteApiError) return error;
  if (isCancellation(error)) return new RemoteApiError(408, "request_timeout");
  return new RemoteApiError(503, kind === "command" ? "write_unavailable" : "query_unavailable");
}

function isRetryable(error: RemoteApiError): boolean {
  return [502, 503, 504].includes(error.status);
}

function isCancellation(error: unknown): boolean {
  return error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name);
}
