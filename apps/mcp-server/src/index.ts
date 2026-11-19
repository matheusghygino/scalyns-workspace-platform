import { createScalynsMcpServer } from "./server.js";
import { loadMcpConfig } from "./config/mcp-config.js";

const config = loadMcpConfig(process.env);
const { server, close } = createScalynsMcpServer(config);
server.listen(Number(process.env.MCP_PORT ?? 4010), process.env.MCP_BIND_HOST ?? "127.0.0.1", () => console.info("[mcp] listening"));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { server.close(() => { void close().finally(() => process.exit(0)); }); });
