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
    await store.createConnection({ id: connectionId, tenantId: tenant!.id, clientId: "chatgpt", scopes: ["crm.contacts.read"], tenantAccessTokenEncrypted: "encrypted-access", tenantRefreshTokenEncrypted: "encrypted-refresh", tenantTokenExpiresAt: new Date(Date.now() + 60_000) });
    await store.authorizeRequest(requestId, "code-hash", connectionId);
    assert.equal((await store.consumeAuthorizationCode("code-hash", "chatgpt", "https://chatgpt.com/callback"))?.status, "consumed");
    assert.equal(await store.consumeAuthorizationCode("code-hash", "chatgpt", "https://chatgpt.com/callback"), undefined);
    assert.equal((await store.getConnection(connectionId))?.tenantId, tenant!.id);
    assert.equal((await store.getConnection(connectionId))?.clientId, "chatgpt");
    await store.bindConnectionClient(connectionId, "n8n-workflows");
    assert.equal((await store.getConnection(connectionId))?.clientId, "chatgpt");
    const unboundConnectionId = randomUUID();
    await store.createConnection({ id: unboundConnectionId, tenantId: tenant!.id, clientId: null, scopes: ["crm.contacts.read"], tenantAccessTokenEncrypted: "encrypted-access", tenantRefreshTokenEncrypted: "encrypted-refresh", tenantTokenExpiresAt: new Date(Date.now() + 60_000) });
    assert.equal((await store.getConnection(unboundConnectionId))?.clientId, null);
    await store.bindConnectionClient(unboundConnectionId, "n8n-workflows");
    assert.equal((await store.getConnection(unboundConnectionId))?.clientId, "n8n-workflows");
    await store.createToken({ tokenHash: "token-hash", kind: "access", connectionId, scopes: ["crm.contacts.read"], expiresAt: new Date(Date.now() + 60_000) });
    assert.equal((await store.getTokenByHash("token-hash"))?.connectionId, connectionId);
    await store.createToken({ tokenHash: "refresh-old", kind: "refresh", connectionId, scopes: ["crm.contacts.read"], expiresAt: new Date(Date.now() + 60_000) });
    const rotated = await store.rotateRefreshToken({
      accessTokenExpiresAt: new Date(Date.now() + 60_000),
      accessTokenHash: "access-new",
      currentTokenHash: "refresh-old",
      refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      refreshTokenHash: "refresh-new",
    });
    assert.equal(rotated?.connectionId, connectionId);
    assert.ok((await store.getTokenByHash("refresh-old"))?.revokedAt);
    assert.equal((await store.getTokenByHash("refresh-new"))?.revokedAt, null);
    assert.equal((await store.getTokenByHash("access-new"))?.kind, "access");
    assert.equal(await store.rotateRefreshToken({ accessTokenExpiresAt: new Date(Date.now() + 60_000), accessTokenHash: "access-replay", currentTokenHash: "refresh-old", refreshTokenExpiresAt: new Date(Date.now() + 60_000), refreshTokenHash: "refresh-replay" }), undefined);
    let active = 0; let maximum = 0;
    await Promise.all([1, 2].map(() => store.withConnectionLock(connectionId, async () => { active += 1; maximum = Math.max(maximum, active); await new Promise((resolve) => setTimeout(resolve, 25)); active -= 1; })));
    assert.equal(maximum, 1);
    await store.revokeConnection(connectionId);
    assert.ok((await store.getConnection(connectionId))?.revokedAt);
  } finally {
    await store.close();
  }
});
