import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { encryptValue } from "../security/crypto.js";
import { PostgresGatewayStore } from "./postgres.js";

const databaseUrl = process.env.GATEWAY_TEST_DATABASE_URL;
const storageKey = "synthetic-gateway-storage-key-only-for-tests";

test("postgres gateway store persists tenants, requests, connections and tokens", { skip: !databaseUrl, timeout: 60_000 }, async () => {
  const store = new PostgresGatewayStore(databaseUrl!);
  try {
    await store.migrate();
    await store.pool.query("TRUNCATE gateway_tokens, gateway_oauth_requests, gateway_connections, gateway_tenants CASCADE");
    await store.seedTenants([{ code: "jsm", displayName: "JSM", mcpUrl: "https://mcp.jsm.example/mcp", issuer: "https://crm.jsm.example/oauth", clientId: "gateway-jsm", clientSecretEncrypted: encryptValue("synthetic-tenant-secret-32-characters", storageKey), allowedScopes: ["workspace.memberships.read", "crm.contacts.read"] }]);
    const tenant = await store.getTenantByCode("jsm");
    assert.ok(tenant);
    const requestId = randomUUID();
    await store.createAuthorizationRequest({ id: requestId, clientId: "chatgpt", redirectUri: "https://chatgpt.com/callback", scopes: ["crm.contacts.read"], resource: "https://mcp.scalyns.cloud/mcp", centralState: "state", codeChallenge: "a".repeat(43), expiresAt: new Date(Date.now() + 60_000) });
    await store.setRequestTenant(requestId, tenant!.id, "tenant-state", encryptValue("verifier", storageKey));
    const connectionId = randomUUID();
    await store.createConnection({ id: connectionId, tenantId: tenant!.id, scopes: ["crm.contacts.read"], tenantAccessTokenEncrypted: "encrypted-access", tenantRefreshTokenEncrypted: "encrypted-refresh", tenantTokenExpiresAt: new Date(Date.now() + 60_000) });
    await store.authorizeRequest(requestId, "code-hash", connectionId);
    assert.equal((await store.consumeAuthorizationCode("code-hash", "chatgpt", "https://chatgpt.com/callback"))?.status, "consumed");
    assert.equal(await store.consumeAuthorizationCode("code-hash", "chatgpt", "https://chatgpt.com/callback"), undefined);
    assert.equal((await store.getConnection(connectionId))?.tenantId, tenant!.id);
    await store.createToken({ tokenHash: "token-hash", kind: "access", connectionId, scopes: ["crm.contacts.read"], expiresAt: new Date(Date.now() + 60_000) });
    assert.equal((await store.getTokenByHash("token-hash"))?.connectionId, connectionId);
    await store.revokeConnection(connectionId);
    assert.ok((await store.getConnection(connectionId))?.revokedAt);
  } finally {
    await store.close();
  }
});
