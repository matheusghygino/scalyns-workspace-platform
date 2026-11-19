import assert from "node:assert/strict";
import test from "node:test";
import { OAuthError } from "@modelcontextprotocol/server";
import type { ScalynsMcpConfig } from "../config/mcp-config.js";
import { createAccessTokenVerifier } from "./introspection.js";

const config: ScalynsMcpConfig = {
  resourceUrl: "https://mcp.example.test/mcp",
  issuer: "https://auth.example.test/oauth",
  apiResourceUrl: "https://api.example.test/assistant-query",
  apiBaseUrl: "https://api.example.test",
  adapterClientId: "synthetic-adapter",
  adapterClientSecret: "synthetic-adapter-secret-only-for-tests",
  requestTimeoutMs: 2_000,
};
const token = "synthetic-access-token-with-enough-length";

test("introspection requires the exact resource and captures workspace/membership/grant context", async () => {
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    assert.equal(String(input), `${config.issuer}/introspect`);
    const headers = new Headers(init?.headers);
    assert.match(headers.get("authorization") ?? "", /^Basic /);
    return Response.json({
      active: true,
      iss: config.issuer,
      aud: config.resourceUrl,
      exp: Math.floor(Date.now() / 1000) + 600,
      client_id: "synthetic-client",
      sub: "synthetic-actor",
      scope: "openid crm.contacts.read crm.leads.write ignored.scope",
      workspace_id: "synthetic-workspace",
      membership_id: "synthetic-membership",
      grant_id: "synthetic-grant",
    });
  };
  const verifier = createAccessTokenVerifier(config, fetchImpl as typeof fetch);
  const value = await verifier(token);
  assert.equal(value.actorId, "synthetic-actor");
  assert.equal(value.workspaceId, "synthetic-workspace");
  assert.equal(value.membershipId, "synthetic-membership");
  assert.equal(value.grantId, "synthetic-grant");
  assert.deepEqual(value.scopes, ["crm.contacts.read", "crm.leads.write"]);
});

test("introspection rejects inactive, wrong-audience and expired tokens", async () => {
  const createVerifier = (body: Record<string, unknown>) => createAccessTokenVerifier(config, (async () => Response.json(body)) as typeof fetch);
  const base = { active: true, iss: config.issuer, aud: config.resourceUrl, exp: Math.floor(Date.now() / 1000) + 600, client_id: "synthetic-client", sub: "synthetic-actor", scope: "openid" };
  await assert.rejects(() => createVerifier({ ...base, active: false })(token), OAuthError);
  await assert.rejects(() => createVerifier({ ...base, aud: "https://other.example.test" })(token), OAuthError);
  await assert.rejects(() => createVerifier({ ...base, exp: Math.floor(Date.now() / 1000) - 1 })(token), OAuthError);
});
