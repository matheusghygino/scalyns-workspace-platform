import { z } from "zod";
import { assistantScopes, type AssistantScope } from "@scalyns/api-contracts";

const readScopes = assistantScopes.filter((scope) => scope === "workspace.memberships.read" || scope.endsWith(".read")) as AssistantScope[];
const gatewayScopes = [...readScopes, "crm.actions.write"] as AssistantScope[];

const tenantSeed = z.object({
  code: z.string().min(2).max(80).regex(/^[a-z0-9][a-z0-9-]*$/),
  display_name: z.string().min(1).max(120),
  mcp_url: z.string().url(),
  issuer: z.string().url(),
  client_id: z.string().min(1).max(300),
  client_secret: z.string().min(32),
  allowed_scopes: z.array(z.string()).optional(),
  execution_mode: z.enum(["proxy", "direct"]).default("proxy"),
  api_base_url: z.string().url().optional(),
  api_resource_url: z.string().url().optional(),
  executor_client_id: z.string().min(1).max(300).optional(),
  executor_client_secret: z.string().min(32).optional(),
});

export interface TenantSeed {
  code: string;
  displayName: string;
  mcpUrl: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  allowedScopes: AssistantScope[];
  executionMode: "proxy" | "direct";
  apiBaseUrl?: string;
  apiResourceUrl?: string;
  executorClientId?: string;
  executorClientSecret?: string;
}

export interface GatewayConfig {
  resourceUrl: string;
  issuer: string;
  port: number;
  bindHost: string;
  databaseUrl: string;
  storageKey: string;
  chatgptClientId: string;
  chatgptClientName: string;
  chatgptRedirectUris: string[];
  allowedScopes: AssistantScope[];
  tenants: TenantSeed[];
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  requestTimeoutMs: number;
  allowLocalHttp: boolean;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function commaList(value: string | undefined): string[] {
  return value?.split(",").map((entry) => entry.trim()).filter(Boolean) ?? [];
}

function parseTenants(env: NodeJS.ProcessEnv): TenantSeed[] {
  const raw = env.GATEWAY_TENANTS_JSON?.trim();
  if (!raw) return [];
  const parsed = z.array(tenantSeed).parse(JSON.parse(raw));
  return parsed.map((tenant) => ({
    code: tenant.code,
    displayName: tenant.display_name,
    mcpUrl: tenant.mcp_url,
    issuer: tenant.issuer,
    clientId: tenant.client_id,
    clientSecret: tenant.client_secret,
    allowedScopes: (tenant.allowed_scopes ?? readScopes) as AssistantScope[],
    executionMode: tenant.execution_mode,
    apiBaseUrl: tenant.api_base_url,
    apiResourceUrl: tenant.api_resource_url,
    executorClientId: tenant.executor_client_id,
    executorClientSecret: tenant.executor_client_secret,
  }));
}

function validateScopes(scopes: readonly string[]): AssistantScope[] {
  if (!scopes.length) throw new Error("GATEWAY_ALLOWED_SCOPES must not be empty");
  for (const scope of scopes) if (!gatewayScopes.includes(scope as AssistantScope)) throw new Error(`Unsupported gateway scope: ${scope}`);
  return [...new Set(scopes)] as AssistantScope[];
}

export function loadGatewayConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const allowLocalHttp = env.NODE_ENV !== "production";
  const allowedScopes = validateScopes(commaList(env.GATEWAY_ALLOWED_SCOPES).length ? commaList(env.GATEWAY_ALLOWED_SCOPES) : readScopes);
  const tenants = parseTenants(env);
  const redirectUris = commaList(env.GATEWAY_CHATGPT_REDIRECT_URIS);
  if (!redirectUris.length) throw new Error("GATEWAY_CHATGPT_REDIRECT_URIS is required");
  const config: GatewayConfig = {
    resourceUrl: required(env, "GATEWAY_RESOURCE_URL"),
    issuer: required(env, "GATEWAY_AUTH_ISSUER"),
    port: Number(env.GATEWAY_PORT ?? "4020"),
    bindHost: env.GATEWAY_BIND_HOST ?? "127.0.0.1",
    databaseUrl: required(env, "GATEWAY_DATABASE_URL"),
    storageKey: required(env, "GATEWAY_STORAGE_KEY"),
    chatgptClientId: required(env, "GATEWAY_CHATGPT_CLIENT_ID"),
    chatgptClientName: env.GATEWAY_CHATGPT_CLIENT_NAME ?? "ChatGPT",
    chatgptRedirectUris: redirectUris,
    allowedScopes,
    tenants,
    accessTokenTtlSeconds: Number(env.GATEWAY_ACCESS_TOKEN_TTL_SECONDS ?? "900"),
    refreshTokenTtlSeconds: Number(env.GATEWAY_REFRESH_TOKEN_TTL_SECONDS ?? "2592000"),
    requestTimeoutMs: Number(env.GATEWAY_REQUEST_TIMEOUT_MS ?? "10000"),
    allowLocalHttp,
  };
  validateGatewayConfig(config);
  return config;
}

