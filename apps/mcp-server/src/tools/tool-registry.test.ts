import assert from "node:assert/strict";
import test from "node:test";
import { assistantContractDescriptor, assistantMcpConfirmedActionNames, assistantMcpWriteNames, assistantResultSchema, assistantToolNames } from "@scalyns/api-contracts";
import type { WorkspaceApiAdapter } from "../adapters/workspace-api-adapter.js";
import type { McpAuthInfo, McpExecutionContext } from "../context/mcp-context.js";
import { RemoteApiError } from "../security/remote-errors.js";
import { McpToolRegistry } from "./tool-registry.js";

const auth: McpAuthInfo = {
  token: "external-access-token",
  clientId: "synthetic-client",
  scopes: ["crm.contacts.read", "crm.leads.write"],
  expiresAt: Math.floor(Date.now() / 1000) + 600,
  resource: new URL("https://mcp.example.test/mcp"),
  actorId: "synthetic-actor",
};
const context: McpExecutionContext = { actorId: auth.actorId, clientId: auth.clientId, scopes: auth.scopes, correlationId: "synthetic-correlation" };
const result = assistantResultSchema.parse({ data: { ok: true }, truncated: false, sources: [] });
const fakeAdapter = (calls: string[]): WorkspaceApiAdapter => ({
  async query(name) { calls.push(`query:${name}`); return result; },
  async command(name) { calls.push(`command:${name}`); return result; },
});

test("registry preserves the read and low-risk write catalog and dispatches through the adapter", async () => {
  const calls: string[] = [];
  const registry = new McpToolRegistry(fakeAdapter(calls));
  assert.equal(registry.tools.length, assistantToolNames.length + assistantMcpWriteNames.length + assistantMcpConfirmedActionNames.length);
  assert.ok(registry.find("crm_get_contact")?.annotations.readOnlyHint);
  assert.ok(registry.find("crm_prepare_automation_create"));
  assert.ok(registry.find("crm_prepare_automation_activate"));
  assert.ok(registry.find("crm_prepare_email_campaign_create"));
  assert.ok(registry.find("crm_prepare_sms_campaign_create"));
  assert.ok(registry.find("crm_start_reconciliation_scan"));
  assert.ok(registry.find("crm_prepare_reconciliation_config_update"));
  assert.ok(registry.find("crm_prepare_reconciliation_apply_eligible"));
  assert.ok(registry.find("crm_prepare_reconciliation_effect_revert"));
  assert.equal(registry.find("crm_add_lead_note")?.annotations.readOnlyHint, false);
  await registry.execute(registry.find("crm_get_contact")!, { id: "11111111-1111-4111-8111-111111111111" }, auth, context);
  await registry.execute(registry.find("crm_add_lead_note")!, { leadId: "11111111-1111-4111-8111-111111111111", body: "synthetic" }, auth, context);
  assert.deepEqual(calls, ["query:crm_get_contact", "command:crm_add_lead_note"]);
});

