import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { assistantMcpConfirmedActionNames, assistantMcpWriteNames, assistantScopes, assistantToolNames, type AssistantToolName } from "@scalyns/api-contracts";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createScalynsMcpHandler } from "@scalyns/mcp-server";
import { testDatabaseUrl } from "./assistant.test-support.js";
import { oauthFixture } from "./assistant.oauth-test-support.js";

test("MCP real HTTP: read tools, low-risk writes, native resource policies and ERP currency boundaries", { skip: !testDatabaseUrl, timeout: 180_000 }, async (suite) => {
  const f = await oauthFixture();
  let handler: ReturnType<typeof createScalynsMcpHandler>;
  let mcpBase = "";
  const server = createServer((request, response) => { void (async () => {
    const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const headers = new Headers(); for (const [name, value] of Object.entries(request.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(",") : value);
    const result = await handler.fetch(new Request(`${mcpBase}${request.url}`, { method: request.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks).toString("utf8") } : {}) }));
    response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(await result.text());
  })().catch(() => { response.writeHead(500); response.end(); }); });
  const clients: Client[] = [];
  const { eq, and } = await import("drizzle-orm");
  try {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address(); assert.ok(address && typeof address !== "string"); mcpBase = `http://127.0.0.1:${address.port}`;
    f.config.resource = `${mcpBase}/mcp`;
    handler = createScalynsMcpHandler({ resourceUrl: f.config.resource, issuer: f.config.issuer, apiResourceUrl: f.config.apiResource, apiBaseUrl: f.base, adapterClientId: f.config.adapterClientId, adapterClientSecret: f.config.adapterClientSecret, allowLocalHttp: true });
    const { db, schema: s, records: r } = f;
    const owner = await f.login(r.owner); const member = await f.login(r.member); const viewer = await f.login(r.viewer);
    const contacts = await db.insert(s.contacts).values([
      { workspaceId: f.a, type: "person", fullName: "Visible synthetic contact", ownerMembershipId: r.member.membership.id, customFields: { hidden: "hidden-custom-secret" } },
      { workspaceId: f.a, type: "person", fullName: "Private other contact", ownerMembershipId: r.other.membership.id },
      { workspaceId: f.b, type: "person", fullName: "Foreign contact secret", ownerMembershipId: r.foreign.membership.id },
    ]).returning();
    const pipes = await db.insert(s.pipelines).values([
      { workspaceId: f.a, key: "member-private", name: "Member personal", visibility: "personal", ownerMembershipId: r.member.membership.id, legacyAccess: false },
      { workspaceId: f.a, key: "other-private", name: "Other personal", visibility: "personal", ownerMembershipId: r.other.membership.id, legacyAccess: false },
      { workspaceId: f.a, key: "shared", name: "Shared workspace", visibility: "workspace", ownerMembershipId: r.owner.membership.id, legacyAccess: false },
      { workspaceId: f.b, key: "foreign", name: "Foreign pipeline secret", visibility: "workspace", ownerMembershipId: r.foreign.membership.id, legacyAccess: false },
    ]).returning();
    const stages = await db.insert(s.pipelineStages).values(pipes.map((pipeline) => ({ workspaceId: pipeline.workspaceId, pipelineId: pipeline.id, key: "open", name: "Open", order: 10 }))).returning();
    const leads = await db.insert(s.leads).values(pipes.map((pipeline, index) => ({ workspaceId: pipeline.workspaceId, pipelineId: pipeline.id, stageId: stages[index]!.id, title: `${pipeline.name} opportunity`, ownerMembershipId: pipeline.ownerMembershipId ?? (index === 3 ? r.foreign.membership.id : r.other.membership.id), primaryContactId: index === 0 ? contacts[1]!.id : null, customFields: { hidden: "hidden-lead-secret" } }))).returning();
    const activities = await db.insert(s.activities).values(leads.map((lead) => ({ workspaceId: lead.workspaceId, leadId: lead.id, ownerMembershipId: lead.ownerMembershipId!, title: `${lead.title} activity`, type: "task", description: "raw-provider-payload-secret" }))).returning();
    const customer = (await db.insert(s.erpCustomers).values({ workspaceId: f.a, displayName: "ERP customer", taxId: "tax-secret" }).returning())[0]!;
    await db.insert(s.erpVendors).values({ workspaceId: f.a, displayName: "ERP vendor", taxId: "vendor-tax-secret" });
    const item = (await db.insert(s.erpItems).values({ workspaceId: f.a, name: "ERP item", sku: "SYNTHETIC", salesPrice: "100.10", costPrice: "30.00", currency: "BRL", trackInventory: true }).returning())[0]!;
    const invoice = (await db.insert(s.erpInvoices).values({ workspaceId: f.a, customerId: customer.id, number: "INV-SYNTHETIC", status: "issued", currency: "BRL", total: "100.10", balanceDue: "100.10", issueDate: new Date("2026-10-10T12:00:00Z"), notes: "invoice-note-secret" }).returning())[0]!;
    await db.insert(s.erpInvoices).values({ workspaceId: f.a, customerId: customer.id, number: "USD-SYNTHETIC", status: "issued", currency: "USD", total: "999.00", issueDate: new Date("2026-10-10T12:00:00Z") });
    const quote = (await db.insert(s.erpQuotes).values({ workspaceId: f.a, customerId: customer.id, number: "QUO-SYNTHETIC", currency: "BRL" }).returning())[0]!;
    const order = (await db.insert(s.erpOrders).values({ workspaceId: f.a, customerId: customer.id, number: "ORD-SYNTHETIC", currency: "BRL" }).returning())[0]!;
    const expense = (await db.insert(s.erpExpenses).values({ workspaceId: f.a, description: "Synthetic expense", amount: "20.00", currency: "BRL", status: "open", issueDate: new Date("2026-10-10T12:00:00Z") }).returning())[0]!;
    const ownerTokens = await f.connect(owner, assistantScopes);
    const memberTokens = await f.connect(member);
    const viewerTokens = await f.connect(viewer);
    async function client(token: string, modern = false) {
      const value = new Client({ name: "synthetic-test-host", version: "1.0" }, { versionNegotiation: modern ? { mode: { pin: "2026-07-28" } } : { mode: "legacy" } });
      await value.connect(new StreamableHTTPClientTransport(new URL(f.config.resource), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); clients.push(value); return value;
    }
    const root = await client(ownerTokens.access_token); const restricted = await client(memberTokens.access_token); const readOnly = await client(viewerTokens.access_token);
    const call = (c: Client, name: string, args: Record<string, unknown> = {}) => c.callTool({ name, arguments: args });
    await suite.test("unauthenticated challenge is discoverable and both protocol generations work", async () => {
      const response = await fetch(f.config.resource, { method: "POST" }); assert.equal(response.status, 401);
      const header = response.headers.get("www-authenticate")!; const metadataUrl = /resource_metadata="([^"]+)"/.exec(header)![1]!;
      const metadata = await fetch(metadataUrl); assert.equal(metadata.status, 200); assert.equal((await metadata.json() as { resource: string }).resource, f.config.resource);
      const modern = await client(ownerTokens.access_token, true); assert.equal(modern.getProtocolEra(), "modern");
      assert.equal((await call(modern, "workspace_list_accessible")).isError, undefined);
      await assert.rejects(() => client("invalid-synthetic-token"));
    });
    await suite.test("runtime contract exposes versions and the complete tool catalog", async () => {
      const response = await fetch(`${f.base}/assistant-contract`, { signal: AbortSignal.timeout(5_000) });
      assert.equal(response.status, 200);
      const contract = await response.json() as { version: string; contractVersion: string; catalogHash: string; toolNames: string[]; catalog: Record<string, number> };
      assert.ok(contract.version);
      assert.ok(contract.contractVersion);
      assert.match(contract.catalogHash, /^[a-f0-9]{64}$/);
      assert.ok(contract.toolNames.includes("crm_prepare_reconciliation_contact_only_reclassify"));
      assert.ok(contract.toolNames.includes("crm_prepare_lead_archive"));
      assert.ok(contract.toolNames.includes("workspace_get_runtime_diagnostics"));
      const health = await (await fetch(`${f.base}/health`)).json() as { version: string; contractVersion: string; catalogHash: string };
      assert.equal(health.contractVersion, contract.contractVersion);
      assert.equal(health.catalogHash, contract.catalogHash);
    });
    await suite.test("registry separates read tools from low-risk write tools", async () => {
      const { tools } = await root.listTools(); assert.deepEqual(tools.map((tool) => tool.name).sort(), [...assistantToolNames, ...assistantMcpWriteNames, ...assistantMcpConfirmedActionNames].sort());
      const read = new Set<string>(assistantToolNames);
      for (const tool of tools) { assert.equal(tool.annotations?.readOnlyHint, read.has(tool.name)); assert.equal(tool.annotations?.destructiveHint, false); assert.ok(tool.outputSchema); assert.ok(!JSON.stringify(tool.inputSchema).includes('"workspaceId"')); }
      assert.equal(tools.some((tool) => tool.name === "crm_prepare_report_actions"), false);
    });
    await suite.test("all tools execute authorized, bounded reads without exposing raw fields", async () => {
      const args: Record<AssistantToolName, Record<string, unknown>> = {
        workspace_list_accessible: {}, workspace_get_runtime_diagnostics: {}, crm_search_contacts: { term: "synthetic", limit: 1 }, crm_get_contact: { id: contacts[0]!.id }, crm_list_organizations: { limit: 2 }, crm_list_pipelines: { limit: 2 }, crm_list_leads: { limit: 2 }, crm_get_lead: { id: leads[0]!.id }, crm_preview_lead_archive_batch: { items: [{ leadId: leads[0]!.id }] }, crm_get_pipeline_summary: { id: pipes[0]!.id }, crm_list_activities: {}, crm_get_activity: { id: activities[0]!.id }, crm_get_quo_conversation_evidence: { conversationId: randomUUID() }, crm_list_automations: {}, crm_get_automation: { id: randomUUID() }, crm_get_automation_options: {}, crm_list_automation_runs: {}, crm_get_reconciliation_overview: {}, crm_get_reconciliation_config: {}, crm_list_reconciliation_cases: {}, crm_get_reconciliation_case: { id: randomUUID() }, crm_list_reconciliation_duplicates: {}, crm_list_reconciliation_logs: {}, crm_get_contact_operational_timeline: { contactId: contacts[0]!.id, limit: 20 }, crm_get_reconciliation_scan: {}, crm_list_reconciliation_scan_runs: {}, crm_list_reconciliation_changes: {}, crm_list_reconciliation_review: {}, crm_preview_reconciliation_batch: { caseIds: [randomUUID()] }, crm_list_work_requests: {}, crm_get_work_request: { id: randomUUID() }, crm_list_marketing_sequences: {}, crm_get_marketing_sequence: { sequenceId: randomUUID() }, crm_get_marketing_sequence_metrics: { sequenceId: randomUUID() }, crm_preview_marketing_sequence_enrollment: { sequenceId: randomUUID() },
        crm_list_email_campaigns: {}, crm_get_email_campaign: { id: randomUUID() }, crm_estimate_email_campaign: { segmentConfig: { allContacts: true } },
        crm_list_sms_campaigns: {}, crm_get_sms_campaign: { id: randomUUID() }, crm_estimate_sms_campaign: { segmentConfig: { allContacts: true } },
        erp_get_financial_summary: { currency: "BRL", from: "2026-10-01", to: "2026-10-31" }, erp_list_financial_records: { kind: "invoices", currency: "BRL", from: "2026-10-01", to: "2026-10-31" }, erp_search_customers: {}, erp_search_vendors: {}, erp_search_items: {}, erp_list_inventory: { currency: "BRL" }, erp_list_documents: { kind: "quote" }, erp_get_document: { kind: "invoice", id: invoice.id },
      };
      const foreignReads = new Set<AssistantToolName>(["crm_get_quo_conversation_evidence", "crm_get_automation", "crm_get_email_campaign", "crm_get_sms_campaign", "crm_get_reconciliation_case", "crm_get_work_request", "crm_get_marketing_sequence", "crm_get_marketing_sequence_metrics", "crm_preview_marketing_sequence_enrollment"]);
      for (const name of assistantToolNames.filter((name) => !foreignReads.has(name))) {
        const result = await call(root, name, args[name]); assert.ok(!result.isError, `${name}: ${JSON.stringify(result)}`);
        const text = JSON.stringify(result); for (const secret of ["hidden-custom-secret", "hidden-lead-secret", "raw-provider-payload-secret", "tax-secret", "vendor-tax-secret", "invoice-note-secret"]) assert.ok(!text.includes(secret), `${name} leaked a hidden field`);
      }
      for (const [kind, id] of [["quote", quote.id], ["order", order.id], ["expense", expense.id]] as const) assert.ok(!(await call(root, "erp_get_document", { kind, id })).isError);
      const money = await call(root, "erp_list_financial_records", args.erp_list_financial_records);
      assert.ok(JSON.stringify(money).includes("100.10")); assert.ok(!JSON.stringify(money).includes("999.00"));
      assert.ok(!JSON.stringify(await call(root, "erp_search_items")).includes('"costPrice"'));
      assert.ok(item.id);
    });
    await suite.test("known foreign IDs cannot reveal CRM, organization or ERP data", async () => {
      for (const [name, id] of [["crm_get_contact", contacts[2]!.id], ["crm_get_lead", leads[3]!.id], ["crm_get_activity", activities[3]!.id], ["crm_get_pipeline_summary", pipes[3]!.id]] as const) assert.equal((await call(root, name, { id })).isError, true);
      for (const name of ["crm_get_automation", "crm_get_email_campaign", "crm_get_sms_campaign"] as const) assert.equal((await call(root, name, { id: randomUUID() })).isError, true);
      const result = await call(root, "erp_get_document", { kind: "invoice", id: randomUUID() }); assert.equal(result.isError, true);
      const foreignActivity = await call(root, "crm_get_activity", { id: activities[3]!.id });
      assert.ok(!JSON.stringify(foreignActivity).includes("Synthetic foreign"));
      const activityList = await call(root, "crm_list_activities", { limit: 20 });
      assert.ok(!activityList.isError, JSON.stringify(activityList));
      assert.ok(!JSON.stringify(activityList).includes("Synthetic foreign"));
      assert.ok(!JSON.stringify(activityList).includes("Foreign pipeline secret opportunity activity"));
      assert.ok(!JSON.stringify(await call(restricted, "crm_get_lead", { id: leads[0]!.id })).includes("Private other contact"));
    });
    await suite.test("activity MCP contract preserves timestamps, null fields, owner membership and available owner identity", async () => {
      const listed = await call(root, "crm_list_activities", { limit: 10 });
      assert.ok(!listed.isError, JSON.stringify(listed));
      const listPayload = JSON.parse((listed.content[0] as { text: string }).text) as { data: Array<Record<string, unknown>>; page: number; limit: number; total: number; hasMore: boolean };
      assert.equal(listPayload.page, 1);
      assert.equal(listPayload.limit, 10);
      assert.equal(typeof listPayload.total, "number");
      assert.equal(typeof listPayload.hasMore, "boolean");
      const item = listPayload.data.find((row) => row.id === activities[0]!.id);
      assert.ok(item);
      assert.deepEqual(Object.keys(item).sort(), ["createdAt", "dueAt", "endAt", "id", "owner", "ownerMembershipId", "priority", "startAt", "status", "timezone", "title", "type", "updatedAt"].sort());
      assert.equal(item.ownerMembershipId, r.member.membership.id);
      assert.deepEqual(item.owner, { userId: r.member.user.id, name: "Synthetic member" });
      assert.equal(item.dueAt, null);
      assert.equal(item.startAt, null);
      assert.equal(item.endAt, null);
      assert.match(String(item.createdAt), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.match(String(item.updatedAt), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const one = await call(root, "crm_get_activity", { id: activities[0]!.id });
      assert.ok(!one.isError, JSON.stringify(one));
      const data = (JSON.parse((one.content[0] as { text: string }).text) as { data: Record<string, unknown> }).data;
      assert.equal(data.ownerMembershipId, r.member.membership.id);
      assert.deepEqual(data.owner, { userId: r.member.user.id, name: "Synthetic member" });
      assert.equal(data.dueAt, null);
      assert.match(String(data.createdAt), /^\d{4}-\d{2}-\d{2}T/);
      assert.match(String(data.updatedAt), /^\d{4}-\d{2}-\d{2}T/);
    });
    await suite.test("unavailable activity owner is omitted instead of fabricated", async () => {
      const unavailableUser = (await db.insert(s.users).values({ name: "Synthetic unavailable owner", email: `${randomUUID()}@assistant.example.test`, passwordHash: r.member.user.passwordHash }).returning())[0]!;
      const unavailableMembership = (await db.insert(s.workspaceMemberships).values({ userId: unavailableUser.id, workspaceId: f.a, roleId: r.member.membership.roleId, visibilityScope: "self" }).returning())[0]!;
      const unavailableActivity = (await db.insert(s.activities).values({ workspaceId: f.a, ownerMembershipId: unavailableMembership.id, title: "Unavailable owner activity", type: "task" }).returning())[0]!;
      await db.update(s.users).set({ status: "archived", archivedAt: new Date() }).where(eq(s.users.id, unavailableUser.id));
      const one = await call(root, "crm_get_activity", { id: unavailableActivity.id });
      assert.ok(!one.isError, JSON.stringify(one));
      const data = (JSON.parse((one.content[0] as { text: string }).text) as { data: Record<string, unknown> }).data;
      assert.equal(data.ownerMembershipId, unavailableMembership.id);
      assert.equal("owner" in data, false);
      assert.ok(!JSON.stringify(one).includes("Synthetic unavailable owner"));
      const listed = await call(root, "crm_list_activities", { limit: 20 });
      assert.ok(!listed.isError, JSON.stringify(listed));
      const row = (JSON.parse((listed.content[0] as { text: string }).text) as { data: Array<Record<string, unknown>> }).data.find((value) => value.id === unavailableActivity.id);
      assert.ok(row);
      assert.deepEqual(Object.keys(row).sort(), ["createdAt", "dueAt", "endAt", "id", "ownerMembershipId", "priority", "startAt", "status", "timezone", "title", "type", "updatedAt"].sort());
      assert.equal(row.ownerMembershipId, unavailableMembership.id);
      assert.equal("owner" in row, false);
      assert.ok(!JSON.stringify(listed).includes("Synthetic unavailable owner"));
    });
    await suite.test("self capability respects personal audiences and shared-container inheritance", async () => {
      for (const [name, id] of [["crm_get_contact", contacts[1]!.id], ["crm_get_lead", leads[1]!.id], ["crm_get_activity", activities[1]!.id]] as const) assert.equal((await call(restricted, name, { id })).isError, true);
      const deniedActivity = await call(restricted, "crm_get_activity", { id: activities[1]!.id });
      assert.equal(deniedActivity.isError, true);
      assert.ok(!JSON.stringify(deniedActivity).includes("Synthetic other"));
      const restrictedList = await call(restricted, "crm_list_activities", { limit: 20 });
      assert.ok(!restrictedList.isError, JSON.stringify(restrictedList));
      assert.ok(!JSON.stringify(restrictedList).includes("Synthetic other"));
      assert.ok(!JSON.stringify(restrictedList).includes("Synthetic foreign"));
      assert.ok(!(await call(restricted, "crm_get_lead", { id: leads[2]!.id })).isError, "shared pipeline read is inherited, not an assignment ACL");
      assert.equal((await call(readOnly, "crm_get_lead", { id: leads[1]!.id })).isError, true);
      assert.ok(!(await call(readOnly, "crm_get_contact", { id: contacts[1]!.id })).isError);
    });
    await suite.test("invalid arguments, empty results, pagination and schema caps", async () => {
      for (const args of [{ term: "synthetic", limit: 999 }, { term: "x" }, { term: "synthetic", workspaceId: f.b }]) assert.equal((await call(root, "crm_search_contacts", args)).isError, true);
      assert.equal((await call(root, "erp_list_financial_records", { kind: "receivables", currency: "BRL", from: "2026-10-01" })).isError, true);
      const empty = await call(root, "crm_search_contacts", { term: "no-matching-synthetic-name" }); assert.ok(!empty.isError);
      assert.ok(JSON.stringify(empty).includes('"total":0'));
      const page = await call(root, "crm_list_leads", { limit: 1, page: 2 }); assert.ok(!page.isError);
    });
    await suite.test("low-risk MCP writes create notes, activities, automations and ERP drafts", async () => {
      const note = await call(root, "crm_add_lead_note", { leadId: leads[0]!.id, body: "Synthetic MCP note" }); assert.ok(!note.isError, JSON.stringify(note));
      assert.ok((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, leads[0]!.id))).some((row) => row.body === "Synthetic MCP note"));
      const activity = await call(root, "crm_create_activity", { title: "Synthetic MCP activity", leadId: leads[0]!.id, dueAt: new Date(Date.now() + 86_400_000).toISOString() }); assert.ok(!activity.isError, JSON.stringify(activity));
      assert.equal((await db.select().from(s.activities).where(eq(s.activities.title, "Synthetic MCP activity"))).length, 1);
      const automation = await call(root, "crm_create_automation_draft", { name: "Synthetic MCP automation", trigger: { type: "manual" }, actions: [{ type: "create_note", body: "MCP automation note" }] }); assert.ok(!automation.isError, JSON.stringify(automation));
      const flow = (await db.select().from(s.automationFlows).where(eq(s.automationFlows.name, "Synthetic MCP automation")))[0]!; assert.equal(flow.status, "draft"); assert.equal(flow.activatedAt, null);
      const quote = await call(root, "erp_create_quote_draft", { customerId: customer.id, lines: [{ name: "MCP custom line", lineType: "custom", quantity: 2, unitPrice: "25.00" }] }); assert.ok(!quote.isError, JSON.stringify(quote));
      const created = (await db.select().from(s.erpQuotes).where(eq(s.erpQuotes.customerId, customer.id))).find((row) => row.total === "50.00"); assert.ok(created); assert.equal(created.status, "draft");
      const actions = await db.select().from(s.assistantActions).where(eq(s.assistantActions.channel, "mcp")); assert.ok(actions.length >= 4); assert.ok(actions.every((row) => row.status === "applied"));
    });
    await suite.test("repeating an identical low-risk write reuses the durable receipt", async () => {
      const args = { leadId: leads[0]!.id, body: "Idempotent MCP note" };
      const first = await call(root, "crm_add_lead_note", args); assert.ok(!first.isError, JSON.stringify(first));
      const firstActionId = (JSON.parse((first.content[0] as { text: string }).text) as { data: { actionId: string } }).data.actionId;
      const [stored] = await db.select().from(s.assistantActions).where(eq(s.assistantActions.id, firstActionId));
      assert.equal(stored?.status, "applied"); assert.ok(stored?.idempotencyKey);
      const second = await call(root, "crm_add_lead_note", args); assert.ok(!second.isError, JSON.stringify(second));
      const read = (result: Awaited<ReturnType<typeof call>>) => JSON.parse((result.content[0] as { text: string }).text) as { data: { actionId: string; replayed?: boolean } };
      assert.equal(read(first).data.actionId, read(second).data.actionId);
      assert.equal(read(second).data.replayed, true);
      assert.equal((await db.select().from(s.leadNotes).where(and(eq(s.leadNotes.leadId, leads[0]!.id), eq(s.leadNotes.body, "Idempotent MCP note")))).length, 1);
      const receipt = await call(root, "crm_get_confirmed_action", { actionId: read(first).data.actionId }); assert.ok(!receipt.isError, JSON.stringify(receipt));
    });
    await suite.test("a token without the write scope triggers step-up and cannot perform the action", async () => {
      await assert.rejects(() => call(restricted, "crm_add_lead_note", { leadId: leads[0]!.id, body: "Denied MCP note" }), (error: unknown) => error instanceof Error && error.name === "InsufficientScopeError");
      assert.ok(!(await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, leads[0]!.id))).some((row) => row.body === "Denied MCP note"));
    });
    await suite.test("application disablement and membership removal override an unexpired grant", async () => {
      await db.update(s.workspaceApps).set({ status: "disabled" }).where(and(eq(s.workspaceApps.workspaceId, f.a), eq(s.workspaceApps.appKey, "erp")));
      assert.equal((await call(root, "erp_search_items")).isError, true);
      await db.update(s.workspaceApps).set({ status: "enabled" }).where(and(eq(s.workspaceApps.workspaceId, f.a), eq(s.workspaceApps.appKey, "erp")));
      await db.update(s.workspaceMemberships).set({ archivedAt: new Date() }).where(eq(s.workspaceMemberships.id, member.membershipId));
      await assert.rejects(() => call(restricted, "crm_get_contact", { id: contacts[0]!.id }));
    });
    await suite.test("actor/workspace/tool rate limit is shared and audit excludes arguments", async () => {
      const { executeAssistantQuery } = await import("../assistant-query/assistant-query.service.js");
      const actor = { userId: owner.userId, workspaceId: f.a, membershipId: owner.membershipId, scopes: [...assistantScopes], origin: "internal" as const };
      for (let i = 0; i < 30; i++) { try { await executeAssistantQuery(db, actor, "workspace_list_accessible", {}); } catch { /* Existing MCP usage also counts toward this same actor budget. */ } }
      await assert.rejects(() => executeAssistantQuery(db, actor, "workspace_list_accessible", {}), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 429));
      const audit = JSON.stringify(await db.select().from(s.assistantAccessEvents));
      assert.ok(!audit.includes(ownerTokens.access_token)); assert.ok(!audit.includes("raw-provider-payload-secret")); assert.ok(!audit.includes("arguments"));
    });
  } finally { for (const client of clients) await client.close().catch(() => {}); await handler!.close(); server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); await f.close(); }
});
