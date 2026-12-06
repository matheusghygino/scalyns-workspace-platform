import { createServer } from "node:http";
import { hostHeaderValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { assistantMcpMaxRequestBodyBytes } from "@scalyns/api-contracts";
import { consoleLogger } from "../observability/logger.js";
import { logMcpTransportFailure } from "../observability/protocol.js";
import type { ScalynsMcpConfig } from "../config/mcp-config.js";
import { createScalynsMcpHandler, type McpHandlerDependencies } from "./http-handler.js";

export function createScalynsMcpServer(config: ScalynsMcpConfig, dependencies: McpHandlerDependencies = {}) {
  const logger = dependencies.logger ?? consoleLogger;
  const handler = createScalynsMcpHandler(config, dependencies);
  const nodeHandler = toNodeHandler(handler, { maxRequestBodySize: assistantMcpMaxRequestBodyBytes, onerror: () => { logMcpTransportFailure(logger); } });
  const validateHost = hostHeaderValidation([new URL(config.resourceUrl).hostname]);
  const server = createServer((request, response) => {
    if (!validateHost(request, response)) return;
    void nodeHandler(request, response);
  });
  server.requestTimeout = Math.max(15_000, (config.requestTimeoutMs ?? 10_000) + 5_000);
  server.headersTimeout = 10_000;
  return { server, close: handler.close };
}
