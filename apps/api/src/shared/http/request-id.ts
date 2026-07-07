import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export function ensureRequestId(request: IncomingMessage, response: ServerResponse): string {
  const requestId = randomUUID();

  response.setHeader("x-request-id", requestId);

  return requestId;
}
