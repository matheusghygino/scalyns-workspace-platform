import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const url = process.env.WORKFLOWS_TEST_DATABASE_URL;
test("Automation engine: durable runs, triggers, conditions, actions and cascades", { skip: url ? false : "Run node scripts/test-integrations.mjs --workflows", timeout: 240_000 }, async (suite) => {
  const address = new URL(url!); assert.ok(["localhost", "127.0.0.1"].includes(address.hostname)); assert.equal(address.pathname, "/scalyns_workflows_test");
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, createDefaultPipeline, createNativePipeline, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, pipelineStages, leads, leadNotes, activities, automationFlows, automationRuns, automationRunSteps } = await import("@scalyns/db");
  const { eq } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js"); const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { loadApiEnv } = await import("../../shared/env.js"); const { createApiServer } = await import("../../server.js");
  const env = loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-workflow-csrf-key", SECRETS_ENCRYPTION_KEY: "synthetic-workflow-encryption-key", INTERNAL_JOB_TOKEN: "synthetic-workflow-worker", AUTH_RATE_LIMIT_MAX: "1000" });
  const logs: string[] = []; const server = createApiServer({ env, logger: { info: (value) => logs.push(value), error: (value) => logs.push(value) } });
  const fetcher = globalThis.fetch; let base = ""; const webhookCalls: Array<{ body: string; signature: string | null; url: string }> = [];
  type Client = { workspaceId: string; membershipId: string; userId: string; cookie: string; csrf: string; pipelineId: string; stages: string[]; leadId: string };
  async function http(client: Partial<Client>, path: string, method = "GET", body?: unknown, internal = false) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie; if (client.csrf) headers["x-csrf-token"] = client.csrf; if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (internal) headers.authorization = "Bearer synthetic-workflow-worker";
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  }
  async function json<T>(response: Response): Promise<T> { assert.equal(response.status, 200, await response.clone().text()); return response.json() as Promise<T>; }
  async function makeClient(): Promise<Client> {
    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic workflow workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ name: "Synthetic workflow owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("synthetic-workflow-password") }).returning();
    const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
    const pipeline = await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: membership!.id });
    const baseStages = (await db.select().from(pipelineStages).where(eq(pipelineStages.pipelineId, pipeline.id))).sort((a, b) => a.order - b.order).filter((stage) => stage.type === "open");
    const extra = await db.insert(pipelineStages).values([25, 30, 35, 40].map((order, index) => ({ workspaceId: workspace!.id, pipelineId: pipeline.id, name: `Automation stage ${index + 3}`, key: `automation-${index + 3}`, order, type: "open" }))).returning();
    const stages = [...baseStages, ...extra].sort((a, b) => a.order - b.order).map((stage) => stage.id);
    const [lead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: pipeline.id, stageId: stages[0]!, title: "Synthetic workflow lead", ownerMembershipId: membership!.id, createdByMembershipId: membership!.id }).returning();
    const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-workflow-password" }); assert.equal(login.status, 200);
    const client: Client = { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id, cookie: login.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "", pipelineId: pipeline.id, stages, leadId: lead!.id };
    client.csrf = (await json<{ csrfToken: string }>(await http(client, "/auth/csrf"))).csrfToken;
    return client;
  }
  function definition(trigger: Record<string, unknown>, steps: Array<Record<string, unknown>>, conditions?: Record<string, unknown>) { return { version: 2, trigger, ...(conditions ? { conditions } : {}), steps }; }
  async function createFlow(client: Client, name: string, def: Record<string, unknown>, status = "active") { return json<{ automation: { id: string; version: number } }>(await http(client, "/automations", "POST", { name, definition: def, status })); }
  async function move(client: Client, stageId: string) { return json<{ lead: { stageId: string } }>(await http(client, `/leads/${client.leadId}/move`, "POST", { stageId })); }
  async function drain() { return json<{ processed: number }>(await http({}, "/internal/jobs/automation-queue", "POST", undefined, true)); }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") }); await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done)); const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = String(input); if (target.startsWith(base)) return fetcher(input, init);
      assert.equal(target, "https://hooks.example.test/workflow", "Unexpected external request");
      webhookCalls.push({ body: String(init?.body ?? ""), signature: new Headers(init?.headers).get("x-scalyns-signature"), url: target });
      return new Response(null, { status: 200 });
    });

    await suite.test("stage trigger runs deterministic actions and records every step", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Stage intake", definition({ type: "lead.moved", stageId: client.stages[1]! }, [
        { id: "fields", type: "update_lead", config: { customFields: { workflow_stage: "qualified" }, addTags: ["workflow"] } },
        { id: "task", type: "create_activity", config: { title: "Call {{contact.name}} about {{lead.title}}", dueInMinutes: 60, priority: "high" } },
        { id: "note", type: "create_note", config: { body: "Workflow note for {{lead.title}}" } },
        { id: "hook", type: "http_request", config: { url: "https://hooks.example.test/workflow", method: "POST", body: "{\"lead\":\"{{lead.id}}\"}", secret: "synthetic-secret" } },
      ], { match: "all", rules: [{ field: "lead.status", operator: "equals", value: "open" }] }));
      await move(client, client.stages[1]!); assert.equal(webhookCalls.length, 0);
      await drain();
      const lead = (await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!; assert.equal(lead.customFields.workflow_stage, "qualified");
      assert.equal((await db.select().from(activities).where(eq(activities.leadId, client.leadId))).length, 1);
      assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 1);
      assert.equal(webhookCalls.length, 1); assert.ok(webhookCalls[0]!.body.includes(client.leadId)); assert.match(webhookCalls[0]!.signature ?? "", /^sha256=[a-f0-9]{64}$/);
      const runs = await db.select().from(automationRuns).where(eq(automationRuns.automationId, created.automation.id)); assert.equal(runs.length, 1); assert.equal(runs[0]!.status, "succeeded"); assert.equal(runs[0]!.depth, 0);
      const detail = await json<{ steps: Array<{ stepId: string; status: string }> }>(await http(client, `/automation-runs/${runs[0]!.id}`)); assert.deepEqual(detail.steps.map((step) => step.status), ["succeeded", "succeeded", "succeeded", "succeeded"]);
    });

    await suite.test("conditions skip without effects and v2 flows are never executed by the legacy path", async () => {
      const client = await makeClient(); const notesBefore = 0;
      const created = await createFlow(client, "Only won", definition({ type: "lead.moved", stageId: client.stages[1]! }, [{ id: "note", type: "create_note", config: { body: "Should not run" } }], { match: "all", rules: [{ field: "lead.status", operator: "equals", value: "won" }] }));
      await move(client, client.stages[1]!); await drain();
      assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, notesBefore);
      const run = (await db.select().from(automationRuns).where(eq(automationRuns.automationId, created.automation.id)))[0]!; assert.equal(run.status, "skipped"); assert.equal(run.error, "automation_condition_not_met");
    });

    await suite.test("manual execution is explicit and request ids are single-use", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Manual note", definition({ type: "manual" }, [{ id: "note", type: "create_note", config: { body: "Manual workflow" } }]));
      const requestId = randomUUID();
      assert.equal((await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId })).status, 200);
      assert.equal((await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId })).status, 400);
      await drain(); assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 1);
    });

    await suite.test("stage dwell queues once per stage entry after the configured days", async () => {
      const client = await makeClient();
      await createFlow(client, "Stage dwell note", definition({ type: "lead.stage_dwell", days: 60, pipelineId: client.pipelineId, stageId: client.stages[0]! }, [{ id: "note", type: "create_note", config: { body: "Stage dwell reached" } }]));
      await db.update(leads).set({ stageEnteredAt: new Date(Date.now() - 61 * 86_400_000) }).where(eq(leads.id, client.leadId));
      await drain();
      const runs = await db.select().from(automationRuns).where(eq(automationRuns.resourceId, client.leadId));
      assert.equal(runs.length, 1); assert.equal(runs[0]!.eventType, "lead.stage_dwell"); assert.equal(runs[0]!.status, "succeeded");
      assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 1);
      await drain();
      assert.equal((await db.select().from(automationRuns).where(eq(automationRuns.resourceId, client.leadId))).length, 1);
    });
    await suite.test("durable wait pauses without a lease and resumes the remaining steps", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Wait then note", definition({ type: "manual" }, [{ id: "wait", type: "wait", config: { minutes: 1 } }, { id: "note", type: "create_note", config: { body: "After wait" } }]));
      const queued = await json<{ runId: string }>(await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() }));
      await drain(); let run = (await db.select().from(automationRuns).where(eq(automationRuns.id, queued.runId)))[0]!; assert.equal(run.status, "waiting"); assert.ok(run.resumeAt); assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 0);
      await pool.query("update automation_runs set resume_at=now()-interval \u00271 second\u0027 where id=$1", [queued.runId]); await drain(); run = (await db.select().from(automationRuns).where(eq(automationRuns.id, queued.runId)))[0]!; assert.equal(run.status, "succeeded"); assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 1);
    });
    await suite.test("branch evaluates conditions and executes only the selected path", async () => {
      const client = await makeClient();
      const branch = (condition: unknown, thenBody: string, elseBody: string) => definition({ type: "manual" }, [{ id: "branch", type: "branch", config: { conditions: { match: "all", rules: [condition] }, then: [{ id: "then", type: "create_note", config: { body: thenBody } }], else: [{ id: "else", type: "create_note", config: { body: elseBody } }] } }]);
      const open = await createFlow(client, "Open branch", branch({ field: "lead.status", operator: "equals", value: "open" }, "Then branch", "Else branch"));
      await http(client, `/automations/${open.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() }); await drain();
      const notes = await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId)); assert.equal(notes.length, 1); assert.equal(notes[0]!.body, "Then branch");
      const other = await createFlow(client, "Won branch", branch({ field: "lead.status", operator: "equals", value: "won" }, "Then branch", "Else branch"));
      await http(client, `/automations/${other.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() }); await drain();
      const all = await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId)); assert.equal(all.length, 2); assert.ok(all.some((note) => note.body === "Else branch"));
    });
    await suite.test("a stop inside a branch prevents later branch steps and later top-level steps", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Branch stop", definition({ type: "manual" }, [
        { id: "branch", type: "branch", config: { conditions: { match: "all", rules: [{ field: "lead.status", operator: "equals", value: "open" }] }, then: [
          { id: "before", type: "create_note", config: { body: "Before stop" } },
          { id: "stop", type: "stop", config: {} },
          { id: "after", type: "create_note", config: { body: "Must not run in branch" } },
        ], else: [] } },
        { id: "top-after", type: "create_note", config: { body: "Must not run after branch" } },
      ]));
      assert.equal((await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() })).status, 200);
      await drain();
      const notes = await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId));
      assert.deepEqual(notes.map((note) => note.body), ["Before stop"]);
    });
    await suite.test("move_stage can move a card to another pipeline using pipelineId", async () => {
      const client = await makeClient();
      const followUp = await createNativePipeline(db, client.workspaceId, "follow_up", client.membershipId);
      const [target] = (await db.select().from(pipelineStages).where(eq(pipelineStages.pipelineId, followUp.id))).sort((a, b) => a.order - b.order);
      assert.ok(target);
      const created = await createFlow(client, "Move to portfolio", definition({ type: "manual" }, [
        { id: "move", type: "move_stage", config: { pipelineId: followUp.id, stageId: target.id } },
      ]));
      assert.equal((await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() })).status, 200);
      await drain();
      const lead = (await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!;
      assert.equal(lead.pipelineId, followUp.id);
      assert.equal(lead.stageId, target.id);
      assert.equal(lead.recordKind, "customer");
      assert.equal(lead.status, "won");
    });
    await suite.test("daily schedule enqueues matching leads and advances the next run", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Daily note", definition({ type: "schedule.daily", time: "09:00", timezone: "UTC" }, [{ id: "note", type: "create_note", config: { body: "Daily workflow" } }]));
      await pool.query("update automation_flows set next_run_at=now()-interval \u00271 minute\u0027 where id=$1", [created.automation.id]);
      await drain(); const notes = await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId)); assert.equal(notes.length, 1);
      const flow = (await db.select().from(automationFlows).where(eq(automationFlows.id, created.automation.id)))[0]!; assert.ok(flow.nextRunAt && flow.nextRunAt.getTime() > Date.now());
      const runs = await db.select().from(automationRuns).where(eq(automationRuns.automationId, created.automation.id)); assert.equal(runs.length, 1); assert.equal(runs[0]!.eventType, "schedule.daily");
    });
    await suite.test("simulation returns the plan without effects", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Simulation flow", definition({ type: "manual" }, [{ id: "note", type: "create_note", config: { body: "Simulated {{lead.title}}" } }]));
      const result = await json<{ conditionsMatched: boolean; steps: Array<{ type: string; willRun: boolean }> }>(await http(client, `/automations/${created.automation.id}/simulate`, "POST", { leadId: client.leadId }));
      assert.equal(result.conditionsMatched, true); assert.equal(result.steps[0]!.type, "create_note"); assert.equal(result.steps[0]!.willRun, true); assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 0);
    });
    await suite.test("webhook URLs reject insecure input and private addresses at execution", async () => {
      const client = await makeClient();
      assert.equal((await http(client, "/automations", "POST", { name: "Insecure hook", status: "active", definition: definition({ type: "lead.moved", stageId: client.stages[1]! }, [{ id: "hook", type: "http_request", config: { url: "http://example.com/hook", method: "POST" } }]) })).status, 400);
      const created = await createFlow(client, "Private hook", definition({ type: "lead.moved", stageId: client.stages[1]! }, [{ id: "hook", type: "http_request", config: { url: "https://127.0.0.1/hook", method: "POST" } }]));
      await move(client, client.stages[1]!); await drain();
      const run = (await db.select().from(automationRuns).where(eq(automationRuns.automationId, created.automation.id)))[0]!; assert.equal(run.status, "failed"); assert.equal(run.error, "automation_webhook_url_private");
      const steps = await db.select().from(automationRunSteps).where(eq(automationRunSteps.runId, run.id)); assert.equal(steps[0]!.status, "failed");
    });

    await suite.test("automation cascades stop at depth three", async () => {
      const client = await makeClient(); const stages = client.stages;
      for (let index = 1; index <= 4; index++) await createFlow(client, `Cascade ${index}`, definition({ type: "lead.moved", stageId: stages[index]! }, [{ id: `move-${index}`, type: "move_stage", config: { stageId: stages[index + 1]! } }]));
      const final = await createFlow(client, "Depth guard", definition({ type: "lead.moved", stageId: stages[5]! }, [{ id: "note", type: "create_note", config: { body: "Must not run" } }]));
      await move(client, stages[1]!); await drain();
      const lead = (await db.select().from(leads).where(eq(leads.id, client.leadId)))[0]!; assert.equal(lead.stageId, stages[5]!);
      assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 0);
      assert.equal((await db.select().from(automationRuns).where(eq(automationRuns.automationId, final.automation.id))).length, 0);
      const depths = (await db.select().from(automationRuns).where(eq(automationRuns.workspaceId, client.workspaceId))).map((run) => run.depth).sort(); assert.deepEqual(depths, [0, 1, 2, 3]);
    });

    await suite.test("workflow browser: guided builder, canvas, theme and responsiveness", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" ? "Use --workflows --browser" : false, timeout: 120_000 }, async () => {
      const client = await makeClient();
      const { checkWorkflowBrowsers } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkWorkflowBrowsers({ apiBase: base, client, verify: async (name: string) => {
        const flow = (await db.select().from(automationFlows).where(eq(automationFlows.workspaceId, client.workspaceId))).find((row) => row.name === name);
        assert.ok(flow, "Flow saved from the browser");
        assert.equal(flow.status, "draft");
        const definition = flow.definition as { steps?: Array<{ type?: string }> };
        assert.equal(definition.steps?.[0]?.type, "create_activity");
      } });
    });

    await suite.test("expired leases fail without repeating effectful steps", async () => {
      const client = await makeClient();
      const created = await createFlow(client, "Interrupted", definition({ type: "manual" }, [{ id: "note", type: "create_note", config: { body: "Interrupted" } }]));
      assert.equal((await http(client, `/automations/${created.automation.id}/run`, "POST", { leadId: client.leadId, requestId: randomUUID() })).status, 200);
      await pool.query("update automation_runs set status='running', lease_token=gen_random_uuid(), lease_until=now()-interval '1 second' where automation_id=$1", [created.automation.id]);
      await pool.query("insert into automation_run_steps(workspace_id,run_id,step_id,step_type,status,effect_started) select workspace_id,id,'note','create_note','running',true from automation_runs where automation_id=$1", [created.automation.id]);
      const before = (await pool.query("select count(*) from audit_logs where workspace_id=$1 and action='automation.run.succeeded'", [client.workspaceId])).rows[0].count;
      const result = await drain(); assert.equal(result.processed, 0);
      const run = (await db.select().from(automationRuns).where(eq(automationRuns.automationId, created.automation.id)))[0]!; assert.equal(run.status, "failed"); assert.equal(run.error, "automation_interrupted");
      assert.equal((await db.select().from(leadNotes).where(eq(leadNotes.leadId, client.leadId))).length, 0);
      assert.equal((await pool.query("select count(*) from audit_logs where workspace_id=$1 and action='automation.run.succeeded'", [client.workspaceId])).rows[0].count, before);
      assert.ok(!logs.join("\n").includes("synthetic-private"));
    });
  } finally { suite.mock.restoreAll(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); await pool.end(); }
});