export function validateGatewayConfig(config: GatewayConfig): void {
  const issuer = new URL(config.issuer);
  if (!issuer.pathname.replace(/\/$/, "").endsWith("/oauth")) throw new Error("GATEWAY_AUTH_ISSUER must end in /oauth");
  if (config.resourceUrl === config.issuer) throw new Error("Gateway resource and issuer must differ");
  for (const value of [config.resourceUrl, config.issuer, ...config.chatgptRedirectUris, ...config.tenants.flatMap((tenant) => [tenant.mcpUrl, tenant.issuer, tenant.apiBaseUrl, tenant.apiResourceUrl].filter((value): value is string => Boolean(value)))]) {
    const url = new URL(value);
    if (url.search || url.hash || url.username || url.password) throw new Error("Invalid gateway URL configuration");
    if (url.protocol !== "https:" && !(config.allowLocalHttp && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) throw new Error("Invalid gateway URL configuration");
  }
  if (config.storageKey.length < 32) throw new Error("GATEWAY_STORAGE_KEY must have at least 32 characters");
  if (!Number.isInteger(config.accessTokenTtlSeconds) || config.accessTokenTtlSeconds < 60 || config.accessTokenTtlSeconds > 3600) throw new Error("Invalid gateway access token TTL");
  if (!Number.isInteger(config.refreshTokenTtlSeconds) || config.refreshTokenTtlSeconds < 600) throw new Error("Invalid gateway refresh token TTL");
  if (!Number.isInteger(config.requestTimeoutMs) || config.requestTimeoutMs < 1000 || config.requestTimeoutMs > 60000) throw new Error("Invalid gateway request timeout");
  validateScopes(config.allowedScopes);
  for (const tenant of config.tenants) {
    if (!new URL(tenant.issuer).pathname.replace(/\/$/, "").endsWith("/oauth")) throw new Error(`Tenant ${tenant.code} issuer must end in /oauth`);
    if (!new URL(tenant.mcpUrl).pathname.startsWith("/")) throw new Error(`Tenant ${tenant.code} MCP URL is invalid`);
    validateScopes(tenant.allowedScopes);
    if (tenant.allowedScopes.some((scope) => !config.allowedScopes.includes(scope))) throw new Error(`Tenant ${tenant.code} has a scope not enabled by the gateway`);
    if (tenant.executionMode === "direct") {
      if (!tenant.apiBaseUrl || !tenant.apiResourceUrl || !tenant.executorClientId || !tenant.executorClientSecret) throw new Error(`Tenant ${tenant.code} direct execution configuration is incomplete`);
      if (tenant.mcpUrl === tenant.apiResourceUrl) throw new Error(`Tenant ${tenant.code} MCP and API resources must differ`);
    }
  }
  if (new Set(config.tenants.map((tenant) => tenant.code)).size !== config.tenants.length) throw new Error("Duplicate gateway tenant code");
}

export { readScopes, gatewayScopes };
