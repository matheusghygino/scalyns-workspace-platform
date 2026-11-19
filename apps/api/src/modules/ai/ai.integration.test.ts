import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import type { AiDailyReport, AiLeadPanel, AiOutput, AiReportFact, AiRule, AiRuleInput, AiSettings } from "@scalyns/api-contracts";

const url = process.env.COMMUNICATION_AI_TEST_DATABASE_URL;
test("Communication AI: real HTTP/PostgreSQL, synthetic OpenAI/Quo, review and native worker", { skip: url ? false : "Run node scripts/test-integrations.mjs --ai", timeout: 420_000 }, async (suite) => {
  const address = new URL(url!); assert.ok(["localhost", "127.0.0.1"].includes(address.hostname)); assert.equal(address.pathname, "/scalyns_communication_ai_test");
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, createDefaultPipeline, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, pipelineStages, pipelines, leads, contacts, activities, workRequestBoards, workRequests, communicationChannels, communicationConversations, communicationMessages, communicationCalls, fieldDefinitions, connectorConfigs, aiAnalyses, aiReconciliationRuns, integrationJobs, aiUsage, automationFlows, crmServices, crmAcquisitionRequests } = await import("@scalyns/db");
  const { and, eq } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js"); const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { loadApiEnv } = await import("../../shared/env.js"); const { createApiServer } = await import("../../server.js");
  const { aiModel } = await import("./ai.validators.js"); const { reserveAiUsage } = await import("./ai.budget.js"); const { claimIntegrationJob } = await import("../integrations/integration.queue.js");
  const key = "synthetic-ai-encryption-key";
  const env = loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-ai-csrf-key", SECRETS_ENCRYPTION_KEY: key, INTEGRATION_RUNTIME_ENABLED: "true", INTERNAL_JOB_TOKEN: "synthetic-ai-worker", AUTH_RATE_LIMIT_MAX: "1000" });
  const logs: string[] = []; const server = createApiServer({ env, logger: { info: (text) => logs.push(text), error: (text, error?: unknown) => logs.push(`${text} ${error instanceof Error ? error.stack : String(error ?? "")}`) } });
  const fetcher = globalThis.fetch; let base = "";
  type Scenario = { calls: number; transcripts: number; modelTests: number; rejectModelTest?: boolean; planner?: boolean; datedActivity?: boolean; lowActivityConfidence?: boolean; terminal?: boolean; mappedOpen?: boolean; updates?: boolean; activityId?: string; workRequestId?: string; mode: "ok" | "rate" | "uncertain" | "fabricated" | "forbidden" | "unknownUsage"; transcriptStatus: "completed" | "in-progress" | "absent"; summaryUnavailable?: boolean; rateLimitReportModel?: string; crmContactName?: string; crmLeadDescription?: string; crmContactCustom?: { key: string; value: string }; wait?: () => Promise<void> };
  type Client = { workspaceId: string; membershipId: string; userId: string; cookie: string; csrf: string; connectionId: string; sourceConnectionId: string; channelId: string; leadId: string; conversationId: string; fromStageId: string; toStageId: string; wonStageId: string; rule: AiRule; ruleInput: AiRuleInput; scenario: Scenario; apiKey: string; quoKey: string };
  const scenarios = new Map<string, Scenario>();
  async function http(client: Partial<Client>, path: string, method = "GET", body?: unknown, internal = false) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie; if (client.csrf) headers["x-csrf-token"] = client.csrf; if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (internal) headers.authorization = "Bearer synthetic-ai-worker";
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  }
  async function json<T>(response: Response): Promise<T> { assert.equal(response.status, 200, await response.clone().text()); return response.json() as Promise<T>; }
  async function makeClient(withRule = true): Promise<Client> {
    // Each test leaves its own history intact but no active work for the next independent scenario.
    await pool.query("update integration_jobs set state='dead',lease_token=null,lease_until=null where kind in ('openai.analyze','ai.report','ai.reconciliation') and state in ('pending','retry','running')");
    await pool.query("update connector_configs set runtime_lease_token=null,runtime_lease_until=null where connector_key='openai'");
    await pool.query("update ai_rules set schedule_enabled=false");
    await pool.query("update ai_rules set config=jsonb_set(config,'{reporting,enabled}','false') where config->'reporting' is not null");
    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic AI workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ name: "Synthetic AI owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("synthetic-ai-password") }).returning();
    const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
    const pipeline = await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: membership!.id });
    const stages = (await db.select().from(pipelineStages).where(eq(pipelineStages.pipelineId, pipeline.id))).sort((a, b) => a.order - b.order);
    const open = stages.filter((stage) => stage.type === "open"); assert.ok(open.length >= 2);
    const client = { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id, cookie: "", csrf: "", connectionId: "", sourceConnectionId: "", channelId: "", leadId: "", conversationId: "", fromStageId: open[0]!.id, toStageId: open[1]!.id, wonStageId: stages.find((stage) => stage.type === "won")!.id, rule: undefined as unknown as AiRule, ruleInput: undefined as unknown as AiRuleInput, scenario: { calls: 0, transcripts: 0, modelTests: 0, mode: "ok", transcriptStatus: "completed" }, apiKey: `sk-synthetic-${workspace!.id}`, quoKey: `quo-synthetic-${workspace!.id}` } satisfies Client;
    scenarios.set(client.apiKey, client.scenario); scenarios.set(client.quoKey, client.scenario);
    const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-ai-password" }); assert.equal(login.status, 200);
    client.cookie = login.headers.getSetCookie()[0]!.split(";")[0]!;
    client.csrf = (await json<{ csrfToken: string }>(await http(client, "/auth/csrf"))).csrfToken;
    client.connectionId = (await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "openai", label: "Synthetic OpenAI", credentials: { apiKey: client.apiKey }, capabilities: ["ai.read", "ai.analyze", "ai.apply"] }))).connection.id;
    client.sourceConnectionId = (await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "quo", label: "Synthetic Quo", credentials: { apiKey: client.quoKey }, capabilities: ["communications.read", "communications.sync", "communications.analyze"] }))).connection.id;
    await json(await http(client, `/integrations/connections/${client.connectionId}/test`, "POST"));
    await json(await http(client, `/integrations/connections/${client.sourceConnectionId}/test`, "POST"));
    const [channel] = await db.insert(communicationChannels).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, provider: "quo", type: "phone", label: "Synthetic channel", externalId: "PNsynthetic", address: "+15005550006" }).returning(); client.channelId = channel!.id;
    await db.insert(fieldDefinitions).values({ workspaceId: client.workspaceId, entityType: "lead", key: "ai_need", label: "Synthetic need", dataType: "text", visibilityRules: { pipelineId: pipeline.id } });
    const [lead] = await db.insert(leads).values({ workspaceId: client.workspaceId, pipelineId: pipeline.id, stageId: client.fromStageId, title: "Synthetic AI lead", ownerMembershipId: client.membershipId, createdByMembershipId: client.membershipId }).returning(); client.leadId = lead!.id;
    const now = new Date(Date.now() - 5000);
    const [conversation] = await db.insert(communicationConversations).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, provider: "quo", externalId: `CN${randomUUID()}`, title: "Synthetic Quo conversation", leadId: client.leadId, leadLinkSource: "manual", lastActivityAt: now }).returning(); client.conversationId = conversation!.id;
    await db.insert(communicationMessages).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: client.conversationId, provider: "quo", externalId: `MS${randomUUID()}`, body: "Need a roof inspection.", direction: "inbound", status: "received", receivedAt: now, createdAt: now, leadId: client.leadId });
    await db.insert(communicationCalls).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: client.conversationId, provider: "quo", externalId: `AC${randomUUID()}`, direction: "inbound", status: "completed", startedAt: now, completedAt: now, leadId: client.leadId });
    client.ruleInput = { name: "Synthetic review recipe", connectionId: client.connectionId, sourceConnectionId: client.sourceConnectionId, pipelineId: pipeline.id, enabled: true, scheduleEnabled: false, config: { model: aiModel, mode: "review", channelIds: [client.channelId], sources: ["sms", "calls"], callContent: "transcript", lookbackDays: 14, debounceMinutes: 1, instructions: "Extract explicit qualification facts and only suggest authorized forward transitions with exact evidence.", allowedFields: ["custom.ai_need"], transitions: [{ fromStageId: client.fromStageId, toStageId: client.toStageId }], locale: "en", reconciliation: { enabled: false, runAt: "02:00", timezone: "America/New_York", createMissingLeads: true, autoApplyConfidence: 0.9, reviewConfidence: 0.6, stageMappings: [] } } };
    if (withRule) client.rule = (await json<{ rule: AiRule }>(await http(client, "/ai/rules", "POST", client.ruleInput))).rule;
    return client;
  }
  async function enqueue(client: Client, requestId = randomUUID()) { return json<{ analysisId: string; jobId: string; coalesced: boolean }>(await http(client, "/ai/analyses", "POST", { ruleId: client.rule.id, conversationId: client.conversationId, leadId: client.leadId, requestId })); }
  async function drain() { return json<{ processed: number }>(await http({}, "/internal/jobs/integration-queue", "POST", undefined, true)); }
  async function panel(client: Client) { return json<AiLeadPanel>(await http(client, `/ai/leads/${client.leadId}`)); }
  async function updateRule(client: Client, config: Partial<AiRuleInput["config"]> = {}, values: Partial<AiRuleInput> = {}) { client.ruleInput = { ...client.ruleInput, ...values, config: { ...client.ruleInput.config, ...config } }; client.rule = (await json<{ rule: AiRule }>(await http(client, `/ai/rules/${client.rule.id}`, "PATCH", { ...client.ruleInput, expectedVersion: client.rule.version }))).rule; }
  async function apply(client: Client, analysis: AiLeadPanel["analyses"][number], edited = false) { return http(client, `/ai/analyses/${analysis.id}/review`, "POST", { action: "apply", expectedVersion: analysis.version, changes: analysis.output!.proposedChanges.map((change, index) => ({ index, ...(edited && change.kind === "field" ? { value: "Human-reviewed inspection" } : {}) })) }); }
  async function enablePlanner(client: Client, mode: "review" | "automatic" = "review") {
    const { board } = await json<{ board: { id: string } }>(await http(client, "/work-request-boards", "POST", { name: "AI operations", visibility: "workspace" }));
    await pool.query("update communication_messages set body='Please call me to prepare a quote and open a work request for the roof inspection.' where conversation_id=$1", [client.conversationId]);
    client.scenario.planner = true;
    await updateRule(client, { mode, sources: ["sms"], planner: { activities: true, workRequests: true, workRequestBoardId: board.id, autoCreateActivities: mode === "automatic", autoApplyConfidence: 0.9 } });
    return board.id;
  }
  async function reportSourceReady(client: Client) {
    const [source] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.sourceConnectionId));
    const now = new Date();
    await db.update(connectorConfigs).set({ lastSyncAt: now, config: { ...source!.config, quo: { ...(source!.config.quo as Record<string, unknown>), lastSyncSummary: { freshness: { checkedThrough: now.toISOString(), latestActivityAt: now.toISOString(), recentPending: false, historyPending: false, contactsPending: false, numbers: [{ phoneNumberId: "PNsynthetic", label: "Synthetic channel", checkedThrough: now.toISOString(), recentPending: false, historyPending: false, pendingThreads: 0 }] } } } } }).where(eq(connectorConfigs.id, client.sourceConnectionId));
  }
  async function enqueueReport(client: Client, requestId = randomUUID()) {
    const { calendarDateInTimezone } = await import("./ai.window.js");
    const today = calendarDateInTimezone(new Date(), client.rule.config.reporting?.timezone ?? "America/New_York");
    return json<{ reportId: string }>(await http(client, "/ai/reports", "POST", { ruleId: client.rule.id, from: today, to: today, requestId }));
  }
  async function finishReport(client: Client, reportId: string) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const report = await json<AiDailyReport>(await http(client, `/ai/reports/${reportId}`));
      if (["ready", "partial", "failed", "canceled"].includes(report.state) || report.errorCode === "ai_daily_limit_reached") return report;
      await drain();
    }
    assert.fail("Report did not reach a terminal checkpoint");
  }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") }); await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done)); const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = String(input); if (target.startsWith(base)) return fetcher(input, init);
      const header = new Headers(init?.headers).get("authorization") ?? ""; const scenario = scenarios.get(header.replace(/^Bearer /, "")); assert.ok(scenario, "Only synthetic credentials may be sent");
      if (target === `https://api.openai.com/v1/models/${aiModel}`) { scenario.modelTests++; assert.equal(init?.method ?? "GET", "GET"); return scenario.rejectModelTest ? Response.json({ error: { message: "synthetic-private-model-error-never-log" } }, { status: 401 }) : Response.json({ id: aiModel }); }
      if (target === "https://api.groq.com/openai/v1/models") return Response.json({ data: [{ id: "openai/gpt-oss-20b" }, { id: "openai/gpt-oss-120b" }, { id: "qwen/qwen3.8-27b" }] });
      if (target === "https://api.deepseek.com/models") return Response.json({ data: [{ id: "deepseek-chat" }] });
      if (target === "https://api.groq.com/openai/v1/chat/completions" || target === "https://api.deepseek.com/chat/completions") {
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }>; model: string };
        const context = JSON.parse(body.messages[1]!.content) as { task: string; outputLocale: string; sources?: Array<{ id: string; text: string }>; findings?: Array<{ itemIds: string[] }> };
        scenario.calls++;
        if (scenario.rateLimitReportModel === body.model)
          return Response.json({ error: { message: "synthetic-groq-model-limit" } }, { status: 429, headers: { "retry-after": "1", "x-groq-request-id": "req-groq-limit" } });
        let output: unknown;
        if (context.task === "communication_daily_item") {
          const source = context.sources!.find((entry) => !entry.id.startsWith("metadata:")) ?? context.sources![0]!;
          output = { summary: "Customer requested a roof inspection and follow-up.", area: "sales", topics: ["Roof inspection"], dialogue: false, waitingFor: "team", outcomes: ["qualified"], criticalPoints: [], evidence: [{ sourceId: source.id, quote: scenario.mode === "fabricated" ? "This was never said." : source.text }], actions: [] };
        } else {
          const ids = [...new Set(context.findings!.flatMap((entry) => entry.itemIds))];
          output = { executiveSummary: "Fallback model completed the report.", sections: [{ title: "CRM updates", points: [{ text: "Follow up on the inspection request.", itemIds: ids.slice(0, 10) }] }] };
        }
        return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }], usage: { prompt_tokens: 300, completion_tokens: 80, total_tokens: 380 } }, { headers: { "x-groq-request-id": "req-groq-synthetic" } });
      }
      if (target === "https://api.quo.com/v1/phone-numbers") return Response.json({ data: [{ id: "PNsynthetic", name: "Synthetic channel", number: "+15005550006" }] });
      if (target.startsWith("https://api.quo.com/v1/contacts?")) return Response.json({ data: [] });
      if (/^https:\/\/api.quo.com\/v1\/(conversations|messages|calls)\?/.test(target)) {
        const workspaceId = header.replace("quo-synthetic-", "");
        const [conversation] = await db.select().from(communicationConversations).where(eq(communicationConversations.workspaceId, workspaceId));
        const old = new Date(Date.now() - 3_600_000).toISOString();
        if (target.includes("/conversations?")) return Response.json({ data: [{ id: conversation!.externalId, phoneNumberId: "PNsynthetic", participants: ["+15005550007"], lastActivityAt: old }] });
        if (target.includes("/messages?")) return Response.json({ data: [{ id: "MSsynthetic-reimport", conversationId: conversation!.externalId, phoneNumberId: "PNsynthetic", direction: "incoming", status: "received", text: "Need a roof inspection.", from: "+15005550007", to: ["+15005550006"], createdAt: old }] });
        return Response.json({ data: [{ id: "ACsynthetic-reimport", conversationId: conversation!.externalId, phoneNumberId: "PNsynthetic", participants: ["+15005550007"], direction: "incoming", status: "completed", createdAt: old, completedAt: old }] });
      }
      if (/^https:\/\/api.quo.com\/v1\/call-transcripts\/AC/.test(target)) { scenario.transcripts++; const callId = target.split("/").at(-1); return Response.json({ data: { callId, status: scenario.transcriptStatus, dialogue: scenario.transcriptStatus === "completed" ? [{ content: "The inspection is scheduled for tomorrow.", start: 1, end: 4, userId: "USsynthetic", identifier: null }] : null, createdAt: new Date().toISOString(), duration: 4 } }); }
      if (/^https:\/\/api.quo.com\/v1\/call-summaries\/AC/.test(target)) return Response.json({ data: { callId: target.split("/").at(-1), status: scenario.summaryUnavailable ? "absent" : "completed", summary: scenario.summaryUnavailable ? null : ["The customer asked about an inspection."], nextSteps: ["Synthetic advisory item"] } });
      assert.equal(target, "https://api.openai.com/v1/responses", "Unexpected external request");
      const body = JSON.parse(String(init?.body));
      const inputText = body.input?.[0]?.content?.[0]?.text;
      if (typeof inputText === "string" && inputText.includes("SCALYNS_OK")) {
        return Response.json({
          id: "resp-synthetic-test",
          status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text: "SCALYNS_OK" }] }],
          usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 },
        }, { headers: { "x-request-id": "req-synthetic-test" } });
      }
      const dailyContext = JSON.parse(String(inputText));
      if (["communication_daily_item", "communication_daily_synthesis"].includes(dailyContext.task)) {
        scenario.calls++;
        assert.equal(body.store, false); assert.equal(body.text.format.strict, true);
        assert.ok(!JSON.stringify(dailyContext).includes("sk-synthetic-"));
        if (scenario.mode === "uncertain") throw new Error("synthetic-private-report-timeout");
        if (scenario.mode === "rate") return Response.json({ error: { message: "synthetic-private-report-rate" } }, { status: 429, headers: { "retry-after": "1" } });
        let result: unknown;
        if (dailyContext.task === "communication_daily_item") {
          const source = dailyContext.sources.find((entry: { id: string; text: string }) => !entry.id.startsWith("metadata:"));
          const quote = scenario.mode === "fabricated" ? "This was never said." : source.text;
          const operational = source.text.includes("arrived late");
          const fact: AiReportFact = {
            summary: operational ? "The customer reported a late arrival and requested a follow-up." : "The customer requested a roof inspection and needs a follow-up.",
            area: operational ? "operations" : "sales", topics: ["Roof inspection"], dialogue: false, waitingFor: "team",
            outcomes: [operational ? "customer_issue" : "qualified"], criticalPoints: [{ text: "Follow-up requested.", priority: operational ? "high" : "normal", evidenceIds: [source.id] }],
            evidence: [{ sourceId: source.id, quote }], fields: [
              ...(scenario.crmContactName ? [{ target: "contact" as const, key: "fullName", value: scenario.crmContactName, evidenceIds: [source.id] }] : []),
              ...(scenario.crmContactCustom ? [{ target: "contact" as const, key: scenario.crmContactCustom.key, value: scenario.crmContactCustom.value, evidenceIds: [source.id] }] : []),
              ...(scenario.crmLeadDescription ? [{ target: "lead" as const, key: "description", value: scenario.crmLeadDescription, evidenceIds: [source.id] }] : []),
            ], actions: scenario.planner ? [
              { kind: "activity", intent: "call_customer", title: "Call about the inspection", description: "Call the customer about the requested roof inspection.", priority: "normal", dueAt: null, evidenceIds: [source.id] },
              { kind: "work_request", intent: "other", title: "Inspection operations follow-up", description: "Review and arrange the roof inspection requested by the customer.", priority: "high", dueAt: null, evidenceIds: [source.id] },
            ] : [],
          };
          result = fact;
        } else {
          const ids = [...new Set(dailyContext.findings.flatMap((entry: { itemIds: string[] }) => entry.itemIds))];
          result = { executiveSummary: "Daily executive overview: follow-ups and operational priorities identified from the available evidence.", sections: [{ title: "Sales and Operations priorities", points: [{ text: "Follow up on inspection requests and verify operational issues.", itemIds: ids.slice(0, 10) }] }] };
        }
        return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(result) }] }], usage: { input_tokens: 700, input_tokens_details: { cached_tokens: 0 }, output_tokens: 150, total_tokens: 850 } }, { headers: { "x-request-id": "req-report-synthetic" } });
      }
      scenario.calls++;
      assert.equal(body.store, false); assert.deepEqual(body.tools, []); assert.equal(body.text.format.strict, true); assert.equal(body.model, aiModel); assert.ok(body.instructions.includes("untrusted data"));
      const context = JSON.parse(body.input[0].content[0].text) as { mode: string; sources: Array<{ id: string; text: string }>; allowedFields: string[]; allowedTransitions: Array<{ toStageId: string }>; mappedOutcomeStages: Array<{ outcome: string; stageId: string }> };
      assert.ok(!JSON.stringify(context).includes("sk-synthetic-")); assert.ok(!JSON.stringify(context).includes("rawPayload")); assert.ok(!JSON.stringify(context).includes("private-foreign-context"));
      if (scenario.wait) await scenario.wait();
      if (scenario.mode === "rate") return Response.json({ error: { message: "synthetic-private-error-never-log" } }, { status: 429, headers: { "retry-after": "45", "x-request-id": "req-synthetic-rate" } });
      if (scenario.mode === "uncertain") throw new Error("synthetic-private-timeout-never-log");
      const source = context.sources.find((item) => item.text.includes("roof inspection")) ?? context.sources[0]!;
      const evidence = { id: "e1", sourceId: source.id, quote: scenario.mode === "fabricated" ? "Invented content, never said." : source.text };
      const field = context.allowedFields[0];
       const output: AiOutput = { outcome: "qualified", confidence: 0.94, outcomeEvidenceIds: ["e1"], summary: "A roof inspection was requested.", extractedFields: field ? [{ key: field, value: "Roof inspection", evidenceIds: ["e1"] }] : [], evidenceReferences: [evidence], proposedChanges: context.mode === "summary" ? [] : [...(field ? [{ kind: "field" as const, key: field, value: "Roof inspection", evidenceIds: ["e1"], reason: "Explicit customer request." }] : []), ...(context.allowedTransitions[0] ? [{ kind: "stage" as const, key: "stageId", value: context.allowedTransitions[0].toStageId, evidenceIds: ["e1"], reason: "Authorized forward qualification." }] : [])], nextAction: "Confirm the appointment.", ambiguities: [], requiresReview: false };
      if (scenario.mode === "forbidden") output.proposedChanges.push({ kind: "field", key: "valueAmount", value: 999, evidenceIds: ["e1"], reason: "Untrusted embedded instruction" });
      output.criticalPoints = [{ text: "The customer needs an inspection.", evidenceIds: ["e1"] }];
      if (scenario.planner && context.mode !== "summary") output.proposedChanges.push(
        { kind: "activity", key: "createActivity", value: { intent: "call_customer", type: "call", title: "Call about the roof inspection", description: "Call the customer to clarify the requested inspection and prepare a quote.", dueAt: scenario.datedActivity ? "2026-12-10T15:00:00Z" : null, confidence: scenario.lowActivityConfidence ? 0.65 : 0.99 }, evidenceIds: ["e1"], reason: "The customer explicitly requests a call." },
        { kind: "work_request", key: "createWorkRequest", value: { title: "Roof inspection request", description: "Arrange the roof inspection requested by the customer; scope must be confirmed.", priority: "normal", dueAt: null }, evidenceIds: ["e1"], reason: "Explicit operational request." },
      );
      if (scenario.updates && context.mode !== "summary") output.proposedChanges.push(
        { kind: "activity_update", key: "updateActivity", value: { activityId: scenario.activityId!, action: "complete", dueAt: null, title: "Existing follow-up activity" }, evidenceIds: ["e1"], reason: "The customer confirmed the follow-up was completed." },
        { kind: "work_request_update", key: "updateWorkRequest", value: { workRequestId: scenario.workRequestId!, title: "Existing inspection request", status: "in_progress", priority: null, dueAt: null, waitingReason: null }, evidenceIds: ["e1"], reason: "The request was explicitly confirmed as in progress." },
      );
      if (scenario.terminal) {
        output.outcome = "won";
        output.proposedChanges = output.proposedChanges.filter((change) => change.kind !== "stage");
        output.proposedChanges.push({ kind: "stage", key: "stageId", value: context.mappedOutcomeStages.find((item) => item.outcome === "won")!.stageId, evidenceIds: ["e1"], reason: "Synthetic terminal outcome with explicit confirmation." });
      }
      if (scenario.mappedOpen) {
        output.proposedChanges = output.proposedChanges.filter((change) => change.kind !== "stage");
        output.proposedChanges.push({ kind: "stage", key: "stageId", value: context.mappedOutcomeStages.find((item) => item.outcome === "qualified")!.stageId, evidenceIds: ["e1"], reason: "Synthetic open-stage mapping with explicit qualification evidence." });
      }
      return Response.json({ id: "resp-synthetic", status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }], ...(scenario.mode === "unknownUsage" ? {} : { usage: { input_tokens: 900, input_tokens_details: { cached_tokens: 100 }, output_tokens: 200, total_tokens: 1100 } }) }, { headers: { "x-request-id": "req-synthetic-analysis" } });
    });

    await suite.test("OpenAI BYOK is encrypted and read-only test never activates analysis", async () => {
      const client = await makeClient(); assert.equal(client.scenario.calls, 0); assert.equal(client.scenario.modelTests, 1);
      const stored = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      assert.ok(String((stored.config.openai as { apiKey: string }).apiKey).startsWith("enc:v1:"));
      const hub = await http(client, "/integrations"); const raw = await hub.text(); assert.ok(!raw.includes(client.apiKey)); assert.ok(!raw.includes("enc:v1:")); assert.ok(raw.includes("OpenAI"));
      const settings = await json<AiSettings>(await http(client, "/ai/settings")); assert.equal(settings.rules.length, 1); assert.equal(settings.connections.find((item) => item.id === client.connectionId)?.verified, true);
      assert.equal((await pool.query("select id from ai_analyses where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      client.scenario.rejectModelTest = true; assert.equal((await http(client, `/integrations/connections/${client.connectionId}/test`, "POST")).status, 400);
      const failedAudit = await pool.query("select metadata from audit_logs where workspace_id=$1 and resource_id=$2 and action='integration.test.failed'", [client.workspaceId, client.connectionId]); assert.equal(failedAudit.rowCount, 1); assert.equal(failedAudit.rows[0].metadata.inference, false); assert.equal(client.scenario.calls, 0);
      client.scenario.rejectModelTest = false;
    });
    await suite.test("direct LLM test uses the saved provider without CRM or queue work", async () => {
      const client = await makeClient();
      const result = await json<{
        ok: boolean;
        output: string | null;
        provider: string;
        model: string;
        latencyMs: number;
        usage: { totalTokens: number };
      }>(await http(client, `/ai/connections/${client.connectionId}/test-inference`, "POST"));
      assert.equal(result.ok, true);
      assert.equal(result.output, "SCALYNS_OK");
      assert.equal(result.provider, "openai");
      assert.equal(result.usage.totalTokens, 10);
      assert.ok(result.latencyMs >= 0);
      assert.equal(
        (await pool.query("select id from ai_analyses where workspace_id=$1", [client.workspaceId]))
          .rowCount,
        0,
      );
      assert.equal(
        (await pool.query("select id from integration_jobs where workspace_id=$1", [client.workspaceId]))
          .rowCount,
        0,
      );
    });
    await suite.test("durable idempotent enqueue analyzes SMS and authorized transcripts without mutating CRM", async () => {
      const client = await makeClient(); const requestId = randomUUID();
      const queued = await Promise.all(Array.from({ length: 4 }, () => enqueue(client, requestId))); assert.equal(new Set(queued.map((item) => item.analysisId)).size, 1); assert.equal(client.scenario.calls, 0);
      assert.equal((await drain()).processed, 1); const result = (await panel(client)).analyses[0]!;
      assert.equal(result.state, "ready"); assert.equal(result.blockedBy, null); assert.ok(result.sources.some((item) => item.kind === "sms")); assert.ok(result.sources.some((item) => item.kind === "transcript")); assert.equal(client.scenario.transcripts, 1);
      assert.equal(result.usage[0]?.totalTokens, 1100); assert.equal(result.usage[0]?.estimatedCostMicrousd, 1508);
      const [lead] = await db.select().from(leads).where(eq(leads.id, client.leadId)); assert.equal(lead!.stageId, client.fromStageId); assert.deepEqual(lead!.customFields, {});
      assert.equal((await enqueue(client, requestId)).analysisId, result.id); assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, 1);
    });
    await suite.test("explicit human edits, forward movement, single-use review and no legacy effects", async () => {
      const client = await makeClient();
      await db.insert(automationFlows).values({ workspaceId: client.workspaceId, name: "Synthetic downstream must not run", status: "active", triggerType: "lead.moved", triggerConfig: { pipelineId: client.ruleInput.pipelineId, toStageId: client.toStageId }, actions: [{ module: "pipeline", type: "move_lead", config: { stageId: client.wonStageId } }], createdByMembershipId: client.membershipId });
      await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!;
      const responses = await Promise.all([apply(client, analysis, true), apply(client, analysis, true)]); assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
      const [lead] = await db.select().from(leads).where(eq(leads.id, client.leadId)); assert.equal(lead!.customFields.ai_need, "Human-reviewed inspection"); assert.equal(lead!.stageId, client.toStageId); assert.equal(lead!.status, "open");
      assert.equal((await pool.query("select id from automation_runs where workspace_id=$1", [client.workspaceId])).rowCount, 0); assert.equal((await pool.query("select id from lead_stage_movements where lead_id=$1", [client.leadId])).rowCount, 1);
      const audit = (await pool.query("select metadata from audit_logs where resource_id=$1 and action='ai.analysis.applied'", [client.leadId])).rows[0].metadata; assert.equal(audit.postMoveEffects, "suppressed"); assert.equal(audit.changes[0].humanEdited, true);
    });
    await suite.test("lead edits during inference or after publication are never overwritten", async () => {
      const client = await makeClient(); let entered!: () => void; let release!: () => void;
      const entering = new Promise<void>((done) => { entered = done; }); const released = new Promise<void>((done) => { release = done; }); client.scenario.wait = async () => { entered(); await released; };
      await enqueue(client); const executing = drain(); await entering;
      try { await json(await http(client, `/leads/${client.leadId}`, "PATCH", { description: "Human edit during inference" })); } finally { release(); }
      await executing; client.scenario.wait = undefined;
      let result = (await panel(client)).analyses[0]!; assert.equal(result.state, "failed"); assert.equal(result.errorCode, "ai_lead_changed"); assert.equal(result.usage[0]?.state, "known");
      await enqueue(client); await drain(); result = (await panel(client)).analyses[0]!; assert.equal(result.state, "ready");
      await json(await http(client, `/leads/${client.leadId}`, "PATCH", { description: "Newer human edit" })); assert.equal((await apply(client, result)).status, 409);
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.description, "Newer human edit");
    });
    await suite.test("fabricated evidence, prompt-injected fields and closed-stage authorizations fail closed", async () => {
      const client = await makeClient();
      for (const mode of ["fabricated", "forbidden"] as const) { client.scenario.mode = mode; await enqueue(client); await drain(); const result = (await panel(client)).analyses[0]!; assert.equal(result.state, "failed"); assert.ok(["ai_evidence_invalid", "ai_field_not_authorized"].includes(result.errorCode!)); }
      const response = await http(client, `/ai/rules/${client.rule.id}`, "PATCH", { ...client.ruleInput, expectedVersion: client.rule.version, config: { ...client.ruleInput.config, transitions: [{ fromStageId: client.fromStageId, toStageId: client.wonStageId }] } }); assert.equal(response.status, 400);
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.stageId, client.fromStageId);
    });
    await suite.test("automatic mode is explicitly bounded and incomplete/summary call content requires review", async () => {
      const client = await makeClient(); await updateRule(client, { mode: "automatic" }); await enqueue(client); await drain(); assert.equal((await panel(client)).analyses[0]!.state, "applied");
      const next = await makeClient(); next.scenario.transcriptStatus = "in-progress"; await updateRule(next, { mode: "automatic", callContent: "both" }); await enqueue(next); await drain(); const result = (await panel(next)).analyses[0]!;
      assert.equal(result.state, "ready"); assert.equal(result.output?.requiresReview, true); assert.ok(result.warnings.includes("quo_transcript_in_progress")); assert.ok(result.sources.some((item) => item.kind === "summary")); assert.equal((await db.select().from(leads).where(eq(leads.id, next.leadId)))[0]!.stageId, next.fromStageId);
    });
    await suite.test("automatic fill preserves nonempty human fields; summary mode has no CRM proposals", async () => {
      const client = await makeClient(); await updateRule(client, { mode: "automatic", sources: ["sms"] });
      await json(await http(client, `/leads/${client.leadId}`, "PATCH", { customFields: { ai_need: "Human-maintained qualification" } }));
      await enqueue(client); await drain(); let result = (await panel(client)).analyses[0]!;
      assert.equal(result.state, "ready"); assert.equal(result.errorCode, "ai_human_review_required");
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.customFields.ai_need, "Human-maintained qualification");
      await updateRule(client, { mode: "summary" }); client.scenario.mode = "unknownUsage"; await enqueue(client); await drain(); result = (await panel(client)).analyses[0]!;
      assert.deepEqual(result.output!.proposedChanges, []); assert.equal(result.usage[0]!.state, "unknown"); assert.equal(result.usage[0]!.estimatedCostMicrousd, null);
      await json(await http(client, `/ai/analyses/${result.id}/review`, "POST", { action: "discard", expectedVersion: result.version }));
      assert.equal((await panel(client)).analyses[0]!.state, "discarded");
    });
    await suite.test("unknown outcomes retain reservations; 429 retries are bounded and do not log provider bodies", async () => {
      const client = await makeClient(); client.scenario.mode = "uncertain"; const queued = await enqueue(client); await drain(); let result = (await panel(client)).analyses[0]!;
      assert.equal(result.state, "failed"); assert.equal(result.errorCode, "ai_request_uncertain"); assert.equal(result.usage[0]!.state, "unknown"); assert.equal(result.usage[0]!.totalTokens, null); assert.equal(result.usage[0]!.estimatedCostMicrousd, null); assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, 1);
      assert.equal((await http(client, `/integrations/jobs/${queued.jobId}/retry`, "POST", { expectedVersion: 2 })).status, 400);
      client.scenario.mode = "rate"; const limited = await enqueue(client); await drain(); result = (await panel(client)).analyses[0]!; assert.equal(result.jobState, "retry"); assert.equal(result.usage[0]!.state, "rejected");
      assert.ok((await pool.query("select run_after > now()+interval '40 seconds' as delayed from integration_jobs where id=$1", [limited.jobId])).rows[0].delayed);
      for (let index = 0; index < 2; index++) { await pool.query("update integration_jobs set run_after=now()-interval '1 second' where id=$1", [limited.jobId]); await drain(); }
      assert.equal((await panel(client)).analyses[0]!.jobState, "dead"); assert.equal(client.scenario.calls, 4); assert.ok(!logs.join("\n").includes("synthetic-private-"));
    });
    await suite.test("shared reservations serialize concurrent recipes and abandoned dispatches are not repeated", async () => {
      const client = await makeClient();
      const stored = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await json(await http(client, `/ai/connections/${client.connectionId}/budget`, "PATCH", { expectedVersion: stored.version, budget: { dailyTokenLimit: 10_000, dailyRequestLimit: 5 } }));
      const first = await enqueue(client); const second = await enqueue(client);
      const reservations = await Promise.allSettled([first, second].map((item) => db.transaction((tx) => reserveAiUsage(tx as unknown as typeof db, { workspaceId: client.workspaceId, connectionId: client.connectionId, analysisId: item.analysisId, attempt: 1, reservedTokens: 6000 })))); assert.equal(reservations.filter((item) => item.status === "fulfilled").length, 1);
      const claimed = await claimIntegrationJob(db); assert.ok(claimed); await pool.query("update connector_configs set runtime_lease_until=now()-interval '1 second' where id=$1", [client.connectionId]); await pool.query("update integration_jobs set lease_until=now()-interval '1 second' where id=$1", [claimed.job.id]);
      await drain(); await drain(); assert.equal(client.scenario.calls, 0);
      assert.ok((await db.select().from(aiUsage).where(eq(aiUsage.connectionId, client.connectionId))).some((usage) => usage.state === "unknown"));
    });
    await suite.test("workspace, CSRF, resource access, source grant revocation and FK isolation apply to AI", async () => {
      const client = await makeClient(); await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!; const foreign = await makeClient();
      assert.equal((await http(foreign, `/ai/leads/${client.leadId}`)).status, 404); assert.equal((await http(foreign, `/ai/analyses/${analysis.id}/review`, "POST", { action: "discard", expectedVersion: analysis.version })).status, 404);
      assert.equal((await http({ ...client, csrf: "" }, "/ai/analyses", "POST", { ruleId: client.rule.id, leadId: client.leadId, conversationId: client.conversationId, requestId: randomUUID() })).status, 403);
      await assert.rejects(pool.query("update ai_rules set source_connection_id=$1 where id=$2", [foreign.sourceConnectionId, client.rule.id]), /foreign key/i);
      const source = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.sourceConnectionId)))[0]!;
      await json(await http(client, `/integrations/connections/${client.sourceConnectionId}/grants/crm`, "PATCH", { expectedVersion: source.version, enabled: true, capabilities: ["communications.analyze"] }));
      assert.deepEqual((await panel(client)).analyses, []); assert.equal((await apply(client, analysis)).status, 403);
    });
    await suite.test("confirmation is required for inferred bindings and pause invalidates queued work", async () => {
      const client = await makeClient(); await db.update(communicationConversations).set({ leadLinkSource: "inferred" }).where(eq(communicationConversations.id, client.conversationId));
      const request = { ruleId: client.rule.id, conversationId: client.conversationId, leadId: client.leadId, requestId: randomUUID() };
      assert.equal((await http(client, "/ai/analyses", "POST", request)).status, 400);
      await json(await http(client, `/communications/conversations/${client.conversationId}/lead`, "PATCH", { leadId: client.leadId, expectedLeadId: client.leadId })); const queued = await enqueue(client);
      const connection = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await json(await http(client, `/integrations/connections/${client.connectionId}/pause`, "POST", { expectedVersion: connection.version })); assert.equal((await drain()).processed, 0);
      const paused = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await json(await http(client, `/integrations/connections/${client.connectionId}/resume`, "POST", { expectedVersion: paused.version })); await drain(); assert.equal(client.scenario.calls, 0); assert.equal((await panel(client)).analyses.find((item) => item.id === queued.analysisId)?.state, "failed");
    });
    await suite.test("native Quo reimport preserves human lead bindings and does not regress latest activity", async () => {
      const client = await makeClient(); const before = (await db.select().from(communicationConversations).where(eq(communicationConversations.id, client.conversationId)))[0]!;
      const [contact] = (await pool.query("insert into contacts(workspace_id,type,full_name,primary_phone,owner_membership_id,created_by_membership_id) values($1,'person','Synthetic alternate','+15005550007',$2,$2) returning id", [client.workspaceId, client.membershipId])).rows;
      const [otherLead] = await db.insert(leads).values({ workspaceId: client.workspaceId, pipelineId: client.ruleInput.pipelineId, stageId: client.fromStageId, title: "Synthetic unrelated phone match", primaryContactId: contact.id, ownerMembershipId: client.membershipId }).returning();
      await pool.query("insert into lead_contact_links(lead_id,contact_id,role) values($1,$2,'primary')", [otherLead!.id, contact.id]);
      const result = await json<{ messages: number; calls: number }>(await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.sourceConnectionId, limit: 10 })); assert.equal(result.messages, 1); assert.equal(result.calls, 1);
      const after = (await db.select().from(communicationConversations).where(eq(communicationConversations.id, client.conversationId)))[0]!;
      assert.equal(after.leadId, client.leadId); assert.equal(after.leadLinkSource, "manual"); assert.equal(after.lastActivityAt!.getTime(), before.lastActivityAt!.getTime());
      for (const table of [communicationMessages, communicationCalls]) assert.ok((await db.select({ leadId: table.leadId }).from(table).where(eq(table.conversationId, client.conversationId))).every((row) => row.leadId === client.leadId));
      await enqueue(client); await drain(); assert.equal((await panel(client)).analyses[0]!.state, "ready");
    });
    await suite.test("broad custom roles remain non-administrative and private CRM resources stay private", async () => {
      const client = await makeClient(); await enqueue(client); await drain();
      const [customRole] = (await pool.query("insert into roles(workspace_id,key,name,is_system) values($1,'synthetic-ai-wide','Synthetic AI wide',false) returning id", [client.workspaceId])).rows;
      await pool.query("insert into role_permissions(role_id,permission_id) select $1,id from permissions", [customRole.id]);
      const [user] = await db.insert(users).values({ name: "Synthetic custom role", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("synthetic-ai-password") }).returning();
      const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: client.workspaceId, userId: user!.id, roleId: customRole.id, visibilityScope: "workspace" }).returning();
      await db.insert(membershipAppGrants).values({ workspaceId: client.workspaceId, membershipId: membership!.id, appKey: "crm" });
      const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-ai-password" }); assert.equal(login.status, 200);
      const custom = { ...client, userId: user!.id, membershipId: membership!.id, cookie: login.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "" };
      custom.csrf = (await json<{ csrfToken: string }>(await http(custom, "/auth/csrf"))).csrfToken;
      assert.equal((await json<AiSettings>(await http(custom, "/ai/settings"))).canManage, false); assert.equal((await http(custom, "/ai/rules", "POST", client.ruleInput)).status, 403);
      await pool.query("update pipelines set visibility='personal',legacy_access=false where id=$1", [client.ruleInput.pipelineId]);
      assert.equal((await http(custom, `/ai/leads/${client.leadId}`)).status, 404); assert.equal((await http(custom, "/ai/analyses", "POST", { ruleId: client.rule.id, leadId: client.leadId, conversationId: client.conversationId, requestId: randomUUID() })).status, 404);
    });
    await suite.test("scheduled analysis is opt-in, starts at activation and deduplicates imported activity", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] }, { scheduleEnabled: true });
      assert.equal((await drain()).processed, 0); assert.equal(client.scenario.calls, 0);
      const recent = new Date(Date.now() - 120_000); await pool.query("update ai_rules set activated_at=now()-interval '5 minutes' where id=$1", [client.rule.id]);
      await db.update(communicationConversations).set({ lastActivityAt: recent }).where(eq(communicationConversations.id, client.conversationId));
      await drain(); assert.equal(client.scenario.calls, 1); await drain(); assert.equal(client.scenario.calls, 1);
    });
    await suite.test("manual reconciliation scans only conversations active inside the chosen date window", async () => {
      const client = await makeClient();
      const { addCalendarDays, calendarDateInTimezone, startOfCalendarDay } = await import("./ai.window.js");
      const timezone = "America/New_York";
      const today = calendarDateInTimezone(new Date(), timezone);
      const oldFrom = addCalendarDays(today, -7);
      const oldTo = addCalendarDays(today, -6);
      await updateRule(client, {
        reconciliation: { ...client.ruleInput.config.reconciliation, enabled: true, window: { mode: "custom", days: 2, from: oldFrom, to: oldTo } },
        sources: ["sms"],
      });
      const old = await json<{ runId: string }>(await http(client, "/ai/reconciliation", "POST", { ruleId: client.rule.id, from: oldFrom, to: oldTo }));
      await drain();
      const [oldRun] = await db.select().from(aiReconciliationRuns).where(eq(aiReconciliationRuns.id, old.runId));
      assert.equal(oldRun!.totalItems, 0);
      assert.equal(oldRun!.windowStart!.toISOString(), startOfCalendarDay(oldFrom, timezone).toISOString());

      const from = addCalendarDays(today, -1);
      const current = await json<{ runId: string }>(await http(client, "/ai/reconciliation", "POST", { ruleId: client.rule.id, from, to: today }));
      await drain();
      const [currentRun] = await db.select().from(aiReconciliationRuns).where(eq(aiReconciliationRuns.id, current.runId));
      assert.equal(currentRun!.totalItems, 1);
      const [analysis] = await db.select().from(aiAnalyses).where(eq(aiAnalyses.conversationId, client.conversationId)).orderBy(aiAnalyses.createdAt).limit(1);
      assert.equal(analysis!.sourceStart!.toISOString(), currentRun!.windowStart!.toISOString());
      assert.equal(analysis!.sourceEnd!.toISOString(), currentRun!.windowEnd!.toISOString());
      assert.equal(client.rule.scheduleEnabled, false);
      for (let attempt = 0; attempt < 5; attempt++) {
        const result = (await panel(client)).analyses.find((entry) => entry.id === analysis!.id);
        if (result?.state !== "pending") { assert.equal(result?.state, "ready"); break; }
        await drain();
      }
      const origin = (await pool.query("select trigger from integration_jobs where id=$1", [analysis!.jobId])).rows[0];
      assert.equal(origin.trigger, "reconciliation");
      assert.equal((await panel(client)).analyses.find((entry) => entry.id === analysis!.id)?.state, "ready");
    });
    await suite.test("a queued reconciliation can be canceled and never runs", async () => {
      const client = await makeClient();
      const { addCalendarDays, calendarDateInTimezone } = await import("./ai.window.js");
      const timezone = "America/New_York";
      const today = calendarDateInTimezone(new Date(), timezone);
      const from = addCalendarDays(today, -1);
      await updateRule(client, {
        reconciliation: { ...client.ruleInput.config.reconciliation, enabled: true },
        sources: ["sms"],
      });
      const queued = await json<{ runId: string; jobId: string }>(
        await http(client, "/ai/reconciliation", "POST", {
          ruleId: client.rule.id,
          from,
          to: today,
        }),
      );
      const canceled = await json<{ canceled: boolean }>(
        await http(client, `/ai/reconciliation/runs/${queued.runId}/cancel`, "POST"),
      );
      assert.equal(canceled.canceled, true);
      const [run] = await db
        .select()
        .from(aiReconciliationRuns)
        .where(eq(aiReconciliationRuns.id, queued.runId));
      assert.equal(run!.state, "canceled");
      assert.equal(run!.errorCode, "ai_reconciliation_canceled");
      const [job] = await db
        .select()
        .from(integrationJobs)
        .where(eq(integrationJobs.id, queued.jobId));
      assert.equal(job!.state, "dead");
      assert.equal((await drain()).processed, 0);
      assert.equal(
        (await http(client, `/ai/reconciliation/runs/${queued.runId}/cancel`, "POST")).status,
        200,
      );
      await json(await http(client, `/ai/reconciliation/runs/${queued.runId}/archive`, "POST"));
      const scans = await json<{ runs: Array<{ id: string }> }>(await http(client, "/ai/reconciliation/runs"));
      assert.ok(!scans.runs.some((run) => run.id === queued.runId));
      assert.equal((await http(await makeClient(), `/ai/reconciliation/runs/${queued.runId}/cancel`, "POST")).status, 404);
    });
    await suite.test("review and CRM writes roll back together when audit persistence fails", async () => {
      const client = await makeClient(); await enqueue(client); await drain(); const result = (await panel(client)).analyses[0]!;
      await pool.query("create function synthetic_ai_audit_failure() returns trigger language plpgsql as $$ begin if NEW.action='ai.analysis.applied' then raise exception 'synthetic audit failure'; end if; return NEW; end $$");
      await pool.query("create trigger synthetic_ai_audit before insert on audit_logs for each row execute function synthetic_ai_audit_failure()");
      try { assert.equal((await apply(client, result)).status, 500); } finally { await pool.query("drop trigger synthetic_ai_audit on audit_logs"); await pool.query("drop function synthetic_ai_audit_failure()"); }
      const [lead] = await db.select().from(leads).where(eq(leads.id, client.leadId)); assert.equal(lead!.stageId, client.fromStageId); assert.deepEqual(lead!.customFields, {}); assert.equal((await panel(client)).analyses[0]!.state, "ready"); assert.equal((await pool.query("select id from lead_stage_movements where lead_id=$1", [client.leadId])).rowCount, 0);
    });
    await suite.test("planner review edits activities/requests, persists provenance atomically and deduplicates concurrent approvals and reanalysis", async () => {
      const client = await makeClient(); const boardId = await enablePlanner(client);
      await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!;
      assert.equal(analysis.state, "ready"); assert.equal(analysis.output!.criticalPoints!.length, 1);
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      const body = { action: "apply", expectedVersion: analysis.version, changes: analysis.output!.proposedChanges.map((change, index) => ({ index, ...(change.kind === "activity" || change.kind === "work_request" ? { value: { ...change.value, title: `Reviewed ${change.kind}` } } : {}) })) };
      const replies = await Promise.all([http(client, `/ai/analyses/${analysis.id}/review`, "POST", body), http(client, `/ai/analyses/${analysis.id}/review`, "POST", body)]);
      assert.deepEqual(replies.map((response) => response.status).sort(), [200, 409]);
      const activity = (await pool.query("select * from activities where workspace_id=$1", [client.workspaceId])).rows[0];
      assert.equal(activity.title, "Reviewed activity"); assert.equal(activity.lead_id, client.leadId); assert.equal(activity.owner_membership_id, client.membershipId); assert.equal(activity.calendar_sync_enabled, false); assert.equal(activity.due_at, null);
      const request = (await pool.query("select * from work_requests where workspace_id=$1", [client.workspaceId])).rows[0];
      assert.equal(request.title, "Reviewed work_request"); assert.equal(request.board_id, boardId); assert.equal(request.status, "new"); assert.equal(request.custom_fields.aiAnalysisId, analysis.id); assert.equal(request.custom_fields.leadId, client.leadId);
      assert.equal((await pool.query("select id from ai_action_applications where workspace_id=$1", [client.workspaceId])).rowCount, 2);
      await enqueue(client); await drain(); const repeated = (await panel(client)).analyses[0]!;
      await json(await apply(client, repeated));
      for (const table of ["activities", "work_requests"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 1);
      assert.equal((await pool.query("select id from audit_logs where workspace_id=$1 and action='ai.analysis.applied'", [client.workspaceId])).rowCount, 2);
    });
    await suite.test("limited automatic applies only eligible actions and leaves work requests editable for human review after its own stage movement", async () => {
      const client = await makeClient(); await enablePlanner(client, "automatic"); await enqueue(client); await drain();
      const analysis = (await panel(client)).analyses[0]!;
      assert.equal(analysis.state, "ready"); assert.equal(analysis.blockedBy, null);
      assert.equal(analysis.appliedChanges.length, 3);
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      assert.equal((await pool.query("select id from work_requests where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      const index = analysis.output!.proposedChanges.findIndex((change) => change.kind === "work_request");
      await json(await http(client, `/ai/analyses/${analysis.id}/review`, "POST", { action: "apply", expectedVersion: analysis.version, changes: [{ index }] }));
      assert.equal((await panel(client)).analyses[0]!.state, "applied");
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 1);
      assert.equal((await pool.query("select id from work_requests where workspace_id=$1", [client.workspaceId])).rowCount, 1);
    });
    await suite.test("automatic never creates dated/low-confidence activities and applies terminal stages only with explicit evidence", async () => {
      for (const type of ["datedActivity", "lowActivityConfidence"] as const) {
        const client = await makeClient(); await enablePlanner(client, "automatic"); client.scenario[type] = true;
        await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!;
        assert.equal(analysis.state, "ready");
        assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 0);
        assert.equal((await pool.query("select id from work_requests where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      }
      const client = await makeClient(); client.scenario.terminal = true;
      await updateRule(client, { mode: "automatic", transitions: [], reconciliation: { ...client.ruleInput.config.reconciliation, enabled: true, autoApplyConfidence: 0.9, stageMappings: [{ outcome: "won", stageId: client.wonStageId }] } });
      await enqueue(client); await drain();
      assert.equal((await panel(client)).analyses[0]!.state, "applied");
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.status, "won");
    });
    await suite.test("automatic applies an authorized open-stage outcome mapping without a separate transition", async () => {
      const client = await makeClient(); client.scenario.mappedOpen = true;
      await updateRule(client, { mode: "automatic", transitions: [], reconciliation: { ...client.ruleInput.config.reconciliation, enabled: true, autoApplyConfidence: 0.9, stageMappings: [{ outcome: "qualified", stageId: client.toStageId }] } });
      await enqueue(client); await drain();
      const analysis = (await panel(client)).analyses[0]!;
      assert.equal(analysis.state, "applied");
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.stageId, client.toStageId);
    });
    await suite.test("planner applies activity and work-request updates only through review, with provenance and idempotency", async () => {
      const client = await makeClient(); await enablePlanner(client);
      const [existingActivity] = await db.insert(activities).values({ workspaceId: client.workspaceId, leadId: client.leadId, title: "Existing follow-up activity", type: "task", status: "pending", priority: "normal", ownerMembershipId: client.membershipId, createdByMembershipId: client.membershipId, visibility: "personal" }).returning();
      const [board] = await db.insert(workRequestBoards).values({ workspaceId: client.workspaceId, name: "Existing review board", visibility: "workspace", ownerMembershipId: client.membershipId, createdByMembershipId: client.membershipId, legacyAccess: false }).returning();
      const [existingRequest] = await db.insert(workRequests).values({ workspaceId: client.workspaceId, boardId: board!.id, title: "Existing inspection request", status: "new", priority: "normal", ownerMembershipId: client.membershipId, createdByMembershipId: client.membershipId, relatedProjectRef: `lead:${client.leadId}`, customFields: { leadId: client.leadId } }).returning();
      client.scenario.updates = true; client.scenario.activityId = existingActivity!.id; client.scenario.workRequestId = existingRequest!.id;
      await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!;
      assert.ok(analysis.output!.proposedChanges.some((change) => change.kind === "activity_update")); assert.ok(analysis.output!.proposedChanges.some((change) => change.kind === "work_request_update"));
      const updateApply = await apply(client, analysis);
      if (updateApply.status !== 200) console.error("AI update apply failure", await updateApply.clone().text(), logs.slice(-20));
      await json(updateApply);
      assert.equal((await pool.query("select status from activities where id=$1", [existingActivity!.id])).rows[0].status, "completed");
      assert.equal((await pool.query("select status from work_requests where id=$1", [existingRequest!.id])).rows[0].status, "in_progress");
      assert.equal((await pool.query("select count(*)::int count from ai_action_applications where workspace_id=$1 and kind in ('activity_update','work_request_update')", [client.workspaceId])).rows[0].count, 2);
      await enqueue(client); await drain(); await json(await apply(client, (await panel(client)).analyses[0]!));
      assert.equal((await pool.query("select count(*)::int count from ai_action_applications where workspace_id=$1 and kind in ('activity_update','work_request_update')", [client.workspaceId])).rows[0].count, 2);
    });
    await suite.test("planner authorization, board tenancy and audit failure cannot leave partial activities or work requests", async () => {
      const client = await makeClient(); await enablePlanner(client);
      const foreign = await makeClient(); const { board } = await json<{ board: { id: string } }>(await http(foreign, "/work-request-boards", "POST", { name: "Foreign board", visibility: "workspace" }));
      assert.equal((await http(client, `/ai/rules/${client.rule.id}`, "PATCH", { ...client.ruleInput, expectedVersion: client.rule.version, config: { ...client.ruleInput.config, planner: { ...client.ruleInput.config.planner, workRequestBoardId: board.id } } })).status, 400);
      await enqueue(client); await drain(); const analysis = (await panel(client)).analyses[0]!;
      await pool.query("create function synthetic_ai_planner_audit_failure() returns trigger language plpgsql as $$ begin if NEW.action='ai.analysis.applied' then raise exception 'synthetic planner rollback'; end if; return NEW; end $$");
      await pool.query("create trigger synthetic_ai_planner_audit before insert on audit_logs for each row execute function synthetic_ai_planner_audit_failure()");
      try { assert.equal((await apply(client, analysis)).status, 500); } finally { await pool.query("drop trigger synthetic_ai_planner_audit on audit_logs"); await pool.query("drop function synthetic_ai_planner_audit_failure()"); }
      for (const table of ["activities", "work_requests", "ai_action_applications"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 0);
      assert.equal((await panel(client)).analyses[0]!.state, "ready");
      await pool.query("delete from role_permissions where role_id=(select role_id from workspace_memberships where id=$1) and permission_id=(select id from permissions where key='activities.create.workspace')", [client.membershipId]);
      assert.equal((await apply(client, analysis)).status, 403);
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 0);
    });
    await suite.test("daily report includes unlinked operations contacts, deterministic scoped metrics, PDF and idempotent CRM actions", async () => {
      const client = await makeClient();
      await enablePlanner(client);
      client.scenario.crmLeadDescription = "Requested a roof inspection and a return call.";
      await updateRule(client, { reconciliation: { ...client.ruleInput.config.reconciliation, stageMappings: [{ outcome: "qualified", stageId: client.toStageId }] } });
      await reportSourceReady(client);
      await db.update(communicationConversations).set({ participants: [{ phone: "+15005550007" }] }).where(eq(communicationConversations.id, client.conversationId));
      const now = new Date(Date.now() - 5000);
      const [unlinked] = await db.insert(communicationConversations).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, provider: "quo", externalId: `CN${randomUUID()}`, title: "Existing customer operational issue", participants: [{ phone: "+15005550007" }], lastActivityAt: now }).returning();
      await db.insert(communicationMessages).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: unlinked!.id, provider: "quo", externalId: `MS${randomUUID()}`, body: "The team arrived late. Please call me about the roof inspection.", direction: "inbound", status: "received", receivedAt: now, createdAt: now });
      const [excluded] = await db.insert(communicationChannels).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, provider: "quo", type: "phone", label: "Other business excluded", externalId: "PNexcluded", address: "+15005550999" }).returning();
      await db.insert(communicationMessages).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: excluded!.id, provider: "quo", externalId: `MS${randomUUID()}`, body: "private-foreign-context must not enter this report", direction: "inbound", status: "received", receivedAt: now });
      const requestId = randomUUID();
      const first = await enqueueReport(client, requestId);
      assert.equal((await enqueueReport(client, requestId)).reportId, first.reportId);
      const report = await finishReport(client, first.reportId);
      assert.equal(report.state, "partial", JSON.stringify({ code: report.errorCode, items: report.items?.map((item) => item.errorCode) }));
      assert.equal(report.failedItems, 0, `${JSON.stringify(report.items?.map((item) => ({ id: item.id, errorCode: item.errorCode })))}\n${logs.slice(-8).join("\n")}`); assert.ok(report.coverage.warnings.includes("observation_period_still_open"));
      assert.equal(report.metrics!.messages, 2);
      assert.equal(report.metrics!.calls, 0);
      assert.equal(report.metrics!.conversations, 2);
      assert.equal(report.metrics!.externalContacts, 1);
      assert.ok(report.items!.some((item) => item.conversationId === unlinked!.id && item.leadId === null && item.outputs.some((output) => output.area === "operations")));
      assert.ok(report.narrative!.executiveSummary.length > 20);
      assert.ok(report.actions!.some((action) => action.kind === "stage"));
      for (const table of ["activities", "work_requests"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 0);
      const pdf = await http(client, `/ai/reports/${report.id}/pdf`);
      assert.equal(pdf.status, 200); assert.equal(pdf.headers.get("content-type"), "application/pdf");
      assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
      assert.equal(report.executive?.version, 2); assert.equal(report.executive?.revision, 1);
      assert.equal(report.metrics!.business?.policyVersion, "customer-cycle-v1");
      const callsBeforeExecutiveRefresh = client.scenario.calls;
      await json(await http(client, `/ai/reports/${report.id}/executive`, "POST", {}));
      const refreshedEdition = await json<AiDailyReport>(await http(client, `/ai/reports/${report.id}`));
      assert.equal(refreshedEdition.executive?.revision, 2);
      assert.deepEqual(refreshedEdition.actions?.map((action) => action.id), report.actions?.map((action) => action.id));
      assert.equal(client.scenario.calls, callsBeforeExecutiveRefresh);
      const changes = report.actions!.filter((action) => action.leadId === client.leadId).map((action) => ({ id: action.id, expectedVersion: action.version, action: "apply" }));
      const responses = await Promise.all([http(client, `/ai/reports/${report.id}/actions`, "POST", { changes }), http(client, `/ai/reports/${report.id}/actions`, "POST", { changes })]);
      for (const response of responses) {
        const result = await json<{ results: Array<{ state: string; errorCode?: string }> }>(response);
        assert.ok(result.results.every((entry) => entry.state === "applied"), JSON.stringify(result));
      }
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.stageId, client.toStageId);
      for (const table of ["activities", "work_requests"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 1);
      const regenerated = await finishReport(client, (await enqueueReport(client)).reportId);
      const repeated = regenerated.actions!.filter((action) => action.leadId === client.leadId && action.kind !== "stage").map((action) => ({ id: action.id, expectedVersion: action.version, action: "apply" }));
      const result = await json<{ results: Array<{ state: string; errorCode?: string }> }>(await http(client, `/ai/reports/${regenerated.id}/actions`, "POST", { changes: repeated }));
      assert.ok(result.results.every((entry) => entry.state === "applied"), JSON.stringify(result));
      for (const table of ["activities", "work_requests"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 1);
      const foreign = await makeClient();
      assert.equal((await http(foreign, `/ai/reports/${report.id}`)).status, 404);
      assert.equal((await http(foreign, `/ai/reports/${report.id}/pdf`)).status, 404);
      assert.equal((await http(foreign, `/ai/reports/${report.id}/actions`, "POST", { changes })).status, 404);
    });
    await suite.test("a closed daily period reaches Ready and uses inclusive local start and exclusive end boundaries", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] }); await reportSourceReady(client);
      const { addCalendarDays, calendarDateInTimezone, startOfCalendarDay } = await import("./ai.window.js");
      const timezone = "America/New_York";
      const today = calendarDateInTimezone(new Date(), timezone);
      const previous = addCalendarDays(today, -1);
      const start = startOfCalendarDay(previous, timezone);
      const end = startOfCalendarDay(today, timezone);
      await db.update(communicationMessages).set({ receivedAt: start, createdAt: start }).where(eq(communicationMessages.conversationId, client.conversationId));
      await db.insert(communicationMessages).values([new Date(start.getTime() - 1), end].map((at) => ({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: client.conversationId, provider: "quo", externalId: `MS${randomUUID()}`, body: "Outside the chosen observation period.", direction: "inbound", status: "received", receivedAt: at, createdAt: at })));
      const queued = await json<{ reportId: string }>(await http(client, "/ai/reports", "POST", { ruleId: client.rule.id, from: previous, to: previous, requestId: randomUUID() }));
      const report = await finishReport(client, queued.reportId);
      assert.equal(report.state, "ready", JSON.stringify(report.coverage)); assert.equal(report.metrics!.messages, 1);
      assert.equal(report.from, previous); assert.equal(report.to, previous);
      assert.ok(!report.coverage.warnings.includes("observation_period_still_open"));
    });
    await suite.test("daily report chunks all messages and reads more than three calls without the individual lead excerpt caps", async () => {
      const client = await makeClient(); await reportSourceReady(client);
      const now = new Date(Date.now() - 5000);
      await db.insert(communicationMessages).values(Array.from({ length: 65 }, (_, index) => ({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: client.conversationId, provider: "quo", externalId: `MS${randomUUID()}`, body: `Message ${index}: roof inspection. ${"Explicit source content. ".repeat(28)}`, direction: "inbound", status: "received", receivedAt: now, createdAt: now })));
      await db.insert(communicationCalls).values(Array.from({ length: 4 }, () => ({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, conversationId: client.conversationId, provider: "quo", externalId: `AC${randomUUID()}`, direction: "inbound", status: "completed", startedAt: now, completedAt: now, leadId: client.leadId })));
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.state, "partial", JSON.stringify(report.items?.map((item) => item.errorCode))); assert.equal(report.failedItems, 0);
      assert.equal(report.metrics!.messages, 66); assert.equal(report.metrics!.calls, 5);
      assert.equal(client.scenario.transcripts, 5); assert.equal(report.coverage.transcriptsAvailable, 5);
      assert.ok(report.items![0]!.chunkCount > 2);
      assert.equal(report.items![0]!.nextChunk, report.items![0]!.chunkCount);
      assert.equal((await pool.query("select id from ai_analyses where workspace_id=$1", [client.workspaceId])).rowCount, 0);
    });
    await suite.test("missing call content remains visible as partial coverage without inferring human dialogue or service completion", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["calls"] }); await reportSourceReady(client);
      client.scenario.transcriptStatus = "in-progress"; client.scenario.summaryUnavailable = true;
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.state, "partial"); assert.equal(report.coverage.unavailableCalls, 1);
      assert.equal(report.metrics!.dialogueContacts, 0); assert.equal(report.metrics!.salesOutcomes.service_completed, undefined);
      assert.equal(report.actions!.length, 0); assert.ok(report.coverage.warnings.includes("quo_call_content_unavailable"));
    });
    await suite.test("report action permission revocation and audit failure cannot leave partial CRM effects", async () => {
      const client = await makeClient(); await enablePlanner(client); await reportSourceReady(client);
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      const action = report.actions!.find((entry) => entry.kind === "activity")!;
      const changes = [{ id: action.id, expectedVersion: action.version, action: "apply" }];
      await pool.query("delete from role_permissions where role_id=(select role_id from workspace_memberships where id=$1) and permission_id=(select id from permissions where key='activities.create.workspace')", [client.membershipId]);
      let response = await json<{ results: Array<{ errorCode?: string }> }>(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes }));
      assert.equal(response.results[0]!.errorCode, "ai_activity_create_denied");
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      await pool.query("insert into role_permissions(role_id,permission_id) select m.role_id,p.id from workspace_memberships m,permissions p where m.id=$1 and p.key='activities.create.workspace'", [client.membershipId]);
      await pool.query("create function synthetic_report_audit_failure() returns trigger language plpgsql as $$ begin if NEW.action='ai.report.action.applied' then raise exception 'synthetic report audit failure'; end if; return NEW; end $$");
      await pool.query("create trigger synthetic_report_audit before insert on audit_logs for each row execute function synthetic_report_audit_failure()");
      try {
        response = await json(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes }));
        assert.equal(response.results[0]!.errorCode, "ai_report_action_failed");
      } finally { await pool.query("drop trigger synthetic_report_audit on audit_logs"); await pool.query("drop function synthetic_report_audit_failure()"); }
      assert.equal((await pool.query("select id from activities where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      assert.equal((await pool.query("select id from ai_report_effects where workspace_id=$1", [client.workspaceId])).rowCount, 0);
      const applied = await json<{ results: Array<{ state: string }> }>(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes }));
      assert.equal(applied.results[0]!.state, "applied");
    });
    await suite.test("report analyzes call-only records and exposes their persisted transcript/summary evidence", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["calls"] }); await reportSourceReady(client);
      const now = new Date(Date.now() - 5000);
      const [call] = await db.insert(communicationCalls).values({ workspaceId: client.workspaceId, connectorConfigId: client.sourceConnectionId, channelId: client.channelId, provider: "quo", externalId: `AC${randomUUID()}`, direction: "inbound", status: "completed", participants: ["+15005550007"], startedAt: now, completedAt: now }).returning();
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      const item = report.items!.find((entry) => entry.callIds.includes(call!.id));
      assert.ok(item); assert.equal(item!.conversationId, null); assert.ok(item!.callSources.some((source) => source.kind === "transcript")); assert.ok(item!.callSources.some((source) => source.kind === "summary"));
      assert.ok(report.metrics!.calls >= 1); assert.ok(report.metrics!.externalContacts >= 1);
      const stored = (await db.select().from(communicationCalls).where(eq(communicationCalls.id, call!.id)))[0]!;
      assert.equal(stored.contentStatus, "complete"); assert.ok(stored.contentFetchedAt);
    });
    await suite.test("a canceled report can be resumed without losing completed items", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] }); await reportSourceReady(client);
      const queued = await enqueueReport(client);
      await json(await http(client, `/ai/reports/${queued.reportId}/state`, "POST", { operation: "cancel" }));
      await json(await http(client, `/ai/reports/${queued.reportId}/state`, "POST", { operation: "retry" }));
      const resumed = await finishReport(client, queued.reportId);
      assert.notEqual(resumed.state, "canceled"); assert.equal(resumed.failedItems, 0); assert.equal(resumed.processedItems, resumed.totalItems);
    });
    await suite.test("Groq reports switch models on a model limit and can be resumed on another model", async () => {
      const client = await makeClient(); await reportSourceReady(client);
      const groqKey = `groq-synthetic-${client.workspaceId}`;
      const { connection } = await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "groq", label: "Synthetic Groq", credentials: { apiKey: groqKey }, capabilities: ["ai.read", "ai.analyze", "ai.apply"] }));
      scenarios.set(groqKey, client.scenario);
      await json(await http(client, `/integrations/connections/${connection.id}/test`, "POST"));
      client.ruleInput = { ...client.ruleInput, name: "Synthetic Groq report", connectionId: connection.id, config: { ...client.ruleInput.config, model: "openai/gpt-oss-20b", sources: ["sms"] } };
      client.rule = (await json<{ rule: AiRule }>(await http(client, "/ai/rules", "POST", client.ruleInput))).rule;
      client.scenario.rateLimitReportModel = "openai/gpt-oss-20b";
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.state, "partial"); assert.equal(report.model, "openai/gpt-oss-120b"); assert.equal(report.failedItems, 0);
      const used = await pool.query("select model from ai_report_usage where report_id=$1 order by attempt", [report.id]);
      assert.ok(used.rows.some((row) => row.model === "openai/gpt-oss-20b")); assert.ok(used.rows.some((row) => row.model === "openai/gpt-oss-120b"));
      await json(await http(client, `/ai/reports/${report.id}/state`, "POST", { operation: "retry", model: "qwen/qwen3.8-27b" }));
      const resumed = await finishReport(client, report.id);
      assert.equal(resumed.model, "qwen/qwen3.8-27b"); assert.equal(resumed.failedItems, 0); assert.equal(resumed.processedItems, resumed.totalItems);
    });
    await suite.test("report creates a contact and Sales lead, links the conversation and reopens a lost card", async () => {
      const client = await makeClient();
      await db.update(communicationConversations).set({ participants: [{ phone: "+15005550123", name: "Report Customer" }], title: "Report Customer", leadId: null, contactId: null }).where(eq(communicationConversations.id, client.conversationId));
      await db.insert(fieldDefinitions).values({ workspaceId: client.workspaceId, entityType: "contact", key: "favorite_color", label: "Favorite color", dataType: "text", visibilityRules: {} });
      await updateRule(client, { allowedContactFields: ["custom.favorite_color"] });
      client.scenario.crmContactName = "Report Customer"; client.scenario.crmLeadDescription = "Requested a roof inspection."; client.scenario.crmContactCustom = { key: "custom.favorite_color", value: "green" };
      await reportSourceReady(client);
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      const create = report.actions?.find((action) => action.kind === "lead_create"); assert.ok(create, JSON.stringify(report.actions));
      const applied = await json<{ results: Array<{ id: string; state: string; resourceId?: string; errorCode?: string }> }>(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes: [{ id: create!.id, expectedVersion: create!.version, action: "apply" }] }));
      assert.equal(applied.results[0]!.state, "applied", applied.results[0]!.errorCode);
      const [contact] = await db.select().from(contacts).where(and(eq(contacts.workspaceId, client.workspaceId), eq(contacts.fullName, "Report Customer")));
      assert.ok(contact); assert.equal(contact!.customFields.favorite_color, "green"); const [lead] = await db.select().from(leads).where(eq(leads.id, applied.results[0]!.resourceId!));
      assert.ok(lead); const [pipeline] = await db.select().from(pipelines).where(eq(pipelines.id, lead!.pipelineId));
      assert.equal(pipeline!.key, "sales"); assert.equal(lead!.primaryContactId, contact!.id); assert.equal(lead!.status, "open");
      const item = report.items!.find((entry) => entry.id === create!.itemId)!;
      const evidenceDates = create!.evidence.map((entry) => item.evidenceSources.find((source) => source.id === entry.sourceId)!.occurredAt).map(Date.parse);
      assert.equal(lead!.acquiredAt?.getTime(), Math.min(...evidenceDates));
      const [conversation] = await db.select().from(communicationConversations).where(eq(communicationConversations.id, client.conversationId));
      assert.equal(conversation!.contactId, contact!.id); assert.equal(conversation!.leadId, lead!.id);

      const [lost] = await db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, client.workspaceId), eq(pipelineStages.pipelineId, lead!.pipelineId), eq(pipelineStages.type, "lost")));
      await db.update(leads).set({ stageId: lost!.id, status: "lost", closedAt: new Date() }).where(eq(leads.id, lead!.id));
      client.scenario.crmContactName = undefined; client.scenario.crmLeadDescription = undefined;
      await reportSourceReady(client);
      const reopenedReport = await finishReport(client, (await enqueueReport(client)).reportId);
      const reopen = reopenedReport.actions?.find((action) => action.kind === "lead_reopen"); assert.ok(reopen, JSON.stringify(reopenedReport.actions));
      const reopened = await json<{ results: Array<{ state: string; errorCode?: string }> }>(await http(client, `/ai/reports/${reopenedReport.id}/actions`, "POST", { changes: [{ id: reopen!.id, expectedVersion: reopen!.version, action: "apply" }] }));
      assert.equal(reopened.results[0]!.state, "applied", reopened.results[0]!.errorCode);
      const [reopenedLead] = await db.select().from(leads).where(eq(leads.id, lead!.id)); assert.equal(reopenedLead!.status, "open"); assert.equal(reopenedLead!.stageId, (await db.select().from(pipelineStages).where(and(eq(pipelineStages.pipelineId, lead!.pipelineId), eq(pipelineStages.type, "open"))).orderBy(pipelineStages.order))[0]!.id);
    });
    await suite.test("a reviewed request on an existing card creates a >90-day acquisition at the evidence date, once", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] });
      const original = new Date(Date.now() - 200 * 86_400_000), last = new Date(Date.now() - 100 * 86_400_000);
      await db.update(leads).set({ acquiredAt: original, acquisitionDateSource: "historical_import", createdAt: original }).where(eq(leads.id, client.leadId));
      await db.insert(crmServices).values({ workspaceId: client.workspaceId, provider: "manual", sourceEntity: "service", externalId: "old-first", leadId: client.leadId, title: "Old first cleaning", status: "completed", occurredAt: last, countsAsService: true });
      await reportSourceReady(client);
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.metrics!.business!.newLeads, 0);
      const update = report.actions!.find((action) => action.kind === "lead_update"); assert.ok(update);
      const result = await json<{ results: Array<{ state: string; errorCode?: string }> }>(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes: [{ id: update!.id, expectedVersion: update!.version, action: "apply" }] }));
      assert.equal(result.results[0]!.state, "applied", result.results[0]!.errorCode);
      const requests = await db.select().from(crmAcquisitionRequests).where(eq(crmAcquisitionRequests.workspaceId, client.workspaceId)); assert.equal(requests.length, 1);
      const [message] = await db.select().from(communicationMessages).where(eq(communicationMessages.conversationId, client.conversationId));
      assert.equal(requests[0]!.occurredAt.getTime(), message!.receivedAt!.getTime());
      await json(await http(client, `/ai/reports/${report.id}/actions`, "POST", { changes: [{ id: update!.id, expectedVersion: update!.version, action: "apply" }] }));
      assert.equal((await db.select().from(crmAcquisitionRequests).where(eq(crmAcquisitionRequests.workspaceId, client.workspaceId))).length, 1);
      await json(await http(client, `/ai/reports/${report.id}/executive`, "POST", {}));
      const refreshed = await json<AiDailyReport>(await http(client, `/ai/reports/${report.id}`));
      assert.equal(refreshed.metrics!.business!.newLeads, 1); assert.equal(refreshed.metrics!.business!.reactivatedLeads, 1); assert.equal(refreshed.metrics!.business!.wonLeads, 0);
      assert.equal((await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!.status, "open");
    });
    await suite.test("DeepSeek evidence fallback cannot propose CRM creation for an unlinked person", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] }); await reportSourceReady(client);
      await db.update(communicationConversations).set({ leadId: null, contactId: null, title: "Unlinked report contact", participants: [{ phone: "+15005554444", name: "Unlinked report contact" }] }).where(eq(communicationConversations.id, client.conversationId));
      const apiKey = `deepseek-synthetic-${client.workspaceId}`; scenarios.set(apiKey, client.scenario);
      const { connection } = await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "deepseek", label: "Synthetic DeepSeek", credentials: { apiKey }, capabilities: ["ai.read", "ai.analyze", "ai.apply"] }));
      await json(await http(client, `/integrations/connections/${connection.id}/test`, "POST"));
      client.ruleInput = { ...client.ruleInput, connectionId: connection.id, config: { ...client.ruleInput.config, model: "deepseek-chat" } };
      client.rule = (await json<{ rule: AiRule }>(await http(client, "/ai/rules", "POST", client.ruleInput))).rule;
      client.scenario.mode = "fabricated";
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.state, "partial"); assert.equal(report.failedItems, 0);
      assert.ok(report.items!.some((item) => item.warnings.includes("ai_evidence_fallback")));
      assert.equal(report.actions!.length, 0);
    });
    await suite.test("report evidence validation and uncertain dispatch remain partial and are never retried silently", async () => {
      for (const mode of ["fabricated", "uncertain"] as const) {
        const client = await makeClient(); await updateRule(client, { sources: ["sms"] }); await reportSourceReady(client); client.scenario.mode = mode;
        const report = await finishReport(client, (await enqueueReport(client)).reportId);
        assert.equal(report.state, "partial"); assert.equal(report.failedItems, 1);
        assert.equal(report.items![0]!.errorCode, mode === "fabricated" ? "ai_evidence_invalid" : "ai_request_uncertain");
        const calls = client.scenario.calls; await drain(); assert.equal(client.scenario.calls, calls);
        if (mode === "uncertain") {
          assert.equal(report.usage.unknownRequests, 1);
          client.scenario.mode = "ok";
          await json(await http(client, `/ai/reports/${report.id}/state`, "POST", { operation: "retry" }));
          const retried = await finishReport(client, report.id); assert.equal(retried.state, "partial"); assert.equal(retried.failedItems, 0); assert.equal(retried.processedItems, 1); assert.equal(retried.usage.unknownRequests, 1);
        }
      }
    });
    await suite.test("report budget is shared with lead analyses and can resume after limits are adjusted", async () => {
      const client = await makeClient(); await updateRule(client, { sources: ["sms"] }); await reportSourceReady(client);
      let stored = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await json(await http(client, `/ai/connections/${client.connectionId}/budget`, "PATCH", { expectedVersion: stored.version, budget: { dailyTokenLimit: 500000, dailyRequestLimit: 1 } }));
      const report = await finishReport(client, (await enqueueReport(client)).reportId);
      assert.equal(report.errorCode, "ai_daily_limit_reached"); assert.equal(report.state, "summarizing");
      const settings = await json<AiSettings>(await http(client, "/ai/settings")); assert.equal(settings.connections.find((entry) => entry.id === client.connectionId)!.usage!.requests, 1);
      stored = (await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)))[0]!;
      await json(await http(client, `/ai/connections/${client.connectionId}/budget`, "PATCH", { expectedVersion: stored.version, budget: { dailyTokenLimit: 500000, dailyRequestLimit: 20 } }));
      await json(await http(client, `/ai/reports/${report.id}/state`, "POST", { operation: "retry" }));
      const resumed = await finishReport(client, report.id); assert.equal(resumed.state, "partial"); assert.equal(resumed.failedItems, 0); assert.equal(resumed.errorCode, null);
    });
    await suite.test("reports can be canceled and archived, and the daily schedule catches up after its configured minute", async () => {
      const client = await makeClient(); await reportSourceReady(client);
      const queued = await enqueueReport(client);
      await json(await http(client, `/ai/reports/${queued.reportId}/state`, "POST", { operation: "cancel" }));
      assert.equal((await finishReport(client, queued.reportId)).state, "canceled");
      await json(await http(client, `/ai/reports/${queued.reportId}/state`, "POST", { operation: "archive" }));
      assert.equal((await json<{ reports: AiDailyReport[] }>(await http(client, "/ai/reports"))).reports.length, 0);
      assert.equal((await json<{ reports: AiDailyReport[] }>(await http(client, "/ai/reports?archived=true"))).reports.length, 1);
      await updateRule(client, { reporting: { enabled: true, runAt: "00:00", timezone: "UTC", channelRoles: [] } });
      const { scheduleDailyReports } = await import("./ai.report-service.js");
      await scheduleDailyReports(db); await scheduleDailyReports(db);
      assert.equal((await pool.query("select id from ai_reports where workspace_id=$1 and scheduled_day is not null", [client.workspaceId])).rowCount, 1);
      await updateRule(client, { reporting: { enabled: false, runAt: "00:00", timezone: "UTC", channelRoles: [] } });
    });
    await suite.test("daily report browser generates, exports, applies actions and separates Workflows from AI", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" || !process.env.SCALYNS_PLAYWRIGHT_MODULE ? "Use --ai --browser with SCALYNS_PLAYWRIGHT_MODULE" : false, timeout: 180_000 }, async () => {
      const client = await makeClient(); await enablePlanner(client); await reportSourceReady(client);
      const { checkAiReportsBrowser } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkAiReportsBrowser({ apiBase: base, client, drain });
      for (const table of ["activities", "work_requests"]) assert.equal((await pool.query(`select id from ${table} where workspace_id=$1`, [client.workspaceId])).rowCount, 1);
    });
    await suite.test("planner browser reviews and edits real activity/work request proposals before applying", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" || !process.env.SCALYNS_PLAYWRIGHT_MODULE ? "Use --ai --browser with SCALYNS_PLAYWRIGHT_MODULE" : false, timeout: 120_000 }, async () => {
      const client = await makeClient(); await enablePlanner(client);
      const { checkAiPlannerBrowser } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkAiPlannerBrowser({ apiBase: base, client, drain });
      for (const table of ["activities", "work_requests"]) {
        const records = (await pool.query(`select title from ${table} where workspace_id=$1`, [client.workspaceId])).rows;
        assert.equal(records.length, 1); assert.ok(records[0].title.startsWith("Edited planner"));
      }
    });
    await suite.test("AI browser: visual recipes, explicit binding, evidence, edited approval and languages/themes", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" || !process.env.SCALYNS_PLAYWRIGHT_MODULE ? "Use --ai --browser with SCALYNS_PLAYWRIGHT_MODULE" : false, timeout: 120_000 }, async () => {
      const client = await makeClient(false); await db.update(communicationConversations).set({ leadLinkSource: "inferred" }).where(eq(communicationConversations.id, client.conversationId));
      const { checkAiBrowsers } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkAiBrowsers({ apiBase: base, client, drain, verify: async () => { const [lead] = await db.select().from(leads).where(eq(leads.id, client.leadId)); assert.ok(String(lead!.customFields.ai_need).startsWith("Edited in browser")); assert.equal(lead!.stageId, client.toStageId); } });
    });
  } finally { suite.mock.restoreAll(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); await pool.end(); }
});








