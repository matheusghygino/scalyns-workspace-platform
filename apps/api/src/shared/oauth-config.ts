import { z } from "zod";

const client = z.object({ client_id: z.string().min(1).max(300), client_name: z.string().min(1).max(100), redirect_uris: z.array(z.string().url()).min(1).max(10), token_endpoint_auth_method: z.enum(["none", "client_secret_basic", "client_secret_post"]).default("none"), client_secret: z.string().min(32).optional() }).strict();
const executorClient = z.object({ client_id: z.string().min(1).max(300), client_secret: z.string().min(32) }).strict();
export interface McpOAuthConfig {
  issuer: string; resource: string; apiResource: string; consentUrl: string; storageKey: string;
  jwks: { keys: Array<Record<string, unknown>> }; clients: Array<z.infer<typeof client>>; executorClients: Array<z.infer<typeof executorClient>>;
  adapterClientId: string; adapterClientSecret: string; accessTtl: number; refreshTtl: number;
}
export function loadMcpOAuthConfig(env: NodeJS.ProcessEnv): McpOAuthConfig | undefined {
  if (env.MCP_ENABLED !== "true") return undefined;
  const values = z.object({
    MCP_AUTH_ISSUER: z.string().url(), MCP_RESOURCE_URL: z.string().url(), MCP_API_RESOURCE_URL: z.string().url(),
    MCP_CONSENT_URL: z.string().url().optional(), WORKSPACE_PUBLIC_URL: z.string().url().optional(), MCP_OAUTH_STORAGE_KEY: z.string().min(32),
    MCP_API_CLIENT_ID: z.string().min(1).max(300), MCP_API_CLIENT_SECRET: z.string().min(32),
    MCP_OAUTH_SIGNING_JWKS: z.string(), MCP_OAUTH_CLIENTS_JSON: z.string().default("[]"), MCP_EXECUTOR_CLIENTS_JSON: z.string().default("[]"),
    MCP_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(600),
    MCP_REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(600).max(30 * 86400).default(30 * 86400),
  }).parse(env);
  const clients = z.array(client).max(30).parse(JSON.parse(values.MCP_OAUTH_CLIENTS_JSON));
  const executorClients = z.array(executorClient).max(10).parse(JSON.parse(values.MCP_EXECUTOR_CLIENTS_JSON));
  const jwks = z.object({ keys: z.array(z.record(z.unknown())).min(1) }).parse(JSON.parse(values.MCP_OAUTH_SIGNING_JWKS));
  const consentUrl = values.MCP_CONSENT_URL ?? values.WORKSPACE_PUBLIC_URL;
  if (!consentUrl) throw new Error("MCP_CONSENT_URL or WORKSPACE_PUBLIC_URL is required");
  const urls = [values.MCP_AUTH_ISSUER, values.MCP_RESOURCE_URL, values.MCP_API_RESOURCE_URL, consentUrl, ...clients.flatMap((value) => value.redirect_uris)];
  for (const value of urls) {
    const url = new URL(value);
    if (url.hash || url.username || url.password || url.search || (url.protocol !== "https:" && !(env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) throw new Error("Invalid MCP URL configuration");
  }
  if (!values.MCP_AUTH_ISSUER.endsWith("/oauth")) throw new Error("MCP_AUTH_ISSUER must end in /oauth");
  if (values.MCP_RESOURCE_URL === values.MCP_API_RESOURCE_URL) throw new Error("MCP and delegated API audiences must differ");
  const confidentialClientIds = [values.MCP_API_CLIENT_ID, ...executorClients.map((value) => value.client_id)];
  if (new Set([...clients.map((value) => value.client_id), ...confidentialClientIds]).size !== clients.length + confidentialClientIds.length || clients.some((value) => value.token_endpoint_auth_method !== "none" && !value.client_secret)) throw new Error("Invalid OAuth client configuration");
  return { issuer: values.MCP_AUTH_ISSUER, resource: values.MCP_RESOURCE_URL, apiResource: values.MCP_API_RESOURCE_URL, consentUrl, storageKey: values.MCP_OAUTH_STORAGE_KEY, jwks, clients, executorClients, adapterClientId: values.MCP_API_CLIENT_ID, adapterClientSecret: values.MCP_API_CLIENT_SECRET, accessTtl: values.MCP_ACCESS_TOKEN_TTL_SECONDS, refreshTtl: values.MCP_REFRESH_TOKEN_TTL_SECONDS };
}