test("registry exposes the explicit prepare and apply protocol behind its own scope", async () => {
  const calls: string[] = [];
  const registry = new McpToolRegistry(fakeAdapter(calls));
  const confirmed: McpAuthInfo = { ...auth, scopes: ["crm.actions.write"] };
  const prepare = registry.find("crm_prepare_confirmed_action")!;
  assert.equal(prepare.annotations.idempotentHint, false);
  await registry.execute(prepare, {
    command: "crm_prepare_lead_note",
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    input: { leadId: "22222222-2222-4222-8222-222222222222", body: "Synthetic preview" },
  }, confirmed, context);
  await registry.execute(prepare, {
    command: "crm_prepare_contact_create",
    idempotencyKey: "33333333-3333-4333-8333-333333333333",
    input: { fullName: "Synthetic Contact", primaryEmail: "contact@example.test" },
  }, confirmed, context);
  await registry.execute(prepare, {
    command: "crm_prepare_lead_create",
    idempotencyKey: "44444444-4444-4444-8444-444444444444",
    input: { title: "Synthetic opportunity", pipelineId: "55555555-5555-4555-8555-555555555555", stageId: "66666666-6666-4666-8666-666666666666" },
  }, confirmed, context);
  await registry.execute(registry.find("crm_prepare_lead_create")!, {
    idempotencyKey: "88888888-8888-4888-8888-888888888888",
    input: { title: "Explicit opportunity", pipelineId: "55555555-5555-4555-8555-555555555555", stageId: "66666666-6666-4666-8666-666666666666" },
  }, confirmed, context);
  await registry.execute(registry.find("crm_prepare_lead_note")!, {
    idempotencyKey: "99999999-9999-4999-8999-999999999999",
    input: { leadId: "22222222-2222-4222-8222-222222222222", body: "Explicit note" },
  }, confirmed, context);
  await registry.execute(registry.find("crm_prepare_lead_update")!, {
    idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    input: { leadId: "22222222-2222-4222-8222-222222222222", title: "Renamed opportunity" },
  }, confirmed, context);
  await registry.execute(registry.find("crm_prepare_activity_create")!, {
    idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    input: { title: "Explicit activity", leadId: "22222222-2222-4222-8222-222222222222" },
  }, confirmed, context);
  await registry.execute(registry.find("crm_prepare_automation_create")!, {
    idempotencyKey: "77777777-7777-4777-8777-777777777777",
    input: {
      name: "Synthetic automation",
      trigger: { type: "lead.stage_dwell", pipelineId: "55555555-5555-4555-8555-555555555555", stageId: "66666666-6666-4666-8666-666666666666", days: 60 },
      actions: [
        { type: "move_stage", pipelineId: "88888888-8888-4888-8888-888888888888", stageId: "99999999-9999-4999-8999-999999999999" },
        { type: "enroll_in_sequence", sequenceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      ],
    },
  }, confirmed, context);
  const reconciliation = { ...auth, scopes: ["crm.actions.write"] };
  await registry.execute(registry.find("crm_prepare_reconciliation_case_apply")!, {
    idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    input: { caseId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", expectedVersion: 2 },
  }, reconciliation, context);
  assert.deepEqual(calls, ["command:crm_prepare_confirmed_action", "command:crm_prepare_confirmed_action", "command:crm_prepare_confirmed_action", "command:crm_prepare_lead_create", "command:crm_prepare_lead_note", "command:crm_prepare_lead_update", "command:crm_prepare_activity_create", "command:crm_prepare_automation_create", "command:crm_prepare_reconciliation_case_apply"]);
  await assert.rejects(() => registry.execute(prepare, {
    command: "crm_prepare_lead_note",
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    input: { leadId: "22222222-2222-4222-8222-222222222222", body: "Synthetic preview" },
  }, auth, context), (error: unknown) => error instanceof RemoteApiError && error.code === "permission_denied");
});

test("registry rejects malformed input and missing scopes before reaching the API", async () => {
  const calls: string[] = [];
  const registry = new McpToolRegistry(fakeAdapter(calls));
  await assert.rejects(() => registry.execute(registry.find("crm_get_contact")!, { id: "not-a-uuid" }, auth, context), (error: unknown) => error instanceof RemoteApiError && error.code === "invalid_tool_input");
  await assert.rejects(() => registry.execute(registry.find("crm_prepare_confirmed_action")!, {
    command: "crm_prepare_lead_note",
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    input: { leadId: "22222222-2222-4222-8222-222222222222", body: "Synthetic preview" },
    link_id: "unrecognized-client-field",
  }, { ...auth, scopes: ["crm.actions.write"] }, context), (error: unknown) => error instanceof RemoteApiError && error.code === "invalid_tool_input");
  const noWrite: McpAuthInfo = { ...auth, scopes: ["crm.contacts.read"] };
  await assert.rejects(() => registry.execute(registry.find("crm_add_lead_note")!, { leadId: "11111111-1111-4111-8111-111111111111", body: "synthetic" }, noWrite, context), (error: unknown) => error instanceof RemoteApiError && error.code === "permission_denied");
  assert.deepEqual(calls, []);
});

test("published catalog matches the shared contract and the reclassification tool accepts one or many cases", async () => {
  const calls: string[] = [];
  const registry = new McpToolRegistry(fakeAdapter(calls));
  assert.deepEqual(registry.tools.map((tool) => tool.name).sort(), [...assistantContractDescriptor.tools].sort());
  const tool = registry.find("crm_prepare_reconciliation_contact_only_reclassify")!;
  const actor: McpAuthInfo = { ...auth, scopes: ["crm.actions.write"] };
  for (const size of [1, 8]) {
    await registry.execute(tool, {
      idempotencyKey: crypto.randomUUID(),
      input: { caseIds: Array.from({ length: size }, () => crypto.randomUUID()), limit: size, createContacts: false, reason: "Synthetic contract test" },
    }, actor, context);
  }
  await assert.rejects(() => registry.execute(tool, { idempotencyKey: crypto.randomUUID(), input: { caseIds: "not-an-array" } }, actor, context), (error: unknown) => error instanceof RemoteApiError && error.code === "invalid_tool_input" && error.details[0]?.path === "input.caseIds");
  assert.equal(calls.filter((call) => call === "command:crm_prepare_reconciliation_contact_only_reclassify").length, 2);
});
