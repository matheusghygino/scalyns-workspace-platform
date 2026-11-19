import type { AuthInfo } from "@modelcontextprotocol/server";

/** AuthInfo plus non-secret tenant metadata returned by the API introspection endpoint. */
export interface McpAuthInfo extends AuthInfo {
  actorId: string;
  workspaceId?: string;
  membershipId?: string;
  grantId?: string;
}

/** Context handed to tools. Never accept workspace or tenant from model arguments. */
export interface McpExecutionContext {
  actorId: string;
  clientId: string;
  scopes: string[];
  correlationId: string;
  workspaceId?: string;
  membershipId?: string;
  grantId?: string;
}

export function createExecutionContext(auth: McpAuthInfo, correlationId: string): McpExecutionContext {
  return {
    actorId: auth.actorId,
    clientId: auth.clientId,
    scopes: [...auth.scopes],
    correlationId,
    workspaceId: auth.workspaceId,
    membershipId: auth.membershipId,
    grantId: auth.grantId,
  };
}
