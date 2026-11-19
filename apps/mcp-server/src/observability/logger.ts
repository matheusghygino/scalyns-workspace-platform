export interface McpLogEvent {
  event: string;
  requestId?: string;
  tool?: string;
  actorId?: string;
  workspaceId?: string;
  clientId?: string;
  status?: string;
  outcome?: string;
  durationMs?: number;
  httpStatus?: number;
  rpcMethod?: string;
  protocolVersion?: string;
  contentType?: string;
  acceptsJson?: boolean;
  acceptsSse?: boolean;
  hasSessionId?: boolean;
  errorCode?: number;
}

export interface McpLogger {
  info(event: McpLogEvent): void;
  error(event: McpLogEvent): void;
}

export const consoleLogger: McpLogger = {
  info: (event) => console.info(JSON.stringify(event)),
  error: (event) => console.error(JSON.stringify(event)),
};

export const silentLogger: McpLogger = { info: () => {}, error: () => {} };
