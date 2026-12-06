import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { assistantFixture, testDatabaseUrl } from "../assistant/assistant.test-support.js";

test("native reconciliation: durable events, identity ambiguity, assisted proposals, idempotent apply and tenant isolation", { skip: !testDatabaseUrl, timeout: 180_000 }, async (suite) => {
  const f = await assistantFixture({ internalJobToken: "reconciliation-test-internal-token" });
  const { applyReconciliationCase, getReconciliationCase, getReconciliationConfig, listReconciliationCases, listReconciliationChanges, processReconciliationEvent, revertReconciliationEffect, updateReconciliationConfig } = await import("./reconciliation.service.js");
  const { claimReconciliationEvent, recordReconciliationEvent } = await import("./reconciliation.events.js");
  const { runRequestedReconciliationScans, scanWorkspace } = await import("./reconciliation.scan.js");
  const { executeAssistantMcpConfirmedAction, executeAssistantMcpWrite } = await import("../assistant/assistant-actions.service.js");
  const { executeAssistantQuery } = await import("../assistant-query/assistant-query.service.js");
  const { claimReconciliationScanRun, finishReconciliationScanRun, getReconciliationScanRun, heartbeatReconciliationScanRun, requestReconciliationScan } = await import("./reconciliation.runs.js");
  const { db, schema, a, b, records, request, login } = f;
  const owner = { membershipId: records.owner.membership.id, userId: records.owner.user.id, workspaceId: a };
  const foreign = { membershipId: records.foreign.membership.id, userId: records.foreign.user.id, workspaceId: b };
  async function mcpActor(scopes = ["crm.actions.write"]) {
    const providerGrantId = `grant-${randomUUID()}`;
    const grant = (await db.insert(schema.workspaceOauthGrants).values({ providerGrantId, userId: owner.userId, workspaceId: a, membershipId: owner.membershipId, clientId: `synthetic-${randomUUID()}`, clientName: "Synthetic MCP", scopes }).returning())[0]!;
    return { ...owner, scopes, origin: "mcp" as const, providerGrantId, grantId: grant.id };
  }

  const pipeline = (await db.insert(schema.pipelines).values({ workspaceId: a, name: "Sales", key: "sales", purpose: "sales", isDefault: true, visibility: "workspace", ownerMembershipId: records.owner.membership.id, legacyAccess: true, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
  const stage = (await db.insert(schema.pipelineStages).values({ workspaceId: a, pipelineId: pipeline.id, name: "New", key: "new", order: 1, type: "open" }).returning())[0]!;
  const foreignPipeline = (await db.insert(schema.pipelines).values({ workspaceId: b, name: "Foreign", key: "sales", purpose: "sales", isDefault: true, visibility: "workspace", ownerMembershipId: records.foreign.membership.id, legacyAccess: true, createdByMembershipId: records.foreign.membership.id }).returning())[0]!;
  const foreignStage = (await db.insert(schema.pipelineStages).values({ workspaceId: b, pipelineId: foreignPipeline.id, name: "New", key: "new", order: 1, type: "open" }).returning())[0]!;

  const slack = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "slack", label: "Synthetic Slack", enabled: true, status: "connected", config: {} }).returning())[0]!;
  await db.insert(schema.integrationAppGrants).values({ workspaceId: a, connectorConfigId: slack.id, appKey: "crm", enabled: true, capabilities: ["slack.receive"] });
  await updateReconciliationConfig(db, a, { enabled: true, mode: "assisted", rules: { maxFirstStageCards: 50 } });

  await suite.test("worker heartbeat feeds the runtime diagnostics tool", async () => {
    const response = await fetch(`${f.base}/internal/jobs/worker-heartbeat`, {
      method: "POST",
      headers: { authorization: `Bearer ${f.env.internalJobToken}`, "content-type": "application/json" },
      body: JSON.stringify({ workerName: "synthetic-worker", version: "1.17.0-rc.3", build: "synthetic-build", status: "ok", metadata: { synthetic: true } }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const actor = await mcpActor(["workspace.memberships.read"]);
    const diagnostics = await executeAssistantQuery(db, actor, "workspace_get_runtime_diagnostics", {});
    const data = diagnostics.data as { api: { version: string }; contract: { version: string; catalogHash: string }; workers: Array<{ workerName: string; version: string; stale: boolean }> };
    assert.ok(data.api.version);
    assert.match(data.contract.catalogHash, /^[a-f0-9]{64}$/);
    assert.ok(data.workers.some((worker) => worker.workerName === "synthetic-worker" && worker.version === "1.17.0-rc.3" && worker.stale === false));
  });

  await suite.test("duplicate webhook delivery persists one event and one assisted case without creating a card", async () => {
    const messageTs = `${Date.now()}.000001`;
    const payload = {
      teamId: "T-SYNTHETIC", channelId: "C-SYNTHETIC", messageTs, userId: "U-SYNTHETIC",
      text: "Novo serviço\nNome: Synthetic Caller\nTelefone: +1 617 555 0199",
      contact: { fullName: "Synthetic Caller", phone: "+1 617 555 0199", email: "caller@assistant.example.test", customFields: {}, address: {} },
      lead: { title: "Synthetic Caller", description: "New cleaning request", source: "Slack", tags: [], customFields: {} },
      pipelineId: pipeline.id, stageId: stage.id,
    };
    const first = await recordReconciliationEvent(db, { workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: `Ev-SYNTHETIC-${messageTs}`, eventType: "slack.inbound_message", entityType: "communication", externalEntityId: messageTs, occurredAt: new Date(), payload });
    const duplicate = await recordReconciliationEvent(db, { workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: `Ev-SYNTHETIC-${messageTs}`, eventType: "slack.inbound_message", entityType: "communication", externalEntityId: messageTs, occurredAt: new Date(), payload });
    assert.equal(first.duplicate, false);
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.event.id, first.event.id);

    const processed = await processReconciliationEvent(db, a, {
      id: first.event.id, workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: first.event.externalEventId,
      eventType: first.event.eventType, externalEntityId: first.event.externalEntityId, occurredAt: first.event.occurredAt, payload: first.event.payload,
    });
    assert.equal(processed.cases.length, 1);
    const cases = await listReconciliationCases(db, a, { caseType: "new_slack_opportunity" });
    assert.equal(cases.total, 1);
    assert.equal(cases.cases[0]!.status, "open");
    const cards = await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, a), eq(schema.leads.title, "Synthetic Caller")));
    assert.equal(cards.length, 0);

    const applied = await applyReconciliationCase(db, a, cases.cases[0]!.id, owner, { expectedVersion: cases.cases[0]!.version });
    assert.equal(applied.replayed, false);
    const replay = await applyReconciliationCase(db, a, cases.cases[0]!.id, owner, { expectedVersion: cases.cases[0]!.version });
    assert.equal(replay.replayed, true);
    assert.equal(replay.effect!.id, applied.effect!.id);
    const created = await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, a), eq(schema.leads.id, applied.effect!.resourceId!)));
    assert.equal(created.length, 1);
  });

  await suite.test("ambiguous phone identity produces a critical manual-review case and never selects a contact", async () => {
    const phone = "+1 (617) 555-0188";
    const contactRows = await db.insert(schema.contacts).values([
      { workspaceId: a, type: "person", fullName: "Duplicate A", primaryPhone: phone, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
      { workspaceId: a, type: "person", fullName: "Duplicate B", primaryPhone: phone, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
    ]).returning();
    const event = await recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: `Ev-AMBIGUOUS-${randomUUID()}`,
      eventType: "slack.inbound_message", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { text: "Preciso de orçamento", channelId: "C", messageTs: randomUUID(), pipelineId: pipeline.id, stageId: stage.id, contact: { fullName: "Duplicate", phone, customFields: {}, address: {} }, lead: { title: "Ambiguous", customFields: {}, tags: [] } },
    });
    await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    const cases = await listReconciliationCases(db, a, { caseType: "identity_ambiguity" });
    assert.equal(cases.total, 1);
    assert.equal(cases.cases[0]!.severity, "critical");
    assert.equal(cases.cases[0]!.confidence, 40);
    assert.deepEqual(new Set(cases.cases[0]!.conflicts.map((row) => row.contactId)), new Set(contactRows.map((row) => row.id)));
  });

  await suite.test("Quo conversation without commercial intent preserves an existing contact without proposing an opportunity", async () => {
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "Quo Contact Only", primaryEmail: `quo-contact-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const quo = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "quo", label: "Synthetic Quo", enabled: true, status: "connected", config: {} }).returning())[0]!;
    const event = await recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: `quo:conversation:${randomUUID()}`,
      eventType: "quo.conversation_observed", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { conversationId: randomUUID(), email: contact.primaryEmail, body: "Olá, só queria atualizar meus dados.", pipelineId: pipeline.id, stageId: stage.id },
    });
    await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    const cases = await listReconciliationCases(db, a, { caseType: "quo_intent_review" });
    const found = cases.cases.find((row) => row.contactId === contact.id)!;
    assert.equal(found.caseClass, "contact_only");
    assert.equal((found.proposal as { action: string }).action, "manual_review");
    const cards = await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, a), eq(schema.leads.primaryContactId, contact.id)));
    assert.equal(cards.length, 0);
    const providerGrantId = `grant-${randomUUID()}`;
    const grant = (await db.insert(schema.workspaceOauthGrants).values({ providerGrantId, userId: owner.userId, workspaceId: a, membershipId: owner.membershipId, clientId: "synthetic-mcp-client", clientName: "Synthetic MCP", scopes: ["crm.actions.write"] }).returning())[0]!;
    const mcpActor = { userId: owner.userId, membershipId: owner.membershipId, workspaceId: a, scopes: ["crm.actions.write"], origin: "mcp" as const, providerGrantId, grantId: grant.id };
    const prepared = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_prepare_reconciliation_contact_only_reclassify", {
      idempotencyKey: randomUUID(), input: { caseIds: [found.id], limit: 1, createContacts: false },
    });
    const action = (prepared.data as { action: { id: string; version: number; status: string } }).action;
    assert.equal(action.status, "pending");
    const applied = await executeAssistantMcpConfirmedAction(db, mcpActor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    assert.equal((applied.data as { action: { status: string } }).action.status, "applied");
    assert.equal((await getReconciliationCase(db, a, found.id)).case.status, "resolved");
  });

  await suite.test("MCP contact-only reclassification accepts multiple cases without creating opportunities", async () => {
    const quo = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "quo", label: "Multi Quo", enabled: true, status: "connected", config: {} }).returning())[0]!;
    const contacts = await db.insert(schema.contacts).values(Array.from({ length: 8 }, (_, index) => ({ workspaceId: a, type: "person" as const, fullName: `Multi Quo ${index}`, primaryEmail: `multi-${index}-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }))).returning();
    for (const [index, contact] of contacts.entries()) {
      const event = await recordReconciliationEvent(db, {
        workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: `quo:multi:${randomUUID()}`,
        eventType: "quo.conversation_observed", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(Date.now() + index),
        payload: { conversationId: randomUUID(), email: contact.primaryEmail, body: "Olá, apenas atualizando meus dados.", pipelineId: pipeline.id, stageId: stage.id },
      });
      await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    }
    const contactIds = new Set(contacts.map((row) => row.id));
    const cases = (await listReconciliationCases(db, a, { caseType: "quo_intent_review", limit: 200 })).cases.filter((row) => row.contactId && contactIds.has(row.contactId));
    assert.equal(cases.length, 8);
    const actor = await mcpActor();
    const prepared = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_reconciliation_contact_only_reclassify", { idempotencyKey: randomUUID(), input: { caseIds: cases.map((row) => row.id), limit: 8, createContacts: false, reason: "Synthetic batch reclassification" } });
    const action = (prepared.data as { action: { id: string; version: number } }).action;
    await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    for (const row of cases) assert.equal((await getReconciliationCase(db, a, row.id)).case.status, "resolved");
    assert.equal((await db.select().from(schema.leads).where(and(eq(schema.leads.workspaceId, a), inArray(schema.leads.primaryContactId, contacts.map((row) => row.id))))).length, 0);
  });

  await suite.test("MCP archive and restore are reversible and do not change commercial status", async () => {
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "Archive Customer", primaryEmail: `archive-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const lead = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "Reversible archive opportunity", status: "open", recordKind: "opportunity", primaryContactId: contact.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const actor = await mcpActor();
    const archived = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_lead_archive", { idempotencyKey: randomUUID(), input: { leadId: lead.id, reason: "Synthetic reversible archive" } });
    const archiveAction = (archived.data as { action: { id: string; version: number; status: string } }).action;
    assert.equal(archiveAction.status, "pending");
    assert.equal((await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id)))[0]!.archivedAt, null);
    await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: archiveAction.id, version: archiveAction.version, confirmation: true });
    const archivedRow = (await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id)))[0]!;
    assert.ok(archivedRow.archivedAt);
    assert.equal(archivedRow.status, "open");
    assert.equal(archivedRow.lostReason, null);
    assert.equal(archivedRow.closedAt, null);
    const restored = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_lead_restore", { idempotencyKey: randomUUID(), input: { leadId: lead.id, reason: "Synthetic restore" } });
    const restoreAction = (restored.data as { action: { id: string; version: number } }).action;
    await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: restoreAction.id, version: restoreAction.version, confirmation: true });
    assert.equal((await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id)))[0]!.archivedAt, null);
  });

  await suite.test("archive blocks customers and opportunities with an active scheduled service", async () => {
    const customer = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "Protected Customer", primaryEmail: `protected-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const customerLead = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "Customer record", status: "won", recordKind: "customer", primaryContactId: customer.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const activeLead = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "Active service opportunity", status: "open", recordKind: "opportunity", primaryContactId: customer.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    await db.insert(schema.crmServices).values({ workspaceId: a, provider: "jobber", sourceEntity: "visit", externalId: `visit-${randomUUID()}`, leadId: activeLead.id, contactId: customer.id, title: "Scheduled service", status: "scheduled", scheduledAt: new Date(), countsAsService: true });
    const actor = await mcpActor();
    await assert.rejects(() => executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_lead_archive", { idempotencyKey: randomUUID(), input: { leadId: customerLead.id, reason: "Synthetic block" } }), (error: unknown) => error instanceof Error && error.message === "lead_customer_archive_blocked");
    await assert.rejects(() => executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_lead_archive", { idempotencyKey: randomUUID(), input: { leadId: activeLead.id, reason: "Synthetic block" } }), (error: unknown) => error instanceof Error && error.message === "lead_active_service_archive_blocked");
    assert.equal((await db.select().from(schema.leads).where(eq(schema.leads.id, customerLead.id)))[0]!.archivedAt, null);
  });

  await suite.test("MCP batch archive previews, archives eligible items and reports per-record results", async () => {
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "Batch Archive", primaryEmail: `batch-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const eligible = await db.insert(schema.leads).values(Array.from({ length: 2 }, (_, index) => ({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: `Batch eligible ${index}`, status: "open", recordKind: "opportunity" as const, primaryContactId: contact.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }))).returning();
    const customer = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "Batch customer", status: "won", recordKind: "customer", primaryContactId: contact.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const actor = await mcpActor(["crm.actions.write", "crm.leads.read", "crm.contacts.read", "crm.activities.read"]);
    const items = [...eligible.map((row) => ({ leadId: row.id })), { leadId: customer.id }];
    const preview = await executeAssistantQuery(db, actor, "crm_preview_lead_archive_batch", { items });
    assert.equal((preview.data as { eligible: number }).eligible, 2);
    assert.equal((preview.data as { blocked: number }).blocked, 1);
    const prepared = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_lead_archive_batch", { idempotencyKey: randomUUID(), input: { items, reason: "Synthetic batch archive" } });
    const action = (prepared.data as { action: { id: string; version: number } }).action;
    const applied = await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    const result = (applied.data as { action: { result: { results?: Array<{ leadId: string; archived: boolean }> } } }).action.result;
    assert.equal(result.results?.filter((row) => row.archived).length, 2);
    assert.equal(result.results?.filter((row) => !row.archived).length, 1);
    for (const lead of eligible) assert.ok((await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id)))[0]!.archivedAt);
    assert.equal((await db.select().from(schema.leads).where(eq(schema.leads.id, customer.id)))[0]!.archivedAt, null);
  });

  await suite.test("MCP activity archive and cancel preserve completion state", async () => {
    const archiveTarget = (await db.insert(schema.activities).values({ workspaceId: a, title: "Archive activity", type: "task", status: "pending", priority: "medium", ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id, timezone: "UTC" }).returning())[0]!;
    const cancelTarget = (await db.insert(schema.activities).values({ workspaceId: a, title: "Cancel activity", type: "task", status: "pending", priority: "medium", ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id, timezone: "UTC" }).returning())[0]!;
    const actor = await mcpActor();
    for (const [tool, activity, expectedStatus] of [["crm_prepare_activity_archive", archiveTarget, "archived"], ["crm_prepare_activity_cancel", cancelTarget, "canceled"]] as const) {
      const prepared = await executeAssistantMcpConfirmedAction(db, actor, tool, { idempotencyKey: randomUUID(), input: { activityId: activity.id, expectedVersion: activity.version, reason: "Synthetic maintenance" } });
      const action = (prepared.data as { action: { id: string; version: number } }).action;
      await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
      const row = (await db.select().from(schema.activities).where(eq(schema.activities.id, activity.id)))[0]!;
      assert.equal(row.status, expectedStatus);
      assert.equal(row.completedAt, null);
      assert.equal(row.completedByMembershipId, null);
    }
  });

  await suite.test("MCP dismissal closes an invalid reconciliation case without applying it", async () => {
    const quo = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "quo", label: "Dismiss Quo", enabled: true, status: "connected", config: {} }).returning())[0]!;
    const event = await recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: `quo:dismiss:${randomUUID()}`,
      eventType: "quo.conversation_observed", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { conversationId: randomUUID(), phone: "+16175559999", body: "Olá, apenas uma atualização.", pipelineId: pipeline.id, stageId: stage.id },
    });
    await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: quo.id, provider: "quo", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    const cases = await listReconciliationCases(db, a, { caseType: "quo_contact_only" });
    const target = cases.cases.find((row) => row.status === "open")!;
    assert.ok(target);
    const actor = await mcpActor();
    const prepared = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_reconciliation_case_dismiss", { idempotencyKey: randomUUID(), input: { caseId: target.id, expectedVersion: target.version, reason: "Synthetic invalid case" } });
    const action = (prepared.data as { action: { id: string; version: number } }).action;
    await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    assert.equal((await getReconciliationCase(db, a, target.id)).case.status, "dismissed");
  });

  await suite.test("missing due date remains absent and repeated scans do not invent a date", async () => {
    const activity = (await db.insert(schema.activities).values({ workspaceId: a, title: "Synthetic pending without due date", type: "task", status: "pending", priority: "medium", ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id, timezone: "UTC" }).returning())[0]!;
    await scanWorkspace(db, a);
    const cases = await listReconciliationCases(db, a, { caseType: "activity_missing_due_date" });
    const found = cases.cases.find((row) => row.activityId === activity.id)!;
    assert.ok(found);
    assert.equal((found.proposal as { action: string }).action, "manual_review");
    assert.equal((found.evidence[0] as Record<string, unknown>).dueAt, null);
    const snapshot = JSON.stringify(found.proposal);
    await scanWorkspace(db, a);
    const after = await listReconciliationCases(db, a, { caseType: "activity_missing_due_date" });
    const again = after.cases.find((row) => row.activityId === activity.id)!;
    assert.equal(JSON.stringify(again.proposal), snapshot);
    const [current] = await db.select().from(schema.activities).where(eq(schema.activities.id, activity.id));
    assert.equal(current!.dueAt, null);
    const applied = await applyReconciliationCase(db, a, found.id, owner, { expectedVersion: found.version });
    assert.equal(applied.replayed, false);
    const [resolvedActivity] = await db.select().from(schema.activities).where(eq(schema.activities.id, activity.id));
    assert.equal(resolvedActivity!.dueAt, null);
  });

  await suite.test("accepted Jobber quote creates review evidence without moving the opportunity", async () => {
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "Quote Customer", primaryEmail: `quote-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const lead = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "Quote opportunity", primaryContactId: contact.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const jobber = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "jobber", label: "Synthetic Jobber", enabled: true, status: "connected", config: {} }).returning())[0]!;
    const event = await recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: jobber.id, provider: "jobber", externalEventId: `jobber:quote:${randomUUID()}`,
      eventType: "jobber.quote_observed", entityType: "jobber_quote", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { quoteId: randomUUID(), quoteNumber: "Q-1", status: "accepted", acceptedAt: new Date().toISOString(), clientId: "jobber-client-1", email: contact.primaryEmail, phone: null },
    });
    await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: jobber.id, provider: "jobber", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    const cases = await listReconciliationCases(db, a, { caseType: "quote_accepted_review" });
    assert.equal(cases.total, 1);
    assert.equal((cases.cases[0]!.proposal as { action: string }).action, "flag_lead_review");
    const [unchanged] = await db.select().from(schema.leads).where(eq(schema.leads.id, lead.id));
    assert.equal(unchanged!.stageId, stage.id);
    assert.equal(unchanged!.status, "open");
  });

  await suite.test("concurrent claims never lease the same event twice", async () => {
    const events = await Promise.all([1, 2].map((index) => recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: `Ev-CLAIM-${randomUUID()}-${index}`,
      eventType: "slack.inbound_message", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { text: "claim", contact: { fullName: "Claim", customFields: {}, address: {} }, lead: { title: "Claim", customFields: {}, tags: [] }, pipelineId: pipeline.id, stageId: stage.id },
    })));
    const claimed = await Promise.all([claimReconciliationEvent(db), claimReconciliationEvent(db)]);
    const ids = claimed.filter(Boolean).map((row) => row!.event.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(events.every((event) => event.event.id));
  });

  await suite.test("exact duplicate contacts merge; shared secondary e-mail with different names does not", async () => {
    const email = `duplicate-${randomUUID()}@assistant.example.test`;
    const rows = await db.insert(schema.contacts).values([
      { workspaceId: a, type: "person", fullName: "Duplicate Contact", primaryEmail: email, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
      { workspaceId: a, type: "person", fullName: "  duplicate   CONTACT ", primaryEmail: email.toUpperCase(), ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
    ]).returning();
    const sharedEmail = `shared-${randomUUID()}@assistant.example.test`;
    const shared = await db.insert(schema.contacts).values([
      { workspaceId: a, type: "person", fullName: "Shared Secondary A", primaryEmail: `a-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
      { workspaceId: a, type: "person", fullName: "Shared Secondary B", primaryEmail: `b-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
    ]).returning();
    await db.insert(schema.contactEmails).values(shared.map((contact) => ({ contactId: contact.id, email: sharedEmail })));
    await scanWorkspace(db, a);
    const cases = await listReconciliationCases(db, a, { caseType: "exact_duplicate_contacts" });
    const found = cases.cases.find((row) => (row.proposal as { contactIds?: string[] }).contactIds?.every((id) => rows.some((row) => row.id === id)));
    assert.ok(found);
    const applied = await applyReconciliationCase(db, a, found.id, owner, { expectedVersion: found.version });
    assert.equal(applied.replayed, false);
    const survivors = await db.select().from(schema.contacts).where(and(eq(schema.contacts.workspaceId, a), inArray(schema.contacts.id, rows.map((row) => row.id))));
    assert.equal(survivors.filter((row) => row.archivedAt === null).length, 1);
    for (const contact of shared) assert.equal((await db.select().from(schema.contacts).where(eq(schema.contacts.id, contact.id)))[0]!.archivedAt, null);
  });

  await suite.test("MCP confirmed lifecycle completes an activity only with external service evidence", async () => {
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: "MCP Evidence Customer", primaryEmail: `mcp-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const lead = (await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: "MCP Evidence Service", primaryContactId: contact.id, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const scheduledAt = new Date();
    await db.insert(schema.crmServices).values({ workspaceId: a, provider: "jobber", sourceEntity: "visit", externalId: `visit-${randomUUID()}`, jobExternalId: `job-${randomUUID()}`, contactId: contact.id, leadId: lead.id, title: "Completed cleaning", status: "completed", scheduledAt, completedAt: scheduledAt, occurredAt: scheduledAt, countsAsService: true });
    const activity = (await db.insert(schema.activities).values({ workspaceId: a, title: "Completed visit task", type: "visit", status: "pending", priority: "high", startAt: scheduledAt, endAt: new Date(scheduledAt.getTime() + 3_600_000), ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id, contactId: contact.id, leadId: lead.id, timezone: "UTC" }).returning())[0]!;
    await scanWorkspace(db, a);
    const cases = await listReconciliationCases(db, a, { caseType: "activity_completed_evidence", status: "open" });
    const found = cases.cases.find((row) => row.activityId === activity.id)!;
    assert.ok(found);
    const providerGrantId = `grant-${randomUUID()}`;
    const grant = (await db.insert(schema.workspaceOauthGrants).values({ providerGrantId, userId: owner.userId, workspaceId: a, membershipId: owner.membershipId, clientId: "synthetic-mcp-client", clientName: "Synthetic MCP", scopes: ["crm.actions.write"] }).returning())[0]!;
    const actor = { userId: owner.userId, membershipId: owner.membershipId, workspaceId: a, scopes: ["crm.actions.write"], origin: "mcp" as const, providerGrantId, grantId: grant.id };
    const prepared = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_reconciliation_case_apply", { idempotencyKey: randomUUID(), input: { caseId: found.id, expectedVersion: found.version } });
    const action = (prepared.data as { action: { id: string; version: number; status: string; tool: string } }).action;
    assert.equal(action.status, "pending");
    const applied = await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    const result = (applied.data as { action: { status: string; result: { resourceType?: string } } }).action;
    assert.equal(result.status, "applied");
    const [updated] = await db.select().from(schema.activities).where(eq(schema.activities.id, activity.id));
    assert.equal(updated!.status, "completed");
    assert.equal(updated!.dueAt, null);
  });

  await suite.test("JSM regression: first-stage overload, missing deadlines, exact opportunities and shared secondary e-mail", async () => {
    const suffix = randomUUID().slice(0, 8);
    const heavyPipeline = (await db.insert(schema.pipelines).values({ workspaceId: a, name: `Heavy Sales ${suffix}`, key: `heavy_sales_${suffix}`, purpose: "sales", visibility: "workspace", ownerMembershipId: records.owner.membership.id, legacyAccess: true, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const heavyStage = (await db.insert(schema.pipelineStages).values({ workspaceId: a, pipelineId: heavyPipeline.id, name: "New", key: "new", order: 1, type: "open" }).returning())[0]!;
    await db.insert(schema.leads).values(Array.from({ length: 103 }, (_, index) => ({ workspaceId: a, pipelineId: heavyPipeline.id, stageId: heavyStage.id, title: `Heavy card ${index}`, status: "open", recordKind: "opportunity" as const, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id })));
    const pending = await db.insert(schema.activities).values(Array.from({ length: 80 }, (_, index) => ({ workspaceId: a, title: `JSM pending activity ${index}`, type: "task", status: "pending", priority: "medium", ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id, timezone: "UTC" }))).returning();
    const board = (await db.insert(schema.workRequestBoards).values({ workspaceId: a, name: `JSM demands ${suffix}`, visibility: "workspace", ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const requests = await db.insert(schema.workRequests).values(Array.from({ length: 15 }, (_, index) => ({ workspaceId: a, boardId: board.id, title: `JSM open demand ${index}`, status: "new", priority: "normal", createdByMembershipId: records.owner.membership.id }))).returning();
    await scanWorkspace(db, a);
    const overload = (await listReconciliationCases(db, a, { caseType: "pipeline_stage_overload" })).cases.find((row) => row.entityId === heavyStage.id);
    assert.ok(overload);
    assert.equal((overload.evidence[0] as Record<string, unknown>).count, 103);
    const dueCases = await listReconciliationCases(db, a, { caseType: "activity_missing_due_date", limit: 200 });
    const dueIds = new Set(pending.map((row) => row.id));
    const matchedDue = dueCases.cases.filter((row) => row.activityId && dueIds.has(row.activityId));
    assert.ok(matchedDue.length >= 80);
    for (const row of matchedDue) {
      assert.equal((row.proposal as { action: string }).action, "manual_review");
      assert.equal((row.evidence[0] as Record<string, unknown>).dueAt, null);
    }
    const dueSnapshot = JSON.stringify(matchedDue[0]!.proposal);
    await scanWorkspace(db, a);
    const dueAgain = (await listReconciliationCases(db, a, { caseType: "activity_missing_due_date", limit: 200 })).cases.find((row) => row.id === matchedDue[0]!.id)!;
    assert.equal(JSON.stringify(dueAgain.proposal), dueSnapshot);
    const requestIds = new Set(requests.map((row) => row.id));
    const dueRequests = (await listReconciliationCases(db, a, { caseType: "work_request_missing_due", limit: 200 })).cases.filter((row) => row.workRequestId && requestIds.has(row.workRequestId));
    const ownerRequests = (await listReconciliationCases(db, a, { caseType: "work_request_missing_owner", limit: 200 })).cases.filter((row) => row.workRequestId && requestIds.has(row.workRequestId));
    assert.equal(dueRequests.length, 15);
    assert.equal(ownerRequests.length, 15);
    for (const row of dueRequests) assert.equal((row.proposal as { action: string }).action, "manual_review");

    const opportunityContacts: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: `Duplicate Event ${index} ${suffix}`, primaryEmail: `event-${index}-${suffix}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
      opportunityContacts.push(contact.id);
      for (const title of ["Original", "Imported duplicate"]) {
        await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: `${title} ${index}`, status: "open", recordKind: "opportunity", primaryContactId: contact.id, customFields: { jobberConnectionId: "synthetic-connection", jobberJobId: `shared-job-${index}` }, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id });
      }
    }
    const legitimate = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: `Legitimate Recurring ${suffix}`, primaryEmail: `recurring-${suffix}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    for (const jobId of ["recurring-job-a", "recurring-job-b"]) {
      await db.insert(schema.leads).values({ workspaceId: a, pipelineId: pipeline.id, stageId: stage.id, title: `Recurring service ${jobId}`, status: "open", recordKind: "opportunity", primaryContactId: legitimate.id, customFields: { jobberConnectionId: "synthetic-connection", jobberJobId: jobId }, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id });
    }
    await scanWorkspace(db, a);
    const opportunityCases = await listReconciliationCases(db, a, { caseType: "exact_duplicate_opportunities", limit: 200 });
    assert.ok(opportunityContacts.every((contactId) => opportunityCases.cases.some((row) => row.contactId === contactId)));
    assert.equal(opportunityCases.cases.some((row) => row.contactId === legitimate.id), false);

    const sharedEmail = `shared-trio-${suffix}@assistant.example.test`;
    const trio = await db.insert(schema.contacts).values(Array.from({ length: 3 }, (_, index) => ({ workspaceId: a, type: "person", fullName: `Shared Trio ${index} ${suffix}`, primaryEmail: `trio-${index}-${suffix}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }))).returning();
    await db.insert(schema.contactEmails).values(trio.map((contact) => ({ contactId: contact.id, email: sharedEmail })));
    await scanWorkspace(db, a);
    assert.equal((await listReconciliationCases(db, a, { caseType: "exact_duplicate_contacts", limit: 200 })).cases.some((row) => (row.proposal as { contactIds?: string[] }).contactIds?.some((id) => trio.some((contact) => contact.id === id))), false);
    for (const contact of trio) assert.equal((await db.select().from(schema.contacts).where(eq(schema.contacts.id, contact.id)))[0]!.archivedAt, null);
  });

  await suite.test("controlled automatic mode merges only exact contact identity", async () => {
    await updateReconciliationConfig(db, a, { mode: "controlled_automatic", rules: { autoMergeExactIdentity: true } });
    const email = `auto-exact-${randomUUID()}@assistant.example.test`;
    const pair = await db.insert(schema.contacts).values([
      { workspaceId: a, type: "person", fullName: "Auto Exact Merge", primaryEmail: email, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
      { workspaceId: a, type: "person", fullName: "auto exact merge", primaryEmail: email, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id },
    ]).returning();
    await scanWorkspace(db, a);
    const rows = await db.select().from(schema.contacts).where(inArray(schema.contacts.id, pair.map((row) => row.id)));
    assert.equal(rows.filter((row) => row.archivedAt === null).length, 1);
    const applied = (await listReconciliationCases(db, a, { caseType: "exact_duplicate_contacts", limit: 200 })).cases.find((row) => (row.proposal as { contactIds?: string[] }).contactIds?.some((id) => pair.some((contact) => contact.id === id)));
    assert.ok(applied);
    assert.equal(applied.status, "applied");
    await updateReconciliationConfig(db, a, { mode: "assisted", rules: { autoMergeExactIdentity: false } });
  });

  await suite.test("durable scan requests are idempotent and claimable", async () => {
    const requestId = randomUUID();
    const first = await requestReconciliationScan(db, a, owner, { mode: "full", requestId });
    const duplicate = await requestReconciliationScan(db, a, owner, { mode: "full", requestId });
    assert.equal(duplicate.run.id, first.run.id);
    const claimed = await claimReconciliationScanRun(db);
    assert.ok(claimed);
    await heartbeatReconciliationScanRun(db, claimed!, { phase: "synthetic_test", queuedEvents: 2 });
    const [heartbeat] = await db.select().from(schema.reconciliationScanRuns).where(eq(schema.reconciliationScanRuns.id, first.run.id));
    assert.equal(heartbeat!.state, "running");
    assert.ok(heartbeat!.heartbeatAt);
    assert.ok(heartbeat!.leaseUntil && heartbeat!.leaseUntil > new Date());
    assert.equal(heartbeat!.attempts, 1);
    await finishReconciliationScanRun(db, claimed!, { state: "succeeded", result: { synthetic: true } });
    const [finished] = await db.select().from(schema.reconciliationScanRuns).where(eq(schema.reconciliationScanRuns.id, first.run.id));
    assert.equal(finished!.state, "succeeded");
  });

  await suite.test("reprocess scan re-evaluates an explicit event snapshot and records its result", async () => {
    const event = await recordReconciliationEvent(db, {
      workspaceId: a, connectorConfigId: slack.id, provider: "slack", externalEventId: `slack:reprocess:${randomUUID()}`,
      eventType: "slack.inbound_message", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { text: "Preciso de orçamento", channelId: "C", messageTs: randomUUID(), pipelineId: pipeline.id, stageId: stage.id, contact: { fullName: "Reprocess Contact", email: `reprocess-${randomUUID()}@assistant.example.test`, customFields: {}, address: {} }, lead: { title: "Reprocess", customFields: {}, tags: [] } },
    });
    const requested = await requestReconciliationScan(db, a, owner, { mode: "reprocess", requestId: randomUUID(), scope: { eventIds: [event.event.id] } });
    const result = await runRequestedReconciliationScans(db, { batchSize: 1 });
    assert.equal(result.processed, 1);
    const run = await getReconciliationScanRun(db, a, requested.run.id);
    assert.equal(run.state, "succeeded");
    assert.equal((run.result as { reprocessedEvents?: number }).reprocessedEvents, 1);
  });

  await suite.test("internal scan queue consumes MCP requests and expires stale pending runs", async () => {
    const providerGrantId = `grant-${randomUUID()}`;
    const grant = (await db.insert(schema.workspaceOauthGrants).values({ providerGrantId, userId: foreign.userId, workspaceId: b, membershipId: foreign.membershipId, clientId: "synthetic-mcp-client", clientName: "Synthetic MCP", scopes: ["crm.actions.write"] }).returning())[0]!;
    const actor = { ...foreign, scopes: ["crm.actions.write"], origin: "mcp" as const, providerGrantId, grantId: grant.id };
    const started = await executeAssistantMcpWrite(db, actor, "crm_start_reconciliation_scan", { mode: "incremental" });
    const runId = (started.data as { resourceId?: string }).resourceId!;
    assert.ok(runId);
    const consumed = await fetch(`${f.base}/internal/jobs/reconciliation-scan-queue`, { method: "POST", headers: { authorization: "Bearer reconciliation-test-internal-token" } });
    assert.equal(consumed.status, 200, await consumed.clone().text());
    assert.ok(Number((await consumed.json() as { processed?: number }).processed) >= 1);
    const completed = await getReconciliationScanRun(db, b, runId);
    assert.equal(completed.state, "succeeded");
    assert.ok(completed.completedAt);
    assert.ok(completed.heartbeatAt);
    assert.equal(completed.attempts, 1);

    const staleId = randomUUID();
    await db.insert(schema.reconciliationScanRuns).values({ id: staleId, workspaceId: b, mode: "incremental", requestKey: `stale-${staleId}`, state: "pending", requestedAt: new Date(Date.now() - 20 * 60_000) });
    const newer = await requestReconciliationScan(db, b, foreign, { mode: "incremental", requestId: randomUUID() });
    assert.notEqual(newer.run.id, staleId);
    const [stale] = await db.select().from(schema.reconciliationScanRuns).where(eq(schema.reconciliationScanRuns.id, staleId));
    assert.equal(stale!.state, "failed");
    assert.equal(stale!.error, "reconciliation_scan_pending_timeout");
    const consumedAgain = await fetch(`${f.base}/internal/jobs/reconciliation-scan-queue`, { method: "POST", headers: { authorization: "Bearer reconciliation-test-internal-token" } });
    assert.equal(consumedAgain.status, 200);
    const newerFinished = await getReconciliationScanRun(db, b, newer.run.id);
    assert.equal(newerFinished.state, "succeeded");

    const abandonedId = randomUUID();
    await db.insert(schema.reconciliationScanRuns).values({ id: abandonedId, workspaceId: b, mode: "incremental", requestKey: `abandoned-${abandonedId}`, state: "running", attempts: 1, leaseToken: randomUUID(), leaseUntil: new Date(Date.now() - 60_000), requestedAt: new Date(Date.now() - 30 * 60_000) });
    const recovered = await claimReconciliationScanRun(db);
    assert.equal(recovered?.run.id, abandonedId);
    assert.equal(recovered?.run.attempts, 2);
    assert.ok(recovered?.run.heartbeatAt);
    await finishReconciliationScanRun(db, recovered!, { state: "failed", error: "synthetic_scan_failure" });
    const recoveredFinished = await getReconciliationScanRun(db, b, abandonedId);
    assert.equal(recoveredFinished.state, "failed");
    assert.equal(recoveredFinished.error, "synthetic_scan_failure");

    const exhaustedId = randomUUID();
    await db.insert(schema.reconciliationScanRuns).values({ id: exhaustedId, workspaceId: b, mode: "incremental", requestKey: `exhausted-${exhaustedId}`, state: "running", attempts: 3, maxAttempts: 3, leaseToken: randomUUID(), leaseUntil: new Date(Date.now() - 60_000), requestedAt: new Date(Date.now() - 40 * 60_000) });
    assert.equal(await claimReconciliationScanRun(db), null);
    const exhausted = await getReconciliationScanRun(db, b, exhaustedId);
    assert.equal(exhausted.state, "failed");
    assert.equal(exhausted.error, "reconciliation_scan_retry_exhausted");
  });

  await suite.test("MCP exposes scan and configuration commands with native permissions", async () => {
    const providerGrantId = `grant-${randomUUID()}`;
    const grant = (await db.insert(schema.workspaceOauthGrants).values({ providerGrantId, userId: owner.userId, workspaceId: a, membershipId: owner.membershipId, clientId: "synthetic-mcp-client", clientName: "Synthetic MCP", scopes: ["crm.actions.write"] }).returning())[0]!;
    const actor = { userId: owner.userId, membershipId: owner.membershipId, workspaceId: a, scopes: ["crm.actions.write"], origin: "mcp" as const, providerGrantId, grantId: grant.id };
    const scan = await executeAssistantMcpWrite(db, actor, "crm_start_reconciliation_scan", { mode: "incremental" });
    const scanAction = (scan.data as { actionId: string; resourceId?: string }).actionId;
    assert.ok(scanAction);
    const runs = await db.select().from(schema.reconciliationScanRuns).where(and(eq(schema.reconciliationScanRuns.workspaceId, a), eq(schema.reconciliationScanRuns.mode, "incremental")));
    assert.ok(runs.length >= 1);
    const prepared = await executeAssistantMcpConfirmedAction(db, actor, "crm_prepare_reconciliation_config_update", { idempotencyKey: randomUUID(), input: { mode: "observe", timezone: "America/New_York" } });
    const action = (prepared.data as { action: { id: string; version: number; status: string } }).action;
    assert.equal(action.status, "pending");
    await executeAssistantMcpConfirmedAction(db, actor, "crm_apply_confirmed_action", { actionId: action.id, version: action.version, confirmation: true });
    const config = await getReconciliationConfig(db, a);
    assert.equal(config.mode, "observe");
    assert.equal(config.timezone, "America/New_York");
    await updateReconciliationConfig(db, a, { mode: "assisted", timezone: "UTC" });
  });

  await suite.test("reversible link identity effect can be reverted without touching unrelated data", async () => {
    const jobber = (await db.insert(schema.connectorConfigs).values({ workspaceId: a, connectorKey: "jobber", label: `Revert Jobber ${randomUUID().slice(0, 8)}`, enabled: true, status: "connected", config: {} }).returning())[0]!;
    const contact = (await db.insert(schema.contacts).values({ workspaceId: a, type: "person", fullName: `Revert Link ${randomUUID().slice(0, 8)}`, primaryEmail: `revert-${randomUUID()}@assistant.example.test`, ownerMembershipId: records.owner.membership.id, createdByMembershipId: records.owner.membership.id }).returning())[0]!;
    const externalId = `revert-client-${randomUUID()}`;
    const event = await recordReconciliationEvent(db, { workspaceId: a, connectorConfigId: jobber.id, provider: "jobber", externalEventId: `jobber:client:${externalId}`, eventType: "jobber.client_observed", entityType: "jobber_client", externalEntityId: externalId, occurredAt: new Date(), payload: { clientId: externalId, name: contact.fullName, email: contact.primaryEmail } });
    await processReconciliationEvent(db, a, { id: event.event.id, workspaceId: a, connectorConfigId: jobber.id, provider: "jobber", externalEventId: event.event.externalEventId, eventType: event.event.eventType, externalEntityId: event.event.externalEntityId, occurredAt: event.event.occurredAt, payload: event.event.payload });
    const linkCase = (await listReconciliationCases(db, a, { caseType: "jobber_identity_link", limit: 200 })).cases.find((row) => row.contactId === contact.id)!;
    const applied = await applyReconciliationCase(db, a, linkCase.id, owner, { expectedVersion: linkCase.version });
    assert.ok(applied.effect);
    assert.equal((await db.select().from(schema.reconciliationIdentityLinks).where(and(eq(schema.reconciliationIdentityLinks.workspaceId, a), eq(schema.reconciliationIdentityLinks.externalId, externalId)))).length, 1);
    await revertReconciliationEffect(db, a, applied.effect!.id, owner);
    assert.equal((await db.select().from(schema.reconciliationIdentityLinks).where(and(eq(schema.reconciliationIdentityLinks.workspaceId, a), eq(schema.reconciliationIdentityLinks.externalId, externalId)))).length, 0);
  });

  await suite.test("reconciliation cases and timeline are tenant-isolated over authenticated HTTP", async () => {
    const ownerClient = await login(records.owner);
    const foreignClient = await login(records.foreign);
    const ownCases = await request(ownerClient, "/reconciliation/cases?status=open");
    assert.equal(ownCases.status, 200);
    const own = await ownCases.json() as { cases: Array<{ id: string; version: number }>; total: number };
    assert.ok(own.total > 0);
    const ownCase = own.cases[0]!;
    assert.equal((await request(foreignClient, `/reconciliation/cases/${ownCase.id}`)).status, 404);
    assert.equal((await request(foreignClient, `/reconciliation/cases/${ownCase.id}/apply`, "POST", { expectedVersion: 1 })).status, 404);
    const foreignCases = await (await request(foreignClient, "/reconciliation/cases")).json() as { cases: Array<{ id: string }>; total: number };
    assert.equal(foreignCases.total, 0);
    const contact = (await db.select().from(schema.contacts).where(and(eq(schema.contacts.workspaceId, a), isNull(schema.contacts.archivedAt))).limit(1))[0]!;
    const timeline = await request(ownerClient, `/reconciliation/contacts/${contact.id}/timeline`);
    assert.equal(timeline.status, 200);
    const body = await timeline.json() as { contact: { id: string }; items: unknown[] };
    assert.equal(body.contact.id, contact.id);
    assert.ok(Array.isArray(body.items));
    assert.equal((await request(foreignClient, `/reconciliation/contacts/${contact.id}/timeline`)).status, 404);
    const config = await request(ownerClient, "/reconciliation/config", "PATCH", { mode: "observe", rules: { autoApplySafeRules: false } });
    assert.equal(config.status, 200);
    assert.equal((await config.json() as { config: { mode: string } }).config.mode, "observe");
    assert.equal((await request(ownerClient, `/reconciliation/cases/${ownCase.id}/apply`, "POST", { expectedVersion: ownCase.version })).status, 400);
    await request(ownerClient, "/reconciliation/config", "PATCH", { mode: "assisted" });
  });

  await suite.test("foreign connection events cannot be claimed into a different tenant", async () => {
    const foreignConnector = (await db.insert(schema.connectorConfigs).values({ workspaceId: b, connectorKey: "slack", label: "Foreign Slack", enabled: true, status: "connected", config: {} }).returning())[0]!;
    await db.insert(schema.integrationAppGrants).values({ workspaceId: b, connectorConfigId: foreignConnector.id, appKey: "crm", enabled: true, capabilities: ["slack.receive"] });
    const foreignEvent = await recordReconciliationEvent(db, {
      workspaceId: b, connectorConfigId: foreignConnector.id, provider: "slack", externalEventId: `Ev-FOREIGN-${randomUUID()}`,
      eventType: "slack.inbound_message", entityType: "communication", externalEntityId: randomUUID(), occurredAt: new Date(),
      payload: { text: "foreign", contact: { fullName: "Foreign", customFields: {}, address: {} }, lead: { title: "Foreign", customFields: {}, tags: [] }, pipelineId: foreignPipeline.id, stageId: foreignStage.id },
    });
    await updateReconciliationConfig(db, b, { enabled: true, mode: "assisted" });
    await processReconciliationEvent(db, b, { id: foreignEvent.event.id, workspaceId: b, connectorConfigId: foreignConnector.id, provider: "slack", externalEventId: foreignEvent.event.externalEventId, eventType: foreignEvent.event.eventType, externalEntityId: foreignEvent.event.externalEntityId, occurredAt: foreignEvent.event.occurredAt, payload: foreignEvent.event.payload });
    const foreignCases = await listReconciliationCases(db, b, {});
    assert.equal(foreignCases.total, 1);
    const leaked = await db.select().from(schema.reconciliationCases).where(and(eq(schema.reconciliationCases.workspaceId, a), sql`${schema.reconciliationCases.id} = ${foreignCases.cases[0]!.id}`));
    assert.equal(leaked.length, 0);
    assert.equal((await getReconciliationCase(db, b, foreignCases.cases[0]!.id)).case.id, foreignCases.cases[0]!.id);
    await assert.rejects(() => getReconciliationCase(db, a, foreignCases.cases[0]!.id));
    void foreign;
  });

  await suite.test("global scan lease allows only one concurrent workspace scan", async () => {
    const { acquireWorkspaceScanLease, releaseWorkspaceScanLease } = await import("./reconciliation.events.js");
    const first = await acquireWorkspaceScanLease(db, a);
    assert.ok(first);
    const second = await acquireWorkspaceScanLease(db, a);
    assert.equal(second, null);
    if (first) await releaseWorkspaceScanLease(db, a, first.token);
    const third = await acquireWorkspaceScanLease(db, a);
    assert.ok(third);
    if (third) await releaseWorkspaceScanLease(db, a, third.token);
  });

  f.server.closeAllConnections();
  await new Promise<void>((done, reject) => f.server.close((error) => error ? reject(error) : done()));
  await f.pool.end();
});
