import { loadGatewayConfig } from "./config.js";
import { encryptValue } from "./security/crypto.js";
import { PostgresGatewayStore } from "./store/postgres.js";

const databaseUrl = process.env.GATEWAY_DATABASE_URL;
if (!databaseUrl) throw new Error("GATEWAY_DATABASE_URL is required");
const store = new PostgresGatewayStore(databaseUrl);
const [command, value] = process.argv.slice(2);
try {
  await store.migrate();
  if (command === "list") {
    const tenants = await store.listTenants();
    console.log(JSON.stringify(tenants.map((tenant) => ({ code: tenant.code, displayName: tenant.displayName, executionMode: tenant.executionMode, mcpUrl: tenant.mcpUrl, issuer: tenant.issuer, apiBaseUrl: tenant.apiBaseUrl, status: tenant.status, scopes: tenant.allowedScopes })), null, 2));
  } else if (command === "disable" && value) {
    const tenant = await store.getTenantByCode(value);
    if (!tenant) throw new Error("tenant_not_found");
    await store.disableTenant(tenant.id);
    console.log(`disabled ${value}`);
  } else if (command === "seed") {
    const config = loadGatewayConfig(process.env);
    await store.seedTenants(config.tenants.map((tenant) => ({ code: tenant.code, displayName: tenant.displayName, mcpUrl: tenant.mcpUrl, issuer: tenant.issuer, clientId: tenant.clientId, clientSecretEncrypted: encryptValue(tenant.clientSecret, config.storageKey), allowedScopes: tenant.allowedScopes, executionMode: tenant.executionMode, apiBaseUrl: tenant.apiBaseUrl ?? null, apiResourceUrl: tenant.apiResourceUrl ?? null, executorClientId: tenant.executorClientId ?? null, executorClientSecretEncrypted: tenant.executorClientSecret ? encryptValue(tenant.executorClientSecret, config.storageKey) : null })));
    console.log(`seeded ${config.tenants.length} tenant(s)`);
  } else {
    console.error("Usage: node dist/cli.js list | disable <code> | seed");
    process.exitCode = 2;
  }
} finally {
  await store.close();
}
