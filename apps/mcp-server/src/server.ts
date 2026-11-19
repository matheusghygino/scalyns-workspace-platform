export type { ScalynsMcpConfig } from "./config/mcp-config.js";
export { createScalynsMcpHandler, type McpHandlerDependencies } from "./transport/http-handler.js";
export { createScalynsMcpServer } from "./transport/node-server.js";
