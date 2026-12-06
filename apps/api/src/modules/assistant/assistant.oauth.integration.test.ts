import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { assistantScopes } from "@scalyns/api-contracts";
import { testDatabaseUrl } from "./assistant.test-support.js";
import { oauthFixture } from "./assistant.oauth-test-support.js";

test("OAuth: PKCE, binding, rotation, revocation and current membership over real HTTP", { skip: !testDatabaseUrl, timeout: 180_000 }, async (suite) => {
  const f = await oauthFixture();
  const { eq } = await import("drizzle-orm");
  try {
    const owner = await f.login(f.records.owner);
    await suite.test("discovery and PKCE requirements are explicit", async () => {
      const response = await fetch(`${f.base}/.well-known/oauth-authorization-server/oauth`); assert.equal(response.status, 200);
      const metadata = await response.json() as Record<string, unknown>;
      assert.equal(metadata.issuer, f.config.issuer); assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]); assert.deepEqual(metadata.scopes_supported, ["openid", ...assistantScopes]);
      assert.equal(metadata.authorization_response_iss_parameter_supported, true);
      const response2 = await f.browser(owner, `/oauth/authorize?${new URLSearchParams({ client_id: "synthetic-public-client", redirect_uri: `${f.base}/client-callback`, response_type: "code", resource: f.config.resource, scope: "crm.contacts.read" })}`);
      assert.equal(response2.status, 400);
    });
    await suite.test("authorization is tied to the signed-in user's membership and requires CSRF", async () => {
      const verifier = randomBytes(32).toString("base64url");
      const { createHash } = await import("node:crypto");
      const response = await f.browser(owner, `/oauth/authorize?${new URLSearchParams({ client_id: "synthetic-public-client", redirect_uri: `${f.base}/client-callback`, response_type: "code", resource: f.config.resource, scope: "crm.contacts.read", code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") })}`);
      assert.ok([302, 303].includes(response.status), await response.clone().text());
      const uid = new URL(response.headers.get("location")!).searchParams.get("request")!;
      assert.equal((await f.browser({ ...owner, csrf: "" }, `/oauth/interaction/${uid}/consent`, "POST", { workspaceId: f.a, approve: true })).status, 403);
      assert.equal((await f.browser(owner, `/oauth/interaction/${uid}/consent`, "POST", { workspaceId: f.b, approve: true })).status, 401);
      assert.equal((await f.browser(owner, `/oauth/interaction/${uid}`)).status, 200);
    });
    await suite.test("PKCE mismatch, wrong redirect/resource and concurrent code replay are rejected", async () => {
      const grant = await f.authorization(owner);
      const values = { grant_type: "authorization_code", code: grant.code, code_verifier: grant.verifier, client_id: grant.clientId, redirect_uri: grant.redirectUri, resource: f.config.resource };
      assert.equal((await f.token({ ...values, code_verifier: randomBytes(32).toString("base64url") })).status, 400);
      assert.equal((await f.token({ ...values, redirect_uri: `${f.base}/wrong` })).status, 400);
      const responses = await Promise.all([f.token(values), f.token(values)]);
      assert.equal(responses.filter((response) => response.status === 200).length, 1);
      assert.equal(responses.filter((response) => response.status === 400).length, 1);
      const wrong = await f.authorization(owner);
      assert.equal((await f.token({ ...values, code: wrong.code, code_verifier: wrong.verifier, resource: f.config.apiResource })).status, 400);
    });
    await suite.test("opaque credentials persist encrypted/hashed and can be refreshed with rotation", async () => {
      const tokens = await f.connect(owner);
      assert.equal((await f.introspect(tokens.access_token)).status, 200);
      const introspection = await (await f.introspect(tokens.access_token)).json() as { active: boolean; workspace_id?: string; membership_id?: string }; assert.equal(introspection.active, true); assert.equal(introspection.workspace_id, f.a); assert.equal(introspection.membership_id, owner.membershipId);
      const storage = JSON.stringify(await f.db.select().from(f.schema.oauthArtifacts));
      assert.ok(!storage.includes(tokens.access_token)); assert.ok(!storage.includes(tokens.refresh_token)); assert.ok(storage.includes("enc:v1:"));
      const refresh = await f.token({ grant_type: "refresh_token", client_id: "synthetic-public-client", refresh_token: tokens.refresh_token, resource: f.config.resource });
      assert.equal(refresh.status, 200, await refresh.clone().text());
      const rotated = await refresh.json() as { refresh_token: string }; assert.ok(rotated.refresh_token && rotated.refresh_token !== tokens.refresh_token);
      const replay = await f.token({ grant_type: "refresh_token", client_id: "synthetic-public-client", refresh_token: tokens.refresh_token, resource: f.config.resource });
      assert.equal(replay.status, 400);
      assert.equal((await (await f.introspect(tokens.access_token)).json() as { active: boolean }).active, false);
    });
    await suite.test("external tokens are exchanged for a different audience with no scope escalation", async () => {
      const tokens = await f.connect(owner, ["crm.contacts.read"]);
      const values = { grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token_type: "urn:ietf:params:oauth:token-type:access_token", subject_token: tokens.access_token, resource: f.config.apiResource, scope: "crm.contacts.read" };
      assert.equal((await f.token({ ...values, client_id: "synthetic-public-client" })).status, 400);
      assert.equal((await f.token({ ...values, scope: "erp.financial.read" }, true)).status, 400);
      const response = await f.token(values, true); assert.equal(response.status, 200, await response.clone().text());
      const delegated = await response.json() as { access_token: string; expires_in: number; refresh_token?: string };
      assert.ok(delegated.expires_in <= 60); assert.equal(delegated.refresh_token, undefined);
      assert.equal((await (await f.introspect(delegated.access_token)).json() as { active: boolean }).active, false);
      const { readOAuthAccessToken } = await import("../oauth/oauth.provider.js");
      assert.equal((await readOAuthAccessToken(f.db, f.env, delegated.access_token, f.config.apiResource)).grant.workspaceId, f.a);
      await assert.rejects(() => readOAuthAccessToken(f.db, f.env, tokens.access_token, f.config.apiResource));
    });
    await suite.test("assistant tool routes accept n8n-sized inputs above 16 KB", async () => {
      const tokens = await f.connect(owner, ["crm.contacts.read"]);
      const exchanged = await f.token({ grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", subject_token_type: "urn:ietf:params:oauth:token-type:access_token", subject_token: tokens.access_token, resource: f.config.apiResource, scope: "crm.contacts.read" }, true);
      assert.equal(exchanged.status, 200, await exchanged.clone().text());
      const delegated = await exchanged.json() as { access_token: string };
      const body = JSON.stringify({ term: "acme", padding: "x".repeat(20_000) });
      assert.ok(Buffer.byteLength(body) > 16_384);
      const response = await fetch(`${f.base}/assistant-query/crm_search_contacts`, { method: "POST", headers: { authorization: `Bearer ${delegated.access_token}`, "content-type": "application/json" }, body });
      assert.notEqual(response.status, 413, await response.clone().text());
      assert.equal(response.status, 400, await response.clone().text());
    });
    await suite.test("revocation and membership removal take effect before credential expiry", async () => {
      const tokens = await f.connect(owner);
      const connections = await f.request(owner, "/account/connections"); assert.equal(connections.status, 200);
      const rows = (await connections.json() as { connections: Array<{ id: string; revokedAt: string | null }> }).connections;
      const active = rows.filter((row) => !row.revokedAt); assert.ok(active.length);
      for (const row of active) assert.equal((await f.request(owner, `/account/connections/${row.id}`, "DELETE")).status, 200);
      assert.equal((await (await f.introspect(tokens.access_token)).json() as { active: boolean }).active, false);
      const next = await f.connect(owner);
      await f.db.update(f.schema.workspaceMemberships).set({ archivedAt: new Date() }).where(eq(f.schema.workspaceMemberships.id, owner.membershipId));
      assert.equal((await (await f.introspect(next.access_token)).json() as { active: boolean }).active, false);
    });
    assert.ok(f.logs.every((line) => !line.includes("Bearer ") && !line.includes("code=") && !line.includes("code_verifier=")));
  } finally { await f.close(); }
});
