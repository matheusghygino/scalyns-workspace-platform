import { assistantScopes } from "@scalyns/api-contracts";

export interface ScalynsMcpConfig {
  resourceUrl: string;
  issuer: string;
  apiResourceUrl: string;
  apiBaseUrl: string;
  adapterClientId: string;
  adapterClientSecret: string;
  allowedOrigins?: string[];
  allowLocalHttp?: boolean;
  requestTimeoutMs?: number;
  allowedScopes?: string[];
}

const defaultRequestTimeoutMs = 10_000;

export function validateMcpConfig(config: ScalynsMcpConfig): void {
  const resource = new URL(config.resourceUrl);
  const issuer = new URL(config.issuer);
  const api = new URL(config.apiBaseUrl);
  const audience = new URL(config.apiResourceUrl);
  for (const url of [resource, issuer, api, audience]) {
    if (url.search || url.hash || url.username || url.password) throw new Error("Invalid MCP URL configuration");
    if (url.protocol !== "https:" && !(config.allowLocalHttp && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
      throw new Error("Invalid MCP URL configuration");
    }
  }
  if (!issuer.pathname.replace(/\/$/, "").endsWith("/oauth")) throw new Error("MCP issuer must end in /oauth");
  if (config.resourceUrl === config.apiResourceUrl) throw new Error("MCP and delegated API audiences must differ");
  if (!config.adapterClientId.trim() || config.adapterClientSecret.length < 32) throw new Error("Invalid MCP credential configuration");
  const timeout = config.requestTimeoutMs ?? defaultRequestTimeoutMs;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 60_000) throw new Error("Invalid MCP request timeout");
  if (config.allowedOrigins?.some((origin) => {
    try { return new URL(origin).origin !== origin; } catch { return true; }
  })) throw new Error("Invalid MCP allowed origin");
  if (config.allowedScopes?.some((scope) => !assistantScopes.includes(scope as typeof assistantScopes[number]))) throw new Error("Invalid MCP allowed scope");
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function optionalTimeout(env: NodeJS.ProcessEnv): number | undefined {
  const raw = env.MCP_REQUEST_TIMEOUT_MS?.trim();
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error("MCP_REQUEST_TIMEOUT_MS must be an integer");
  return value;
}

export function loadMcpConfig(env: NodeJS.ProcessEnv = process.env): ScalynsMcpConfig {
  const config: ScalynsMcpConfig = {
    resourceUrl: required(env, "MCP_RESOURCE_URL"),
    issuer: required(env, "MCP_AUTH_ISSUER"),
    apiResourceUrl: required(env, "MCP_API_RESOURCE_URL"),
    apiBaseUrl: required(env, "MCP_API_BASE_URL"),
    adapterClientId: required(env, "MCP_API_CLIENT_ID"),
    adapterClientSecret: required(env, "MCP_API_CLIENT_SECRET"),
    allowedOrigins: env.MCP_ALLOWED_ORIGINS?.split(",").map((value) => value.trim()).filter(Boolean),
    allowLocalHttp: env.NODE_ENV !== "production",
    requestTimeoutMs: optionalTimeout(env),
    allowedScopes: env.MCP_ALLOWED_SCOPES?.trim() ? env.MCP_ALLOWED_SCOPES.split(",").map((value) => value.trim()).filter(Boolean) : undefined,
  };
  validateMcpConfig(config);
  return config;
}

export { defaultRequestTimeoutMs };
