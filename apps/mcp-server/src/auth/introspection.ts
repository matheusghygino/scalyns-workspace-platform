import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { assistantScopes } from "@scalyns/api-contracts";
import type { ScalynsMcpConfig } from "../config/mcp-config.js";
import type { McpAuthInfo } from "../context/mcp-context.js";
import { basicAuthorization, boundedJson } from "../security/http.js";

export type FetchLike = typeof fetch;

export function createAccessTokenVerifier(config: ScalynsMcpConfig, fetchImpl: FetchLike = fetch) {
  const authorization = basicAuthorization(config.adapterClientId, config.adapterClientSecret);
  return async function verifyAccessToken(token: string): Promise<McpAuthInfo> {
    if (token.length < 20 || token.length > 4096) throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token");
    let response: Response;
    try {
      response = await fetchImpl(`${config.issuer}/introspect`, {
        method: "POST",
        headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        redirect: "error",
        signal: AbortSignal.timeout(Math.min(config.requestTimeoutMs ?? 10_000, 5_000)),
      });
    } catch {
      throw new Error("authorization_unavailable");
    }
    if (!response.ok) throw new Error("authorization_unavailable");
    const value = await boundedJson(response).catch(() => null) as Record<string, unknown> | null;
    if (!value || value.active !== true || value.iss !== config.issuer || value.aud !== config.resourceUrl || typeof value.exp !== "number" || value.exp <= Date.now() / 1000 || typeof value.client_id !== "string" || typeof value.sub !== "string" || typeof value.scope !== "string") {
      throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid or revoked access token");
    }
    const workspaceId = optionalString(value.workspace_id);
    const membershipId = optionalString(value.membership_id);
    const grantId = optionalString(value.grant_id);
    return {
      token,
      clientId: value.client_id,
      scopes: value.scope.split(" ").filter((scope) => assistantScopes.includes(scope as typeof assistantScopes[number])),
      expiresAt: value.exp,
      resource: new URL(config.resourceUrl),
      actorId: value.sub,
      workspaceId,
      membershipId,
      grantId,
    };
  };
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > 200) throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token claims");
  return value;
}
