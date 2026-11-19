import type { McpLogEvent, McpLogger } from "./logger.js";

const knownMethods = new Set(["initialize", "notifications/initialized", "tools/list", "tools/call", "ping"]);

export async function logMcpProtocolFailure(logger: McpLogger, request: Request, response: Response): Promise<void> {
  const requestDetails = await describeRequest(request);
  const errorCode = await readJsonRpcErrorCode(response);
  logger.error({
    event: "mcp.protocol_error",
    outcome: "error",
    status: `http_${response.status}`,
    httpStatus: response.status,
    ...requestDetails,
    ...(errorCode === undefined ? {} : { errorCode }),
  });
}

export function logMcpTransportFailure(logger: McpLogger): void {
  logger.error({ event: "mcp.transport_error", outcome: "error" });
}

async function describeRequest(request: Request): Promise<Pick<McpLogEvent, "rpcMethod" | "protocolVersion" | "contentType" | "acceptsJson" | "acceptsSse" | "hasSessionId">> {
  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "missing";
  const version = request.headers.get("mcp-protocol-version");
  return {
    rpcMethod: await readRpcMethod(request, contentType),
    protocolVersion: version && /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : version ? "invalid" : "missing",
    contentType: contentType === "application/json" ? contentType : contentType === "missing" ? contentType : "other",
    acceptsJson: accepts(accept, "application/json"),
    acceptsSse: accepts(accept, "text/event-stream"),
    hasSessionId: Boolean(request.headers.get("mcp-session-id")),
  };
}

async function readRpcMethod(request: Request, contentType: string): Promise<string> {
  if (request.method !== "POST" || contentType !== "application/json") return "not_applicable";
  try {
    const value = await request.clone().json() as { method?: unknown };
    if (typeof value.method !== "string") return "invalid";
    return knownMethods.has(value.method) ? value.method : "other";
  } catch {
    return "invalid";
  }
}

async function readJsonRpcErrorCode(response: Response): Promise<number | undefined> {
  if (!response.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return undefined;
  try {
    const value = await response.clone().json() as { error?: { code?: unknown } };
    return typeof value.error?.code === "number" && Number.isSafeInteger(value.error.code) ? value.error.code : undefined;
  } catch {
    return undefined;
  }
}

function accepts(value: string, mediaType: string): boolean {
  return value.split(",").some((entry) => entry.trim().split(";", 1)[0] === mediaType);
}
