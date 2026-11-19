import type { AssistantScope } from "@scalyns/api-contracts";
import type { TenantRecord } from "../store/types.js";

export type FetchLike = typeof fetch;

export interface TenantToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scopes: AssistantScope[];
}

export function tenantAuthorizationUrl(input: {
  tenant: TenantRecord;
  redirectUri: string;
  scopes: readonly AssistantScope[];
  resource: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(`${input.tenant.issuer.replace(/\/$/, "")}/authorize`);
  url.search = new URLSearchParams({
    client_id: input.tenant.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: input.scopes.join(" "),
    resource: input.resource,
    state: input.state,
    code_challenge_method: "S256",
    code_challenge: input.codeChallenge,
  }).toString();
  return url.toString();
}

export async function exchangeTenantCode(input: {
  tenant: TenantRecord;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  resource: string;
  fetchImpl?: FetchLike;
}): Promise<TenantToken> {
  return requestTenantToken(input.tenant, input.clientSecret, {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
    resource: input.resource,
  }, input.fetchImpl);
}

export async function refreshTenantToken(input: {
  tenant: TenantRecord;
  clientSecret: string;
  refreshToken: string;
  resource: string;
  fetchImpl?: FetchLike;
}): Promise<TenantToken> {
  return requestTenantToken(input.tenant, input.clientSecret, {
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    resource: input.resource,
  }, input.fetchImpl);
}

async function requestTenantToken(tenant: TenantRecord, clientSecret: string, params: Record<string, string>, fetchImpl: FetchLike = fetch): Promise<TenantToken> {
  const response = await fetchImpl(`${tenant.issuer.replace(/\/$/, "")}/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${tenant.clientId}:${clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`tenant_token_${response.status}`);
  const body = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown } | null;
  if (!body || typeof body.access_token !== "string" || body.access_token.length < 20 || body.access_token.length > 4096) throw new Error("tenant_token_invalid");
  const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 300;
  const scopes = typeof body.scope === "string" ? body.scope.split(" ").filter(Boolean) as AssistantScope[] : [];
  return { accessToken: body.access_token, refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : null, expiresAt: new Date(Date.now() + expiresIn * 1000), scopes };
}
