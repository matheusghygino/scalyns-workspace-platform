import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import type { GatewayConfig } from "./config.js";
import { createGatewayHandler, type GatewayDependencies } from "./gateway.js";
import type { GatewayStore } from "./store/types.js";

export function createGatewayServer(config: GatewayConfig, store: GatewayStore, dependencies: GatewayDependencies = {}) {
  const handler = createGatewayHandler(config, store, dependencies);
  const nodeHandler = toNodeHandler(handler, { maxRequestBodySize: 65_536, onerror: () => undefined });
  const server = createServer((request, response) => {
    void nodeHandler(request, response);
  });
  server.requestTimeout = Math.max(15_000, config.requestTimeoutMs + 5_000);
  server.headersTimeout = 10_000;
  return { server, close: async () => { await handler.close(); await store.close?.(); } };
}
