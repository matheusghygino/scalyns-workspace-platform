import assert from "node:assert/strict";
import test from "node:test";
import { assistantFixture, testDatabaseUrl } from "./assistant.test-support.js";
import { accessLogPath } from "../../shared/http/access-log.js";

test("credential paths and query strings are absent from access logs", () => {
  assert.equal(accessLogPath("/invitations/sensitive-invitation/accept?code=secret"), "/invitations/:redacted/accept");
  assert.equal(accessLogPath("/oauth/token?code=secret&state=secret"), "/oauth/token");
});

test("security prerequisite: logs, organization scopes, child tenant boundaries", { skip: !testDatabaseUrl, timeout: 180_000 }, async (suite) => {
  const f = await assistantFixture();
  try {
    const { db, schema: s, records: r, a, b } = f;
    const owner = await f.login(r.owner); const member = await f.login(r.member); const viewer = await f.login(r.viewer);
    const orgs = await db.insert(s.organizations).values([
      { name: "Own", workspaceId: a, ownerMembershipId: r.member.membership.id },
      { name: "Private colleague", workspaceId: a, ownerMembershipId: r.other.membership.id },
      { name: "Foreign secret", workspaceId: b, ownerMembershipId: r.foreign.membership.id },
    ]).returning();
    for (const org of orgs) {
      await db.insert(s.organizationEmails).values({ organizationId: org.id, email: `${org.id}@secret.example.test` });
      await db.insert(s.organizationPhones).values({ organizationId: org.id, phone: "+15005559999" });
    }
    await suite.test("reset credentials never enter console or HTTP payloads", async () => {
      const output: unknown[][] = [];
      const spy = suite.mock.method(console, "info", (...args: unknown[]) => { output.push(args); });
      try {
        const response = await f.request({}, "/auth/forgot-password", "POST", { email: r.owner.user.email });
        assert.deepEqual(await response.json(), { ok: true });
        assert.equal((await db.select().from(s.passwordResetTokens)).length, 1);
        assert.deepEqual(output, []);
        assert.ok(!f.logs.join(" ").includes(r.owner.user.email));
      } finally { spy.mock.restore(); }
    });
    await suite.test("self grants restrict organizations and their child PII", async () => {
      const response = await f.request(member, "/organizations"); assert.equal(response.status, 200);
      const body = await response.text(); assert.ok(body.includes("Own")); assert.ok(!body.includes("Private colleague")); assert.ok(!body.includes("Foreign secret"));
      for (const id of [orgs[1]!.id, orgs[2]!.id]) {
        assert.equal((await f.request(member, `/organizations/${id}`)).status, 404);
        assert.equal((await f.request(member, `/organizations/${id}`, "PATCH", { name: "forged" })).status, 404);
        assert.equal((await f.request(member, `/organizations/${id}`, "DELETE")).status, 404);
      }
      const visible = await f.request(viewer, `/organizations/${orgs[1]!.id}`); assert.equal(visible.status, 200);
      assert.equal((await f.request(owner, `/organizations/${orgs[2]!.id}`)).status, 404);
    });
    await suite.test("contact relations cannot import another tenant organization", async () => {
      assert.equal((await f.request(owner, "/contacts", "POST", { type: "person", fullName: "Forged", organizationId: orgs[2]!.id, forced: true })).status, 404);
      const contact = (await db.insert(s.contacts).values({ type: "person", fullName: "Legacy corrupted reference", workspaceId: a, organizationId: orgs[2]!.id, ownerMembershipId: r.owner.membership.id }).returning())[0]!;
      const response = await f.request(owner, `/contacts/${contact.id}`); assert.equal(response.status, 200);
      assert.equal((await response.json() as { contact: { organization: unknown } }).contact.organization, null);
    });
    await suite.test("invoice children honor the payment tenant, even with inconsistent legacy references", async () => {
      const customer = (await db.insert(s.erpCustomers).values({ workspaceId: a, displayName: "Synthetic customer" }).returning())[0]!;
      const invoice = (await db.insert(s.erpInvoices).values({ workspaceId: a, customerId: customer.id, number: "INV-test", status: "issued", total: "100.00" }).returning())[0]!;
      await db.insert(s.erpPayments).values([{ workspaceId: a, invoiceId: invoice.id, amount: "10.00", reference: "allowed" }, { workspaceId: b, invoiceId: invoice.id, amount: "90.00", reference: "foreign-payment-secret" }]);
      for (const path of ["/erp/invoices", `/erp/invoices/${invoice.id}`]) {
        const response = await f.request(owner, path); assert.equal(response.status, 200);
        const text = await response.text(); assert.ok(text.includes("allowed")); assert.ok(!text.includes("foreign-payment-secret"));
      }
    });
  } finally { await f.close(); }
});
