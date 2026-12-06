import { createScalynsMcpHandler } from "@scalyns/mcp-server";
import type { AssistantScope } from "@scalyns/api-contracts";
import type { GatewayLogger } from "./gateway.js";
import type { TenantRecord } from "./store/types.js";

type DirectHandler = ReturnType<typeof createScalynsMcpHandler>;

interface CachedHandler {
  version: string;
  handler: DirectHandler;
}

export class DirectMcpExecutor {
  private readonly handlers = new Map<string, CachedHandler>();

  constructor(private readonly fetchImpl: typeof fetch, private readonly logger: GatewayLogger, private readonly allowLocalHttp: boolean) {}

  async execute(tenant: TenantRecord, connectionScopes: readonly AssistantScope[], accessToken: string, executorClientSecret: string, method: string, headers: Headers, body: Buffer | undefined, signal?: AbortSignal): Promise<Response> {
    const handler = this.handler(tenant, connectionScopes, executorClientSecret);
    const upstreamHeaders = new Headers(headers);
    upstreamHeaders.set("authorization", `Bearer ${accessToken}`);
    return handler.fetch(new Request(tenant.mcpUrl, { method, headers: upstreamHeaders, body, signal }));
  }

  async close(): Promise<void> {
    await Promise.all([...this.handlers.values()].map(({ handler }) => handler.close()));
    this.handlers.clear();
  }

  private handler(tenant: TenantRecord, connectionScopes: readonly AssistantScope[], executorClientSecret: string): DirectHandler {
    if (!tenant.apiBaseUrl || !tenant.apiResourceUrl || !tenant.executorClientId || !tenant.executorClientSecretEncrypted) throw new Error("direct_tenant_configuration_incomplete");
    const allowedScopes = tenant.allowedScopes.filter((scope) => connectionScopes.includes(scope));
    const cacheKey = `${tenant.id}:${[...allowedScopes].sort().join(" ")}`;
    const version = String(tenant.updatedAt.getTime());
    const cached = this.handlers.get(cacheKey);
    if (cached?.version === version) return cached.handler;
    if (cached) setTimeout(() => { void cached.handler.close(); }, 30_000).unref();
    const handler = createScalynsMcpHandler({
      resourceUrl: tenant.mcpUrl,
      issuer: tenant.issuer,
      apiBaseUrl: tenant.apiBaseUrl,
      apiResourceUrl: tenant.apiResourceUrl,
      adapterClientId: tenant.executorClientId,
      adapterClientSecret: executorClientSecret,
      allowedScopes,
      allowedOrigins: [],
      allowLocalHttp: this.allowLocalHttp,
    }, {
      fetch: this.fetchImpl,
      logger: {
        info: (fields) => this.logger.info("gateway.direct_mcp", { ...fields }),
        error: (fields) => this.logger.error("gateway.direct_mcp", { ...fields }),
      },
    });
    this.handlers.set(cacheKey, { version, handler });
    return handler;
  }
}
