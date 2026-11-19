import { createGatewayServer } from "./server.js";
import { loadGatewayConfig } from "./config.js";
import { encryptValue } from "./security/crypto.js";
import { PostgresGatewayStore } from "./store/postgres.js";

const config = loadGatewayConfig(process.env);
const store = new PostgresGatewayStore(config.databaseUrl);
await store.migrate();
await store.seedTenants(config.tenants.map((tenant) => ({
  code: tenant.code,
  displayName: tenant.displayName,
  mcpUrl: tenant.mcpUrl,
  issuer: tenant.issuer,
  clientId: tenant.clientId,
  clientSecretEncrypted: encryptValue(tenant.clientSecret, config.storageKey),
  allowedScopes: tenant.allowedScopes,
  executionMode: tenant.executionMode,
  apiBaseUrl: tenant.apiBaseUrl ?? null,
  apiResourceUrl: tenant.apiResourceUrl ?? null,
  executorClientId: tenant.executorClientId ?? null,
  executorClientSecretEncrypted: tenant.executorClientSecret ? encryptValue(tenant.executorClientSecret, config.storageKey) : null,
})));

const { server, close } = createGatewayServer(config, store);
server.listen(config.port, config.bindHost, () => console.info("[gateway] listening"));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { server.close(() => { void close().finally(() => process.exit(0)); }); });
