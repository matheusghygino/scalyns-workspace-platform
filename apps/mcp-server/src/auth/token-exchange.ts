import type { ScalynsMcpConfig } from "../config/mcp-config.js";
import type { McpAuthInfo } from "../context/mcp-context.js";
import { basicAuthorization, boundedJson, combineSignals } from "../security/http.js";
import { RemoteApiError } from "../security/remote-errors.js";
import type { FetchLike } from "./introspection.js";

const exchangeType = "urn:ietf:params:oauth:grant-type:token-exchange";
const accessTokenType = "urn:ietf:params:oauth:token-type:access_token";

export async function exchangeAccessToken(config: ScalynsMcpConfig, auth: McpAuthInfo, scopes: readonly string[], fetchImpl: FetchLike = fetch, signal?: AbortSignal): Promise<string> {
  if (!scopes.length) throw new RemoteApiError(403, "permission_denied");
  let response: Response;
  try {
    response = await fetchImpl(`${config.issuer}/token`, {
      method: "POST",
      headers: { authorization: basicAuthorization(config.adapterClientId, config.adapterClientSecret), "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: exchangeType,
        subject_token: auth.token,
        subject_token_type: accessTokenType,
        requested_token_type: accessTokenType,
        resource: config.apiResourceUrl,
        scope: scopes.join(" "),
      }),
      redirect: "error",
      signal: combineSignals(signal, config.requestTimeoutMs ?? 10_000),
    });
  } catch {
    throw new RemoteApiError(503, "authorization_unavailable");
  }
  if (!response.ok) throw new RemoteApiError(response.status === 400 ? 401 : response.status, "authorization_failed");
  const delegation = await boundedJson(response).catch(() => null) as { access_token?: unknown; token_type?: unknown } | null;
  if (!delegation || typeof delegation.access_token !== "string" || delegation.token_type !== "Bearer") throw new RemoteApiError(503, "authorization_unavailable");
  return delegation.access_token;
}
