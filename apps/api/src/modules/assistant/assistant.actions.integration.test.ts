import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq } from "drizzle-orm";
import { assistantFixture, testDatabaseUrl } from "./assistant.test-support.js";
import type { AssistantCommandName } from "@scalyns/api-contracts";

test("assistant actions: prepare, confirm, discard, permissions and drafts", { skip: !testDatabaseUrl, timeout: 120_000 }, async (suite) => {
  const f = await assistantFixture({ assistantEnabled: true });
  try {
    const { db, schema: s, records: r } = f;
    const { encryptSecret } = await import("../../shared/crypto/secrets.js");
    const { assistantContext } = await import("./assistant.service.js");
    const { availableAssistantCommandNames } = await import("./assistant.commands.js");
    const { prepareAssistantAction } = await import("./assistant-actions.service.js");
    const pipeline = (await db.insert(s.pipelines).values({ workspaceId: f.a, key: `actions-${randomUUID()}`, name: "Actions pipeline", visibility: "workspace", ownerMembershipId: r.owner.membership.id, legacyAccess: false }).returning())[0]!;
    const stage = (await db.insert(s.pipelineStages).values({ workspaceId: f.a, pipelineId: pipeline.id, key: "open", name: "Open", order: 10, type: "open" }).returning())[0]!;
    const lead = (await db.insert(s.leads).values({ workspaceId: f.a, pipelineId: pipeline.id, stageId: stage.id, title: "Synthetic action lead", valueAmount: "120.00", valueCurrency: "BRL", ownerMembershipId: r.owner.membership.id }).returning())[0]!;
    const customer = (await db.insert(s.erpCustomers).values({ workspaceId: f.a, displayName: "Synthetic action customer" }).returning())[0]!;
    const connection = (await db.insert(s.connectorConfigs).values({ workspaceId: f.a, connectorKey: "groq", label: "Synthetic actions AI", enabled: true, status: "connected", credentialTestRequired: false, config: { groq: { apiKey: encryptSecret("synthetic-actions-key", f.env.secretsEncryptionKey) } } }).returning())[0]!;
    await db.insert(s.integrationAppGrants).values(["crm", "erp"].map((appKey) => ({ workspaceId: f.a, connectorConfigId: connection.id, appKey, enabled: true, capabilities: ["ai.chat"] })));
    const owner = await f.login(r.owner);
    const viewer = await f.login(r.viewer);
    const other = await f.login(r.other);
    const actor = { userId: r.owner.user.id, workspaceId: f.a, membershipId: r.owner.membership.id, scopes: [], origin: "internal" as const, allowedApps: ["crm", "erp"] as Array<"crm" | "erp"> };
    async function prepare(name: AssistantCommandName, input: Record<string, unknown>) { return prepareAssistantAction(db, actor, name, input); }
    async function apply(client: Awaited<ReturnType<typeof f.login>>, id: string, version: number) {
      const response = await f.request(client, `/assistant/actions/${id}/apply`, "POST", { version });
      return { response, body: await response.json() as { action?: { status: string; version: number }; message?: string } };
    }

    await suite.test("capabilities expose writes and the command catalog", async () => {
      const response = await f.request(owner, "/assistant/capabilities"); assert.equal(response.status, 200);
      const payload = await response.json() as { readOnly: boolean; connections: Array<{ id: string }> };
      assert.equal(payload.readOnly, false); assert.ok(payload.connections.some((row) => row.id === connection.id));
      const context = await assistantContext(db, actor);
      const names = availableAssistantCommandNames(context.access);
      for (const name of ["crm_prepare_lead_note", "crm_prepare_report_actions", "crm_prepare_automation_draft", "erp_prepare_quote_draft", "erp_prepare_expense_draft"] as const) assert.ok(names.includes(name), name);
    });
    await suite.test("a prepared note is applied once and a replay returns the same receipt", async () => {
      const action = await prepare("crm_prepare_lead_note", { leadId: lead.id, body: "Synthetic confirmed note" });
      assert.equal(action.status, "pending"); assert.ok(action.preview.details.includes("Synthetic confirmed note"));
      const first = await apply(owner, action.id, action.version); assert.equal(first.response.status, 200, JSON.stringify(first.body)); assert.equal(first.body.action?.status, "applied");
      const notes = await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id)); assert.equal(notes.filter((note) => note.body === "Synthetic confirmed note").length, 1);
      const replay = await apply(owner, action.id, action.version); assert.equal(replay.response.status, 200); assert.equal(replay.body.action?.status, "applied");
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).filter((note) => note.body === "Synthetic confirmed note").length, 1);
    });
    await suite.test("MCP confirmed actions persist a preview, deduplicate preparation and require an explicit apply", async () => {
      const { executeAssistantMcpConfirmedAction } = await import("./assistant-actions.service.js");
      const grant = (await db.insert(s.workspaceOauthGrants).values({ providerGrantId: randomUUID(), userId: r.owner.user.id, workspaceId: f.a, membershipId: r.owner.membership.id, clientId: "synthetic-mcp", clientName: "Synthetic MCP", scopes: ["crm.actions.write"] }).returning())[0]!;
      const mcpActor = { ...actor, origin: "mcp" as const, grantId: grant.id, providerGrantId: grant.providerGrantId, scopes: ["crm.actions.write"] };
      const input = {
        command: "crm_prepare_lead_note" as const,
        idempotencyKey: randomUUID(),
        input: { leadId: lead.id, body: "MCP confirmed note" },
      };
      const prepared = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_prepare_confirmed_action", input);
      const action = (prepared.data as { action: { id: string; version: number; status: string } }).action;
      assert.equal(action.status, "pending");
      const replay = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_prepare_confirmed_action", input);
      assert.equal((replay.data as { action: { id: string } }).action.id, action.id);
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).some((note) => note.body === "MCP confirmed note"), false);
      const applied = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
      assert.equal((applied.data as { action: { status: string } }).action.status, "applied");
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).filter((note) => note.body === "MCP confirmed note").length, 1);
    });
    await suite.test("MCP confirmed action batches prepare atomically and apply only the selected items", async () => {
      const { executeAssistantMcpConfirmedAction } = await import("./assistant-actions.service.js");
      const grant = (await db.insert(s.workspaceOauthGrants).values({ providerGrantId: randomUUID(), userId: r.owner.user.id, workspaceId: f.a, membershipId: r.owner.membership.id, clientId: "synthetic-mcp-batch", clientName: "Synthetic MCP batch", scopes: ["crm.actions.write", "crm.communications.read"] }).returning())[0]!;
      const mcpActor = { ...actor, origin: "mcp" as const, grantId: grant.id, providerGrantId: grant.providerGrantId, scopes: ["crm.actions.write", "crm.communications.read"] };
      const input = { actions: [
        { command: "crm_prepare_lead_note" as const, idempotencyKey: randomUUID(), input: { leadId: lead.id, body: "Batch confirmed note" } },
        { command: "crm_prepare_activity_create" as const, idempotencyKey: randomUUID(), input: { leadId: lead.id, title: "Batch confirmed activity" } },
      ] };
      const prepared = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_prepare_confirmed_action_batch", input);
      const actions = (prepared.data as { results: Array<{ action: { id: string; version: number; status: string } }> }).results.map((row) => row.action);
      assert.equal(actions.length, 2); assert.ok(actions.every((action) => action.status === "pending"));
      const applied = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_apply_confirmed_action_batch", { actions: [{ actionId: actions[0]!.id, version: actions[0]!.version }], confirmation: true });
      assert.equal((applied.data as { results: Array<{ action: { status: string } }> }).results[0]!.action.status, "applied");
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).filter((note) => note.body === "Batch confirmed note").length, 1);
      assert.equal((await db.select().from(s.activities).where(eq(s.activities.title, "Batch confirmed activity"))).length, 0);
    });
    await suite.test("the action is actor-scoped and cannot be applied by another member", async () => {
      const action = await prepare("crm_prepare_lead_note", { leadId: lead.id, body: "Private owner action" });
      assert.equal((await f.request(other, `/assistant/actions/${action.id}/apply`, "POST", { version: action.version })).status, 404);
      await assert.rejects(() => prepareAssistantAction(db, { ...actor, userId: r.viewer.user.id, membershipId: r.viewer.membership.id }, "crm_prepare_lead_note", { leadId: lead.id, body: "Denied" }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403));
    });
    await suite.test("discard and expiry never write the note", async () => {
      const discarded = await prepare("crm_prepare_lead_note", { leadId: lead.id, body: "Discarded note" });
      const response = await f.request(owner, `/assistant/actions/${discarded.id}/discard`, "POST", { version: discarded.version }); assert.equal(response.status, 200);
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).some((note) => note.body === "Discarded note"), false);
      const expired = await prepare("crm_prepare_lead_note", { leadId: lead.id, body: "Expired note" });
      await db.update(s.assistantActions).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(s.assistantActions.id, expired.id));
      assert.equal((await f.request(owner, `/assistant/actions/${expired.id}/apply`, "POST", { version: expired.version })).status, 409);
      assert.equal((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).some((note) => note.body === "Expired note"), false);
    });
    await suite.test("lead updates and activity creation/complete use the same executor", async () => {
      const update = await prepare("crm_prepare_lead_update", { leadId: lead.id, title: "Updated synthetic action lead", description: "Updated by assistant" });
      assert.equal((await apply(owner, update.id, update.version)).response.status, 200);
      const updatedLead = (await db.select().from(s.leads).where(eq(s.leads.id, lead.id)))[0]!; assert.equal(updatedLead.title, "Updated synthetic action lead"); assert.equal(updatedLead.description, "Updated by assistant");
      const created = await prepare("crm_prepare_activity_create", { title: "Synthetic assistant activity", leadId: lead.id, dueAt: new Date(Date.now() + 86_400_000).toISOString(), priority: "high" });
      const createdResponse = await apply(owner, created.id, created.version); assert.equal(createdResponse.response.status, 200, JSON.stringify(createdResponse.body));
      const activity = (await db.select().from(s.activities).where(eq(s.activities.title, "Synthetic assistant activity")))[0]!; assert.equal(activity.leadId, lead.id); assert.equal(activity.priority, "high");
      const complete = await prepare("crm_prepare_activity_complete", { activityId: activity.id });
      assert.equal((await apply(owner, complete.id, complete.version)).response.status, 200);
      assert.equal((await db.select().from(s.activities).where(eq(s.activities.id, activity.id)))[0]!.status, "completed");
    });
    await suite.test("pipeline structure is prepared, confirmed and version-checked", async () => {
      const created = await prepare("crm_prepare_pipeline_create", { name: "Assistant structural pipeline", visibility: "workspace" });
      const createResponse = await apply(owner, created.id, created.version); assert.equal(createResponse.response.status, 200, JSON.stringify(createResponse.body));
      const structural = (await db.select().from(s.pipelines).where(eq(s.pipelines.name, "Assistant structural pipeline")))[0]!;
      const stageAction = await prepare("crm_prepare_stage_create", { pipelineId: structural.id, name: "Qualified", order: 30 });
      assert.equal((await apply(owner, stageAction.id, stageAction.version)).response.status, 200);
      const stage = (await db.select().from(s.pipelineStages).where(eq(s.pipelineStages.pipelineId, structural.id)))[0]!;
      const update = await prepare("crm_prepare_stage_update", { stageId: stage.id, order: 10, expectedUpdatedAt: stage.updatedAt.toISOString() });
      assert.equal((await apply(owner, update.id, update.version)).response.status, 200);
      assert.equal((await db.select().from(s.pipelineStages).where(eq(s.pipelineStages.id, stage.id)))[0]!.order, 10);
    });
    await suite.test("automation is created as a draft and never activated", async () => {
      const action = await prepare("crm_prepare_automation_draft", { name: "Synthetic draft automation", trigger: { type: "manual" }, actions: [{ type: "create_note", body: "Automation note" }] });
      const automationResponse = await apply(owner, action.id, action.version); assert.equal(automationResponse.response.status, 200, JSON.stringify(automationResponse.body));
      const flow = (await db.select().from(s.automationFlows).where(eq(s.automationFlows.name, "Synthetic draft automation")))[0]!; assert.equal(flow.status, "draft"); assert.equal(flow.activatedAt, null);
    });
    await suite.test("a full automation definition can include lost, wait, branch and cross-pipeline move", async () => {
      const followUp = (await db.insert(s.pipelines).values({ workspaceId: f.a, key: `follow-${randomUUID()}`, name: "Assistant follow up", purpose: "customers", visibility: "workspace", ownerMembershipId: r.owner.membership.id, legacyAccess: false }).returning())[0]!;
      const followStage = (await db.insert(s.pipelineStages).values({ workspaceId: f.a, pipelineId: followUp.id, key: "active", name: "Active", order: 10, type: "open" }).returning())[0]!;
      const action = await prepare("crm_prepare_automation_draft", {
        name: "Synthetic full automation",
        definition: {
          version: 2,
          trigger: { type: "lead.status_changed", status: "lost" },
          conditions: { match: "all", rules: [{ field: "lead.status", operator: "equals", value: "lost" }] },
          steps: [
            { id: "wait", type: "wait", config: { minutes: 60 } },
            { id: "branch", type: "branch", config: { conditions: { match: "all", rules: [] }, then: [{ id: "note", type: "create_note", config: { body: "Lost branch" } }], else: [] } },
            { id: "move", type: "move_stage", config: { pipelineId: followUp.id, stageId: followStage.id } },
          ],
        },
      });
      const response = await apply(owner, action.id, action.version); assert.equal(response.response.status, 200, JSON.stringify(response.body));
      const flow = (await db.select().from(s.automationFlows).where(eq(s.automationFlows.name, "Synthetic full automation")))[0]!;
      assert.equal(flow.status, "draft"); assert.equal(flow.triggerType, "lead.status_changed"); assert.equal((flow.definition as { steps: unknown[] }).steps.length, 3);
    });
    await suite.test("the concise automation input supports stage dwell", async () => {
      const action = await prepare("crm_prepare_automation_draft", {
        actions: [{ type: "create_note", body: "Dwell threshold reached" }],
        name: "Synthetic stage dwell automation",
        trigger: { type: "lead.stage_dwell", pipelineId: pipeline.id, stageId: stage.id, days: 60 },
      });
      assert.equal((await apply(owner, action.id, action.version)).response.status, 200);
      const flow = (await db.select().from(s.automationFlows).where(eq(s.automationFlows.name, "Synthetic stage dwell automation")))[0]!;
      assert.equal(flow.triggerType, "lead.stage_dwell");
      assert.deepEqual((flow.definition as { trigger: unknown }).trigger, { type: "lead.stage_dwell", pipelineId: pipeline.id, stageId: stage.id, days: 60 });
    });
    await suite.test("email template creation sanitizes HTML and stays a draft", async () => {
      const action = await prepare("crm_prepare_email_template_create", {
        name: "Synthetic safe template",
        subject: "Hello {{contact.firstName}}",
        htmlBody: "<p>Hello {{contact.firstName}}</p><script>alert(1)</script><img src=x onerror=alert(2)><a href=\"javascript:alert(3)\">bad</a><a href=\"https://example.test\">ok</a>{{unsubscribeUrl}}",
        variables: ["contact.firstName", "unsubscribeUrl"],
      });
      const response = await apply(owner, action.id, action.version); assert.equal(response.response.status, 200, JSON.stringify(response.body));
      const template = (await db.select().from(s.emailTemplates).where(eq(s.emailTemplates.name, "Synthetic safe template")))[0]!;
      assert.equal(template.status, "draft");
      assert.ok(!template.htmlBody?.includes("<script"));
      assert.ok(!template.htmlBody?.includes("onerror"));
      assert.ok(!template.htmlBody?.includes("javascript:"));
      assert.ok(template.htmlBody?.includes("https://example.test"));
      assert.ok(template.htmlBody?.includes("{{unsubscribeUrl}}"));
      const update = await prepare("crm_prepare_email_template_update", { templateId: template.id, subject: "Updated subject", htmlBody: "<p>Updated</p>{{unsubscribeUrl}}" });
      assert.equal((await apply(owner, update.id, update.version)).response.status, 200);
      const updated = (await db.select().from(s.emailTemplates).where(eq(s.emailTemplates.id, template.id)))[0]!; assert.equal(updated.subject, "Updated subject");
      const archive = await prepare("crm_prepare_email_template_archive", { templateId: template.id });
      assert.equal((await apply(owner, archive.id, archive.version)).response.status, 200);
      assert.equal((await db.select().from(s.emailTemplates).where(eq(s.emailTemplates.id, template.id)))[0]!.status, "archived");
    });
    await suite.test("marketing sequence and enrollment actions are prepared and applied", async () => {
      const account = (await db.insert(s.emailAccounts).values({ workspaceId: f.a, type: "marketing", provider: "smtp_imap", email: "sequence@example.test", status: "connected", smtpHost: "smtp.example.test", smtpPort: 587, smtpSecure: false, smtpUsername: "synthetic", smtpPassword: "synthetic-password" }).returning())[0]!;
      const template = (await db.insert(s.emailTemplates).values({ workspaceId: f.a, name: "Synthetic sequence template", subject: "Hello {{contact.firstName}}", htmlBody: "<p>Hello</p><a href=\"{{unsubscribeUrl}}\">Unsubscribe</a>", textBody: "Hello {{unsubscribeUrl}}", status: "active" }).returning())[0]!;
      const create = await prepare("crm_prepare_marketing_sequence_create", {
        emailAccountId: account.id,
        eligibilityPipelineId: pipeline.id,
        eligibilityStageId: stage.id,
        name: "Synthetic assistant sequence",
        steps: [{ dayOffset: 0, stepNo: 1, templateId: template.id }],
        timezone: "UTC",
      });
      assert.equal((await apply(owner, create.id, create.version)).response.status, 200);
      const sequence = (await db.select().from(s.marketingSequences).where(eq(s.marketingSequences.name, "Synthetic assistant sequence")))[0]!;
      assert.equal(sequence.status, "draft");
      const activate = await prepare("crm_prepare_marketing_sequence_activate", { sequenceId: sequence.id });
      assert.equal((await apply(owner, activate.id, activate.version)).response.status, 200);
      const automation = await prepare("crm_prepare_automation_draft", {
        actions: [{ type: "enroll_in_sequence", sequenceId: sequence.id }],
        name: "Synthetic sequence enrollment automation",
        trigger: { type: "lead.moved", pipelineId: pipeline.id, stageId: stage.id },
      });
      assert.equal((await apply(owner, automation.id, automation.version)).response.status, 200);
      const flow = (await db.select().from(s.automationFlows).where(eq(s.automationFlows.name, "Synthetic sequence enrollment automation")))[0]!;
      assert.equal(flow.triggerType, "lead.moved");
      assert.equal((flow.definition as { steps: Array<{ type: string }> }).steps[0]!.type, "enroll_in_sequence");
    });
    await suite.test("ERP quote draft calculates totals on the server", async () => {
      const action = await prepare("erp_prepare_quote_draft", { customerId: customer.id, lines: [{ name: "Synthetic service", lineType: "custom", quantity: 2, unitPrice: "50.10" }] });
      assert.ok(action.preview.details.some((detail) => detail.includes("100.20")));
      const response = await apply(owner, action.id, action.version); assert.equal(response.response.status, 200);
      const quote = (await db.select().from(s.erpQuotes).where(eq(s.erpQuotes.customerId, customer.id)))[0]!; assert.equal(quote.status, "draft"); assert.equal(quote.total, "100.20");
    });
    await suite.test("ERP order, invoice and expense drafts stay unposted", async () => {
      const orderAction = await prepare("erp_prepare_order_draft", { customerId: customer.id, lines: [{ name: "Synthetic order line", lineType: "custom", unitPrice: "10.00" }] });
      assert.equal((await apply(owner, orderAction.id, orderAction.version)).response.status, 200);
      const order = (await db.select().from(s.erpOrders).where(eq(s.erpOrders.customerId, customer.id)))[0]!; assert.equal(order.status, "draft");
      const invoiceAction = await prepare("erp_prepare_invoice_draft", { customerId: customer.id, lines: [{ name: "Synthetic invoice line", lineType: "custom", unitPrice: "12.00" }] });
      assert.equal((await apply(owner, invoiceAction.id, invoiceAction.version)).response.status, 200);
      const invoice = (await db.select().from(s.erpInvoices).where(eq(s.erpInvoices.customerId, customer.id)))[0]!; assert.equal(invoice.status, "draft");
      const expenseAction = await prepare("erp_prepare_expense_draft", { description: "Synthetic draft expense", amount: "25.50" });
      assert.equal((await apply(owner, expenseAction.id, expenseAction.version)).response.status, 200);
      const expense = (await db.select().from(s.erpExpenses).where(eq(s.erpExpenses.description, "Synthetic draft expense")))[0]!; assert.equal(expense.status, "draft");
    });
    await suite.test("the chat prepares an action and returns it for confirmation", async () => {
      const originalFetch = globalThis.fetch; let providerRequests = 0;
      suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith(f.base)) return originalFetch(input, init);
        assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
        providerRequests += 1;
        const frames = providerRequests === 1 ? [
          { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_action", function: { name: "crm_prepare_lead_note", arguments: JSON.stringify({ leadId: lead.id, body: "Chat prepared note" }) } }] } }] },
          { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
          { choices: [], usage: { total_tokens: 100 } },
        ] : [
          { choices: [{ delta: { content: "Prepared for confirmation." } }] },
          { choices: [{ delta: {}, finish_reason: "stop" }] },
          { choices: [], usage: { total_tokens: 40 } },
        ];
        return new Response(`${frames.map((frame) => `data: ${JSON.stringify(frame)}\n`).join("\n")}\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } });
      });
      try {
        const created = await f.request(owner, "/assistant/conversations", "POST", { title: "Action chat" }); assert.equal(created.status, 200);
        const conversationId = ((await created.json()) as { conversation: { id: string } }).conversation.id;
        const turn = await f.request(owner, `/assistant/conversations/${conversationId}/messages`, "POST", { text: "Add a note to the synthetic lead", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId: randomUUID() });
        const text = await turn.text(); assert.equal(turn.status, 200, text); assert.ok(text.includes("crm_prepare_lead_note")); assert.ok(text.includes("\"status\":\"pending\"")); assert.equal(providerRequests, 2);
        const history = await f.request(owner, `/assistant/conversations/${conversationId}`); assert.equal(history.status, 200);
        const payload = await history.json() as { messages: Array<{ actions: Array<{ id: string; tool: string; version: number }> }> };
        const actions = payload.messages.at(-1)!.actions; assert.equal(actions.length, 1); assert.equal(actions[0]!.tool, "crm_prepare_lead_note");
        const applied = await apply(owner, actions[0]!.id, actions[0]!.version); assert.equal(applied.response.status, 200);
        assert.ok((await db.select().from(s.leadNotes).where(eq(s.leadNotes.leadId, lead.id))).some((note) => note.body === "Chat prepared note"));
      } finally { suite.mock.restoreAll(); }
    });
    assert.ok(!f.logs.join(" ").includes("synthetic-actions-key"));
    assert.ok(viewer.cookie);
  } finally { await f.close(); }
});
