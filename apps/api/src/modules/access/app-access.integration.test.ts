import assert from "node:assert/strict";
import test from "node:test";
import { and, eq, isNull } from "drizzle-orm";
import { testDatabaseUrl } from "../assistant/assistant.test-support.js";
import { assistantFixture } from "../assistant/assistant.test-support.js";

test("per-application access, scoped invitations, account preferences and direct-route enforcement", { skip: !testDatabaseUrl, timeout: 120_000 }, async (suite) => {
  const f = await assistantFixture({ assistantEnabled: true });
  const { db, schema: s, records: r } = f;
  try {
    const owner = await f.login(r.owner);
    const admin = await f.login(r.admin);
    const viewer = await f.login(r.viewer);
    const member = await f.login(r.member);
    async function activeApps(membershipId: string) {
      const rows = await db.select({ appKey: s.membershipAppGrants.appKey }).from(s.membershipAppGrants).where(and(eq(s.membershipAppGrants.membershipId, membershipId), isNull(s.membershipAppGrants.revokedAt)));
      return rows.map((row) => row.appKey).sort();
    }
    async function setApps(client: Awaited<ReturnType<typeof f.login>>, membershipId: string, grants: Record<string, boolean>) {
      return f.request(client, `/memberships/${membershipId}/apps`, "PATCH", { grants });
    }
    async function invite(client: Awaited<ReturnType<typeof f.login>>, source: "workspace" | "crm" | "erp", input: Record<string, unknown>) {
      const path = source === "workspace" ? `/workspaces/${f.a}/invitations` : `/${source}/workspaces/${f.a}/invitations`;
      const response = await f.request(client, path, "POST", input);
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json() as { invitation: { appKeys: string[]; id: string; sourceApp: string; token?: string } }).invitation;
    }
    async function accept(token: string, password: string, name?: string) {
      const response = await f.request({}, `/invitations/${encodeURIComponent(token)}/accept`, "POST", { name, password });
      assert.equal(response.status, 200, await response.clone().text());
      const cookie = response.headers.getSetCookie()[0]!.split(";")[0]!;
      const payload = await response.json() as { currentWorkspaceId: string; appKeys: string[]; permissions: string[] };
      return { cookie, payload };
    }
    await suite.test("revoking an application blocks direct product routes but not Core administration", async () => {
      assert.equal((await setApps(owner, r.owner.membership.id, { crm: false })).status, 200);
      assert.deepEqual(await activeApps(r.owner.membership.id), ["erp"]);
      const blocked = await f.request(owner, "/contacts"); assert.equal(blocked.status, 403);
      assert.ok((await blocked.json() as { message: string }).message === "app_access_denied");
      assert.equal((await f.request(owner, "/erp/customers")).status, 200);
      assert.equal((await f.request(owner, "/memberships")).status, 200);
      assert.equal((await setApps(owner, r.owner.membership.id, { crm: true })).status, 200);
      assert.deepEqual(await activeApps(r.owner.membership.id), ["crm", "erp"]);
      assert.equal((await f.request(owner, "/contacts")).status, 200);
    });
    await suite.test("product invitations are limited to their own application and grant only that application", async () => {
      const erpInvite = await invite(owner, "erp", { appKeys: ["crm"], email: `erp-${Date.now()}@example.test`, roleId: f.rolesA.get("viewer"), visibilityScope: "workspace" });
      assert.deepEqual(erpInvite.appKeys, ["erp"]); assert.equal(erpInvite.sourceApp, "erp");
      const crmInvite = await invite(owner, "crm", { appKeys: ["erp"], email: `crm-${Date.now()}@example.test`, roleId: f.rolesA.get("viewer"), visibilityScope: "workspace" });
      assert.deepEqual(crmInvite.appKeys, ["crm"]); assert.equal(crmInvite.sourceApp, "crm");
      const accepted = await accept(erpInvite.token!, "synthetic-invited-password", "ERP invited");
      assert.equal(accepted.payload.currentWorkspaceId, f.a); assert.deepEqual(accepted.payload.appKeys, ["erp"]);
      const invited = { cookie: accepted.cookie, workspaceId: f.a, csrf: "" };
      assert.equal((await f.request(invited, "/erp/customers")).status, 200);
      assert.equal((await f.request(invited, "/contacts")).status, 403);
      const [membership] = await db.select().from(s.workspaceMemberships).where(and(eq(s.workspaceMemberships.workspaceId, f.a), eq(s.workspaceMemberships.userId, (await f.request(invited, "/auth/me").then(async (response) => (await response.json() as { user: { id: string } }).user.id))))).limit(1);
      assert.deepEqual(await activeApps(membership!.id), ["erp"]);
    });
    await suite.test("workspace invitations require explicit applications and cannot self-escalate", async () => {
      const missing = await f.request(owner, `/workspaces/${f.a}/invitations`, "POST", { email: `missing-${Date.now()}@example.test`, roleId: f.rolesA.get("viewer"), visibilityScope: "workspace", appKeys: [] });
      assert.equal(missing.status, 400);
      const crmOnly = await invite(owner, "workspace", { appKeys: ["crm"], email: `crm-only-${Date.now()}@example.test`, roleId: f.rolesA.get("viewer"), visibilityScope: "workspace" });
      assert.deepEqual(crmOnly.appKeys, ["crm"]);
      const accepted = await accept(crmOnly.token!, "synthetic-invited-password", "CRM invited");
      assert.deepEqual(accepted.payload.appKeys, ["crm"]);
      const invited = { cookie: accepted.cookie, workspaceId: f.a, csrf: "" };
      assert.equal((await f.request(invited, "/contacts")).status, 200);
      assert.equal((await f.request(invited, "/erp/customers")).status, 403);
      const pending = await f.request(owner, `/workspaces/${f.a}/invitations`);
      assert.equal(pending.status, 200);
      assert.ok((await pending.json() as { invitations: Array<{ appKeys: string[] }> }).invitations.every((row) => row.appKeys.length > 0));
    });
    await suite.test("existing members keep their role and receive only the missing application", async () => {
      assert.equal((await setApps(owner, r.member.membership.id, { erp: false })).status, 200);
      assert.deepEqual(await activeApps(r.member.membership.id), ["crm"]);
      const invitation = await invite(owner, "erp", { email: r.member.user.email, roleId: f.rolesA.get("viewer"), visibilityScope: "self" });
      const accepted = await accept(invitation.token!, "assistant-synthetic-password");
      assert.deepEqual(accepted.payload.appKeys, ["crm", "erp"]);
      const [membership] = await db.select().from(s.workspaceMemberships).where(eq(s.workspaceMemberships.id, r.member.membership.id));
      assert.equal(membership!.roleId, r.member.membership.roleId);
      assert.equal(membership!.visibilityScope, r.member.membership.visibilityScope);
    });
    await suite.test("admins cannot delegate an application they do not have", async () => {
      assert.equal((await setApps(owner, r.admin.membership.id, { crm: false })).status, 200);
      assert.equal((await setApps(admin, r.viewer.membership.id, { crm: true })).status, 403);
      assert.equal((await setApps(owner, r.admin.membership.id, { crm: true })).status, 200);
    });
    await suite.test("pending invitations can be revoked and resent", async () => {
      const invitation = await invite(owner, "erp", { email: `resent-${Date.now()}@example.test`, roleId: f.rolesA.get("viewer"), visibilityScope: "self" });
      const pending = await f.request(owner, `/workspaces/${f.a}/invitations`);
      const row = (await pending.json() as { invitations: Array<{ id: string; email: string }> }).invitations.find((entry) => entry.id === invitation.id);
      assert.ok(row);
      const resend = await f.request(owner, `/workspaces/${f.a}/invitations/${row!.id}/resend`, "POST");
      assert.equal(resend.status, 200, await resend.clone().text());
      assert.equal((await f.request(owner, `/workspaces/${f.a}/invitations/${row!.id}`, "DELETE")).status, 200);
      const after = (await (await f.request(owner, `/workspaces/${f.a}/invitations`)).json() as { invitations: Array<{ id: string }> }).invitations;
      assert.ok(!after.some((entry) => entry.id === row!.id));
    });
    await suite.test("account theme and language preferences are stored per user and validated", async () => {
      const initial = await f.request(owner, "/account/preferences"); assert.equal(initial.status, 200);
      const empty = (await initial.json() as { preferences: { theme: string | null; locale: string | null } }).preferences;
      assert.equal(empty.theme, null); assert.equal(empty.locale, null);
      const saved = await f.request(owner, "/account/preferences", "PATCH", { theme: "dark", locale: "pt-BR" });
      assert.equal(saved.status, 200, await saved.clone().text());
      assert.deepEqual((await saved.json() as { preferences: unknown }).preferences, { theme: "dark", locale: "pt-BR" });
      const again = await f.login(r.owner);
      const loaded = await f.request(again, "/account/preferences");
      assert.deepEqual((await loaded.json() as { preferences: unknown }).preferences, { theme: "dark", locale: "pt-BR" });
      assert.equal((await f.request(owner, "/account/preferences", "PATCH", { theme: "neon" })).status, 400);
    });
    await suite.test("app access changes are tenant-scoped", async () => {
      assert.equal((await setApps(owner, r.foreign.membership.id, { crm: false })).status, 404);
      assert.equal((await f.request(viewer, "/memberships")).status, 403);
      assert.equal((await f.request(member, `/memberships/${r.viewer.membership.id}/apps`, "PATCH", { grants: { crm: false } })).status, 403);
    });
  } finally { await f.close(); }
});
