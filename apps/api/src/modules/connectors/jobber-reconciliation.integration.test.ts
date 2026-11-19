import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

const url = process.env.JOBBER_RECONCILIATION_TEST_DATABASE_URL;
test("Jobber reconciliation: persisted queues, lifecycle, recurrence, idempotency and HTTP authorization", { skip: url ? false : "Run node scripts/test-integrations.mjs --jobber", timeout: 240_000 }, async (suite) => {
  const address = new URL(url!); assert.ok(["localhost", "127.0.0.1"].includes(address.hostname)); assert.equal(address.pathname, "/scalyns_jobber_test");
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, createDefaultPipeline, seedNativePipelines, contacts, contactPhones, jobberClients, jobberJobs, jobberVisits, jobberCrmLinks, leads, leadTags, leadStageMovements, pipelineStages, pipelines, workspaceMemberships, workspaceApps, membershipAppGrants, workspaces, users } = await import("@scalyns/db");
  const { and, eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { loadApiEnv } = await import("../../shared/env.js");
  const { createApiServer } = await import("../../server.js");
  const { projectJobberToCrm } = await import("./jobber-crm.service.js");
  const { connectorConfigs, jobberRequests } = await import("@scalyns/db");
  const env = loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-jobber-csrf-secret", SECRETS_ENCRYPTION_KEY: "synthetic-jobber-encryption-key", AUTH_RATE_LIMIT_MAX: "5000" });
  const logs: string[] = [];
  const server = createApiServer({ env, logger: { info: (line: string) => logs.push(line), error: (line: string) => logs.push(line) } });
  let base = "";
  const originalFetch = globalThis.fetch;
  type Client = { workspaceId: string; membershipId: string; userId: string; connectionId: string; cookie: string; csrf: string; pipelineId: string; initial: string; won: string; scheduled: string; recurring: string };
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  async function http(client: Partial<Client>, path: string, method = "GET", body?: unknown) {
    return fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(client.cookie ? { cookie: client.cookie } : {}), ...(client.csrf ? { "x-csrf-token": client.csrf } : {}), ...(client.workspaceId ? { "x-workspace-id": client.workspaceId } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  }
  async function json<T = Record<string, unknown>>(response: Response): Promise<T> { assert.equal(response.status, 200, await response.clone().text()); return response.json() as Promise<T>; }
  async function makeClient(): Promise<Client> {
    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic Jobber workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ email: `${randomUUID()}@example.test`, name: "Synthetic owner", passwordHash: await hashPassword("synthetic-password") }).returning();
    const [member] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: member!.id, appKey: "crm" });
    const pipeline = await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: member!.id });
    await seedNativePipelines(db, workspace!.id, member!.id);
    const stages = await db.select().from(pipelineStages).where(eq(pipelineStages.pipelineId, pipeline.id));
    const [scheduled, recurring] = await db.insert(pipelineStages).values([
      { workspaceId: workspace!.id, pipelineId: pipeline.id, key: "service-scheduled", name: "Scheduled service", type: "open", order: 80 },
      { workspaceId: workspace!.id, pipelineId: pipeline.id, key: "recurring-customers", name: "Recurring customers", type: "open", order: 90 },
    ]).returning();
    const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-password" }); assert.equal(login.status, 200);
    const client: Client = { workspaceId: workspace!.id, membershipId: member!.id, userId: user!.id, connectionId: "", cookie: login.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "", pipelineId: pipeline.id, initial: stages.filter((stage) => stage.type === "open").sort((a, b) => a.order - b.order)[0]!.id, won: stages.find((stage) => stage.type === "won")!.id, scheduled: scheduled!.id, recurring: recurring!.id };
    client.csrf = (await json<{ csrfToken: string }>(await http(client, "/auth/csrf"))).csrfToken;
    client.connectionId = (await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "jobber", label: "Synthetic Jobber", credentials: {}, capabilities: ["jobber.read", "jobber.sync", "jobber.project"] }))).connection.id;
    await pool.query("update connector_configs set enabled=true,status='connected',config=config || $2::jsonb where id=$1", [client.connectionId, JSON.stringify({ jobberOps: { pipelineId: client.pipelineId, recurringTag: "repeat-customer", scheduledStageId: client.scheduled, recurringStageId: client.recurring, automation: { initialStageId: client.initial, wonStageId: client.won, currency: "USD" } } })]);
    return client;
  }
  async function customer(client: Client, fields: Partial<typeof jobberClients.$inferInsert> = {}) {
    const [row] = await db.insert(jobberClients).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberId: randomUUID(), name: `Customer ${randomUUID()}`, primaryEmail: `${randomUUID()}@example.test`, primaryPhone: "+15005550006", jobberCreatedAt: daysAgo(100), ...fields }).returning();
    return row!;
  }
  async function job(client: Client, customerId: string, fields: Partial<typeof jobberJobs.$inferInsert> = {}) {
    const [row] = await db.insert(jobberJobs).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberId: randomUUID(), clientJobberId: customerId, clientName: "Synthetic customer", title: "Office cleaning", jobStatus: "completed", jobType: "one_off", totalAmount: "123.45", currency: "USD", jobberCreatedAt: daysAgo(20), jobberUpdatedAt: daysAgo(1), completedAt: daysAgo(10), ...fields }).returning();
    return row!;
  }
  async function reconcile(client: Client, jobId: string) { return json<{ leadId: string; contactId: string; created: boolean; status: string; recurring: boolean }>(await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: jobId })); }
  async function queues(client: Client) { return json<{ queues: { clientsMissingCrmContact: Array<{ candidates?: Array<{ contactId: string; score: number }>; jobberClient: { jobberId: string } }>; jobsMissingCrmLead: Array<{ candidates?: Array<{ leadId: string; score: number }>; jobberJob: { jobberId: string } }>; completedJobsWithOpenCrmLead: unknown[]; recurringClientSignals: unknown[]; serviceProgressLeads: unknown[]; existingCrmCardsWithJobberActivity: Array<{ reconciled: boolean; crmLead: { id: string } }> } }>(await http(client, "/connectors/jobber/reconciliation")); }
  async function lead(id: string) { return (await db.select().from(leads).where(eq(leads.id, id)))[0]!; }
  async function leadCount(client: Client) { return Number((await pool.query("select count(*) from leads where workspace_id=$1", [client.workspaceId])).rows[0].count); }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") }); await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done)); const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", (input: Parameters<typeof fetch>[0], options?: RequestInit) => { assert.ok(String(input).startsWith(base), "No real Jobber or other external requests are permitted"); return originalFetch(input, options); });

    await suite.test("name-only contact import is atomic and idempotent under concurrent clicks, and disappears from pending queues", async () => {
      const client = await makeClient(); const person = await customer(client, { primaryPhone: null, primaryEmail: null });
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 1);
      const replies = await Promise.all(Array.from({ length: 5 }, async () => json<{ contactId: string }>(await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId }))));
      assert.equal(new Set(replies.map((reply) => reply.contactId)).size, 1);
      assert.equal((await pool.query("select count(*) from contacts where workspace_id=$1", [client.workspaceId])).rows[0].count, "1");
      for (let repeat = 0; repeat < 3; repeat++) assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("exact normalized phone wins over a conflicting e-mail, while New Call never becomes a name match", async () => {
      const client = await makeClient();
      const person = await customer(client, { name: "Patricia Berardi", primaryEmail: "jobber@example.test", primaryPhone: "+1 617 840-0466" });
      const [phoneContact] = await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: "Patricia Berardi", primaryPhone: "(617) 840-0466", createdByMembershipId: client.membershipId }).returning();
      await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: "Different e-mail owner", primaryEmail: "jobber@example.test", primaryPhone: "+15005550123", createdByMembershipId: client.membershipId });
      const linked = await json<{ contactId: string }>(await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId }));
      assert.equal(linked.contactId, phoneContact!.id);

      const technical = await customer(client, { name: "New Call [+16178400466]", primaryEmail: null, primaryPhone: "+16178400466" });
      const snapshot = await queues(client);
      const pending = snapshot.queues.clientsMissingCrmContact.find((row) => row.jobberClient.jobberId === technical.jobberId);
      assert.ok(pending);
      assert.equal(pending!.candidates?.length ?? 0, 0);
    });
    await suite.test("completed job creates a linked Won lead with real service date, numeric value and currency", async () => {
      const client = await makeClient(); const person = await customer(client); const service = await job(client, person.jobberId, { total: null, totalAmount: "432.10", currency: "EUR" });
      const result = await reconcile(client, service.jobberId); const record = await lead(result.leadId);
      assert.equal(record.status, "won"); assert.equal(record.stageId, client.won); assert.equal(record.closedAt!.toISOString(), service.completedAt!.toISOString());
      assert.equal(record.valueAmount, "432.10"); assert.equal(record.valueCurrency, "EUR"); assert.equal(record.primaryContactId, result.contactId);
      assert.equal(record.customFields.jobberClientCreatedAt, person.jobberCreatedAt!.toISOString()); assert.equal(record.customFields.jobberServiceCompletedAt, service.completedAt!.toISOString());
      assert.equal((await queues(client)).queues.jobsMissingCrmLead.length, 0); assert.equal((await queues(client)).queues.completedJobsWithOpenCrmLead.length, 0);
      assert.equal((await queues(client)).queues.existingCrmCardsWithJobberActivity.length, 0);
      const repeats = await Promise.all(Array.from({ length: 4 }, () => reconcile(client, service.jobberId)));
      assert.ok(repeats.every((row) => row.leadId === record.id && !row.created)); assert.equal(await leadCount(client), 1);
      assert.equal((await db.select().from(leadStageMovements).where(eq(leadStageMovements.leadId, record.id))).length, 0);
    });
    await suite.test("completed services wait in Job completed for review; Done uses the first service date", async () => {
      const client = await makeClient();
      const [review] = await db.insert(pipelineStages).values({ workspaceId: client.workspaceId, pipelineId: client.pipelineId, key: "job_completed", name: "Job completed", type: "open", order: 70 }).returning();
      await pool.query("update connector_configs set config=jsonb_set(config,'{jobberOps,automation,completedStageId}',to_jsonb($2::text)) where id=$1", [client.connectionId, review!.id]);
      const storedConfig = await pool.query("select config->'jobberOps'->'automation'->>'completedStageId' as id from connector_configs where id=$1", [client.connectionId]);
      assert.equal(storedConfig.rows[0].id, review!.id);
      assert.equal((await db.select().from(pipelineStages).where(eq(pipelineStages.id, review!.id)))[0]!.type, "open");
      const person = await customer(client);
      const completed = await job(client, person.jobberId, { completedAt: daysAgo(10), startAt: daysAgo(11) });
      const first = await reconcile(client, completed.jobberId);
      const waiting = await db.select().from(leads).where(eq(leads.id, first.leadId));
      assert.equal(waiting[0]!.status, "open"); assert.equal(waiting[0]!.stageId, review!.id); assert.equal(waiting[0]!.closedAt, null);
      const reviewed = await json<{ stageId: string; status: string }>(await http(client, "/connectors/jobber/actions/review-stage", "POST", { jobberJobId: completed.jobberId, leadId: first.leadId }));
      assert.equal(reviewed.status, "won"); assert.equal(reviewed.stageId, client.won);
      assert.equal((await db.select().from(leads).where(eq(leads.id, first.leadId)))[0]!.closedAt?.toISOString(), completed.completedAt!.toISOString());

      // A scheduled job starts in the configured Service scheduled stage with its date filled.
      const scheduledPerson = await customer(client, { primaryPhone: "+15005559991" });
      const scheduled = await job(client, scheduledPerson.jobberId, { jobStatus: "scheduled", completedAt: null, startAt: daysAgo(-3), jobberCreatedAt: daysAgo(2) });
      const second = await reconcile(client, scheduled.jobberId);
      const scheduledLead = await db.select().from(leads).where(eq(leads.id, second.leadId));
      assert.equal(scheduledLead[0]!.status, "open"); assert.equal(scheduledLead[0]!.stageId, client.scheduled);
      assert.equal(scheduledLead[0]!.scheduledAt?.toISOString(), scheduled.startAt!.toISOString());
    });
    await suite.test("existing leads beyond the old 1000-lead/2000-link cutoffs are updated, not duplicated or requeued", async () => {
      const client = await makeClient(); const person = await customer(client);
      const [contact] = await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: person.name, primaryPhone: "(500) 555-0006", createdByMembershipId: client.membershipId }).returning();
      await db.insert(leads).values(Array.from({ length: 1005 }, (_, index) => ({ workspaceId: client.workspaceId, pipelineId: client.pipelineId, stageId: client.initial, title: `Unrelated job ${index}`, ownerMembershipId: client.membershipId })));
      const [existing] = await db.insert(leads).values({ workspaceId: client.workspaceId, pipelineId: client.pipelineId, stageId: client.initial, title: "Existing sales lead", primaryContactId: contact!.id, ownerMembershipId: client.membershipId, customFields: { userNote: "keep me" } }).returning();
      await db.insert(jobberCrmLinks).values(Array.from({ length: 2005 }, (_, index) => ({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberEntity: "job", jobberId: `unrelated-${index}`, crmEntity: "lead", crmId: existing!.id })));
      const service = await job(client, person.jobberId); const result = await reconcile(client, service.jobberId);
      assert.equal(result.leadId, existing!.id); assert.equal(await leadCount(client), 1006); assert.equal((await lead(existing!.id)).customFields.userNote, "keep me");
      const snapshot = await queues(client); assert.equal(snapshot.queues.jobsMissingCrmLead.length, 0); assert.equal(snapshot.queues.clientsMissingCrmContact.length, 0);
      assert.equal(snapshot.queues.existingCrmCardsWithJobberActivity.length, 0);
    });
    await suite.test("explicit recurring work reuses the customer lead; new jobs do not reopen Won leads or replace the original sale amount/date", async () => {
      const client = await makeClient(); const person = await customer(client);
      const first = await job(client, person.jobberId, { jobStatus: "active", jobType: "RECURRING", completedAt: null, startAt: daysAgo(-7), totalAmount: "200.00" });
      const result = await reconcile(client, first.jobberId);
      assert.equal(result.recurring, true); assert.equal((await lead(result.leadId)).stageId, client.recurring); assert.equal((await lead(result.leadId)).closedAt, null);
      const second = await job(client, person.jobberId, { totalAmount: "500.00", jobberCreatedAt: daysAgo(5), completedAt: daysAgo(1) });
      const updated = await reconcile(client, second.jobberId); assert.equal(updated.leadId, result.leadId);
      const won = await lead(result.leadId); assert.equal(won.status, "won"); assert.equal(won.valueAmount, "200.00"); assert.equal(won.customFields.jobberJobCount, 2);
      const third = await job(client, person.jobberId, { jobStatus: "active", completedAt: null, jobberCreatedAt: daysAgo(0), startAt: daysAgo(-14), totalAmount: "999.00" });
      await reconcile(client, third.jobberId); const final = await lead(result.leadId);
      assert.equal(await leadCount(client), 1); assert.equal(final.status, "won"); assert.equal(final.closedAt!.toISOString(), won.closedAt!.toISOString()); assert.equal(final.valueAmount, "200.00");
      assert.equal(final.customFields.jobberJobCount, 3); assert.equal(final.customFields.jobberRecurringSource, "job_type");
      assert.deepEqual(final.customFields.jobberServiceValueTotals, { USD: "1699.00" }); assert.equal(final.customFields.jobberNextServiceAt, first.startAt!.toISOString());
      assert.equal((await db.select().from(leadTags).where(and(eq(leadTags.leadId, final.id), eq(leadTags.tag, "repeat-customer")))).length, 1);
      assert.equal((await queues(client)).queues.recurringClientSignals.length, 0);
    });
    await suite.test("recurrence from distinct completed services is persisted without one new lead per job", async () => {
      const client = await makeClient(); const person = await customer(client);
      const first = await job(client, person.jobberId, { completedAt: daysAgo(28), jobberCreatedAt: daysAgo(30) });
      const second = await job(client, person.jobberId, { completedAt: daysAgo(14), jobberCreatedAt: daysAgo(16) });
      const firstResult = await reconcile(client, first.jobberId); const secondResult = await reconcile(client, second.jobberId);
      assert.equal(firstResult.leadId, secondResult.leadId); assert.equal(await leadCount(client), 1);
      const record = await lead(firstResult.leadId); assert.equal(record.customFields.jobberRecurring, true); assert.equal(record.customFields.jobberAverageIntervalDays, 14); assert.equal(record.customFields.jobberRecurringSource, "job_history");
      assert.equal(record.closedAt!.toISOString(), first.completedAt!.toISOString());
    });
    await suite.test("resolved jobs leave every pending match even after other jobs, lifecycle movements and repeated imports; changed source reopens only that job", async () => {
      const client = await makeClient(); const person = await customer(client);
      const first = await job(client, person.jobberId, { jobStatus: "active", completedAt: null, startAt: daysAgo(-4) });
      const result = await reconcile(client, first.jobberId);
      const second = await job(client, person.jobberId);
      await reconcile(client, second.jobberId);
      // A later CRM/lifecycle movement must not invalidate a successfully consumed Jobber revision.
      await db.update(leads).set({ stageId: client.initial, status: "open" }).where(eq(leads.id, result.leadId));
      for (let repeat = 0; repeat < 3; repeat++) {
        const snapshot = (await queues(client)).queues;
        assert.equal(snapshot.clientsMissingCrmContact.length, 0);
        assert.equal(snapshot.jobsMissingCrmLead.length, 0);
        assert.equal(snapshot.existingCrmCardsWithJobberActivity.length, 0);
        // A completed service moved back to an open stage stays available for the human Done review.
        assert.equal(snapshot.completedJobsWithOpenCrmLead.length, 1);
        assert.equal(snapshot.recurringClientSignals.length, 0);
      }
      await db.update(jobberJobs).set({ totalAmount: "879.00" }).where(eq(jobberJobs.id, first.id));
      const pending = (await queues(client)).queues.existingCrmCardsWithJobberActivity;
      assert.equal(pending.length, 1);
      await reconcile(client, first.jobberId);
      assert.equal((await queues(client)).queues.existingCrmCardsWithJobberActivity.length, 0);
    });
    await suite.test("ambiguous existing sales leads are not arbitrarily selected; an explicit link resolves the pending item", async () => {
      const client = await makeClient(); const person = await customer(client);
      const [one, two] = await db.insert(leads).values(["One", "Two"].map((title) => ({ workspaceId: client.workspaceId, pipelineId: client.pipelineId, stageId: client.initial, title, ownerMembershipId: client.membershipId, customFields: { jobberClientId: person.jobberId } }))).returning();
      const service = await job(client, person.jobberId);
      const response = await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId }); assert.equal(response.status, 409); assert.ok((await response.text()).includes("jobber_lead_match_ambiguous"));
      assert.equal(await leadCount(client), 2); assert.equal((await lead(two!.id)).status, "open");
      await json(await http(client, "/connectors/jobber/actions/link-lead", "POST", { jobberJobId: service.jobberId, leadId: one!.id }));
      assert.equal((await lead(one!.id)).status, "won"); assert.equal((await lead(two!.id)).status, "open"); assert.equal((await queues(client)).queues.jobsMissingCrmLead.length, 0);
    });
    await suite.test("failed link persistence rolls back contacts, leads, movements and operation metadata together", async () => {
      const client = await makeClient(); const person = await customer(client); const service = await job(client, person.jobberId);
      await pool.query("create function synthetic_jobber_fail_link() returns trigger language plpgsql as $$ begin if NEW.jobber_entity='job' then raise exception 'synthetic link failure'; end if; return NEW; end $$");
      await pool.query("create trigger synthetic_jobber_fail_link before insert on jobber_crm_links for each row execute function synthetic_jobber_fail_link()");
      try { assert.equal((await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId })).status, 500); }
      finally { await pool.query("drop trigger synthetic_jobber_fail_link on jobber_crm_links"); await pool.query("drop function synthetic_jobber_fail_link()"); }
      assert.equal(await leadCount(client), 0); assert.equal((await pool.query("select count(*) from contacts where workspace_id=$1", [client.workspaceId])).rows[0].count, "0");
      assert.equal((await pool.query("select count(*) from jobber_crm_links where workspace_id=$1", [client.workspaceId])).rows[0].count, "0");
      assert.equal((await queues(client)).queues.jobsMissingCrmLead.length, 1); await reconcile(client, service.jobberId); assert.equal(await leadCount(client), 1);
    });
    await suite.test("incomplete, cancelled and future dates never masquerade as completed work", async () => {
      const client = await makeClient(); const person = await customer(client);
      const pending = await job(client, person.jobberId, { jobStatus: "incomplete", completedAt: null, endAt: daysAgo(3) });
      const record = await lead((await reconcile(client, pending.jobberId)).leadId); assert.equal(record.status, "open"); assert.equal(record.closedAt, null); assert.equal(record.customFields.jobberWonAt, undefined);
      const cancelled = await job(client, person.jobberId, { jobStatus: "cancelled", completedAt: null });
      assert.equal((await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: cancelled.jobberId })).status, 409); assert.equal(await leadCount(client), 1);
      const future = await job(client, person.jobberId, { jobStatus: "active", completedAt: daysAgo(-10), startAt: daysAgo(-10) });
      assert.equal((await reconcile(client, future.jobberId)).status, "open");
    });
    await suite.test("a name-only possible match requires an explicit contact link, instead of silently duplicating the contact", async () => {
      const client = await makeClient(); const person = await customer(client, { primaryEmail: null, primaryPhone: null });
      const [existing] = await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: person.name, createdByMembershipId: client.membershipId }).returning();
      assert.equal((await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId })).status, 409);
      await json(await http(client, "/connectors/jobber/actions/link-contact", "POST", { jobberClientId: person.jobberId, contactId: existing!.id }));
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("completed visits close one-off services; recurring and scheduled visits do not keep reappearing after applying", async () => {
      const client = await makeClient(); const person = await customer(client);
      const service = await job(client, person.jobberId, { jobStatus: "active", completedAt: null });
      const [visit] = await db.insert(jobberVisits).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberId: randomUUID(), jobJobberId: service.jobberId, visitStatus: "COMPLETED", isComplete: "true", completedAt: daysAgo(2) }).returning();
      const result = await reconcile(client, service.jobberId); assert.equal(result.status, "won"); assert.equal((await lead(result.leadId)).closedAt!.toISOString(), visit!.completedAt!.toISOString()); assert.equal((await lead(result.leadId)).customFields.jobberCompletedJobCount, 1);
      const nextClient = await makeClient(); const nextPerson = await customer(nextClient);
      const scheduled = await job(nextClient, nextPerson.jobberId, { jobStatus: "active", completedAt: null, startAt: daysAgo(-2) });
      const scheduledResult = await reconcile(nextClient, scheduled.jobberId);
      const [nextVisit] = await db.insert(jobberVisits).values({ workspaceId: nextClient.workspaceId, connectorConfigId: nextClient.connectionId, jobberId: randomUUID(), jobJobberId: scheduled.jobberId, startAt: daysAgo(-2), visitStatus: "SCHEDULED" }).returning();
      await json(await http(nextClient, "/connectors/jobber/actions/move-stage", "POST", { jobberVisitId: nextVisit!.jobberId, leadId: scheduledResult.leadId, stageId: nextClient.scheduled }));
      assert.equal((await queues(nextClient)).queues.serviceProgressLeads.length, 0);
    });
    await suite.test("automatic request/job projections use the same customer lead and completed-service policy on replay", async () => {
      const client = await makeClient(); const person = await customer(client);
      await db.insert(jobberRequests).values([1, 2].map((index) => ({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberId: `request-${index}`, clientJobberId: person.jobberId, clientName: person.name, email: person.primaryEmail, phone: person.primaryPhone, title: `Request ${index}` })));
      await job(client, person.jobberId);
      await pool.query("update connector_configs set config=jsonb_set(config,'{jobberOps,automation,enabled}','true') where id=$1", [client.connectionId]);
      const [config] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId));
      await projectJobberToCrm(db, config!); assert.equal(await leadCount(client), 1); const [record] = await db.select().from(leads).where(eq(leads.workspaceId, client.workspaceId)); assert.equal(record!.status, "won");
      await projectJobberToCrm(db, config!); assert.equal(await leadCount(client), 1);
    });
    await suite.test("secondary phone matches, workspace isolation, CSRF and projection grants are honored", async () => {
      const client = await makeClient(); const other = await makeClient(); const person = await customer(client, { primaryEmail: null });
      const [existing] = await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: person.name, primaryPhone: "+15005559999", createdByMembershipId: client.membershipId }).returning();
      await db.insert(contactPhones).values({ contactId: existing!.id, phone: "500-555-0006", isPrimary: false });
      const service = await job(client, person.jobberId);
      assert.equal((await http({ ...client, csrf: "" }, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId })).status, 403);
      assert.equal((await http(other, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId })).status, 400);
      const result = await reconcile(client, service.jobberId); assert.equal(result.contactId, existing!.id);
      const config = (await json<{ connections: Array<{ id: string; version: number }> }>(await http(client, "/integrations"))).connections.find((config) => config.id === client.connectionId)!;
      await json(await http(client, `/integrations/connections/${client.connectionId}/grants/crm`, "PATCH", { expectedVersion: config.version, enabled: true, capabilities: ["jobber.read"] }));
      assert.equal((await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId })).status, 403); assert.equal(await leadCount(client), 1);
    });
    await suite.test("configured pipeline mappings are validated before any partial CRM mutation", async () => {
      const client = await makeClient(); const person = await customer(client); const service = await job(client, person.jobberId);
      const [another] = await db.insert(pipelines).values({ workspaceId: client.workspaceId, name: "Another pipeline", key: "another", visibility: "workspace", ownerMembershipId: client.membershipId, createdByMembershipId: client.membershipId }).returning();
      const [stage] = await db.insert(pipelineStages).values({ workspaceId: client.workspaceId, pipelineId: another!.id, key: "foreign-won", name: "Foreign won", type: "won", order: 10 }).returning();
      await pool.query("update connector_configs set config=jsonb_set(config,'{jobberOps,automation,wonStageId}',to_jsonb($2::text)) where id=$1", [client.connectionId, stage!.id]);
      assert.equal((await http(client, "/connectors/jobber/actions/create-lead", "POST", { jobberJobId: service.jobberId })).status, 400); assert.equal(await leadCount(client), 0);
      assert.equal((await pool.query("select count(*) from contacts where workspace_id=$1", [client.workspaceId])).rows[0].count, "0");
    });
    await suite.test("Jobber sales metrics count actual Won CRM leads once, using their persisted sale amount and close date", async () => {
      const client = await makeClient(); const person = await customer(client);
      const service = await job(client, person.jobberId, { jobStatus: "active", completedAt: null, totalAmount: "200.00" });
      const result = await reconcile(client, service.jobberId);
      const metric = async (key: string) => (await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "jobber_sales_funnel", metrics: [key] }))).rows;
      assert.equal((await metric("jobber_leads_won"))[0]!.value, 0);
      await db.update(jobberJobs).set({ jobStatus: "completed", completedAt: daysAgo(3) }).where(eq(jobberJobs.id, service.id));
      await reconcile(client, service.jobberId);
      assert.equal((await metric("jobber_leads_won"))[0]!.value, 1); assert.equal((await metric("jobber_closed_value"))[0]!.value, 200);
      const next = await job(client, person.jobberId, { totalAmount: "500.00", jobberCreatedAt: daysAgo(1), completedAt: daysAgo(0.5) });
      await reconcile(client, next.jobberId);
      assert.equal((await metric("jobber_leads_won"))[0]!.value, 1); assert.equal((await metric("jobber_closed_value"))[0]!.value, 200);
      assert.equal((await metric("jobber_won_over_time"))[0]!.value, 1); assert.equal((await lead(result.leadId)).valueAmount, "200.00");
      const recurringMetric = async (key: string) => (await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "jobber_recurring_revenue", metrics: [key] }))).rows[0]!.value;
      assert.equal(await recurringMetric("jobber_recurring_customers"), 1); assert.equal(await recurringMetric("jobber_recurring_jobs"), 2); assert.equal(await recurringMetric("jobber_recurring_value"), 700);
    });
    await suite.test("importing a newer job first still uses the customer's original completed service as the sale context", async () => {
      const client = await makeClient(); const person = await customer(client);
      const original = await job(client, person.jobberId, { jobberCreatedAt: daysAgo(60), completedAt: daysAgo(45), totalAmount: "100.00" });
      const latest = await job(client, person.jobberId, { jobberCreatedAt: daysAgo(2), jobStatus: "active", completedAt: null, startAt: daysAgo(-5), totalAmount: "900.00" });
      const result = await reconcile(client, latest.jobberId); const record = await lead(result.leadId);
      assert.equal(record.status, "won"); assert.equal(record.valueAmount, "100.00"); assert.equal(record.customFields.jobberPrimaryJobId, original.jobberId);
      assert.equal(record.closedAt!.toISOString(), original.completedAt!.toISOString()); assert.ok(record.createdAt <= record.closedAt!);
      assert.equal((await reconcile(client, original.jobberId)).leadId, record.id); assert.equal(await leadCount(client), 1);
    });
    await suite.test("ambiguous phone/e-mail keeps the contact pending with ranked candidates for explicit confirmation", async () => {
      const client = await makeClient();
      const person = await customer(client, { primaryEmail: "judith@example.test", primaryPhone: "+15005550007" });
      await db.insert(contacts).values([
        { workspaceId: client.workspaceId, type: "person", fullName: "Judith Turrini", primaryEmail: "judith@example.test", primaryPhone: "+15005550007", createdByMembershipId: client.membershipId },
        { workspaceId: client.workspaceId, type: "person", fullName: "Judith T.", primaryEmail: "judith@example.test", primaryPhone: "+15005550007", createdByMembershipId: client.membershipId },
      ]);
      const pending = (await queues(client)).queues.clientsMissingCrmContact.find((item) => item.jobberClient.jobberId === person.jobberId)!;
      assert.equal(pending.candidates?.length, 2);
      assert.ok(pending.candidates!.every((candidate) => candidate.score >= 98 && candidate.contactId));
      assert.equal((await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId })).status, 409);
    });
    await suite.test("batch actions process selected records with per-item results", async () => {
      const client = await makeClient();
      const first = await customer(client, { primaryEmail: null, primaryPhone: null });
      const second = await customer(client, { primaryEmail: null, primaryPhone: null });
      const batch = await json<{ results: Array<{ key: string; ok: boolean }> }>(await http(client, "/connectors/jobber/actions/batch", "POST", { action: "create-contact", items: [{ jobberId: first.jobberId, key: "one" }, { jobberId: second.jobberId, key: "two" }] }));
      assert.deepEqual(batch.results.map((result) => [result.key, result.ok]), [["one", true], ["two", true]]);
      assert.equal((await pool.query("select count(*)::int count from contacts where workspace_id=$1", [client.workspaceId])).rows[0].count, 2);
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("batch links multiple Jobber clients to the same existing contact", async () => {
      const client = await makeClient();
      const first = await customer(client, { primaryEmail: null, primaryPhone: null });
      const second = await customer(client, { primaryEmail: null, primaryPhone: null });
      const [contact] = await db.insert(contacts).values({ workspaceId: client.workspaceId, type: "person", fullName: "Shared CRM contact", createdByMembershipId: client.membershipId }).returning();
      const batch = await json<{ results: Array<{ key: string; ok: boolean }> }>(await http(client, "/connectors/jobber/actions/batch", "POST", { action: "link-contact", items: [{ jobberId: first.jobberId, key: "one", linkedCrmId: contact!.id }, { jobberId: second.jobberId, key: "two", linkedCrmId: contact!.id }] }));
      assert.deepEqual(batch.results.map((result) => [result.key, result.ok]), [["one", true], ["two", true]]);
      assert.equal((await pool.query("select count(*)::int count from jobber_crm_links where workspace_id=$1 and jobber_entity='client' and crm_entity='contact' and crm_id=$2", [client.workspaceId, contact!.id])).rows[0].count, 2);
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("batch links multiple Jobber clients to different existing contacts", async () => {
      const client = await makeClient();
      const first = await customer(client, { primaryEmail: null, primaryPhone: null });
      const second = await customer(client, { primaryEmail: null, primaryPhone: null });
      const [one, two] = await db.insert(contacts).values([
        { workspaceId: client.workspaceId, type: "person", fullName: "First existing contact", createdByMembershipId: client.membershipId },
        { workspaceId: client.workspaceId, type: "person", fullName: "Second existing contact", createdByMembershipId: client.membershipId },
      ]).returning();
      const batch = await json<{ results: Array<{ key: string; ok: boolean }> }>(await http(client, "/connectors/jobber/actions/batch", "POST", { action: "link-contact", items: [{ jobberId: first.jobberId, key: "one", linkedCrmId: one!.id }, { jobberId: second.jobberId, key: "two", linkedCrmId: two!.id }] }));
      assert.deepEqual(batch.results.map((result) => [result.key, result.ok]), [["one", true], ["two", true]]);
      const links = (await pool.query("select jobber_id, crm_id from jobber_crm_links where workspace_id=$1 and jobber_entity='client' and crm_entity='contact' order by jobber_id", [client.workspaceId])).rows;
      assert.deepEqual(new Map(links.map((row) => [row.jobber_id, row.crm_id])), new Map([[first.jobberId, one!.id], [second.jobberId, two!.id]]));
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("archived Jobber contacts are restored with the same id and dangling links are repaired without duplicates", async () => {
      const client = await makeClient(); const person = await customer(client, { primaryPhone: null, primaryEmail: null });
      const created = await json<{ contactId: string }>(await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId }));
      await pool.query("update contacts set archived_at=now() where id=$1", [created.contactId]);
      const restored = await json<{ contactId: string; restored: boolean }>(await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId }));
      assert.equal(restored.contactId, created.contactId); assert.equal(restored.restored, true);
      assert.equal((await pool.query("select count(*)::int count from contacts where workspace_id=$1", [client.workspaceId])).rows[0].count, 1);
      assert.equal((await pool.query("select count(archived_at)::int archived from contacts where id=$1", [created.contactId])).rows[0].archived, 0);
      await pool.query("delete from contacts where id=$1", [created.contactId]);
      const repaired = await json<{ contactId: string; created: boolean }>(await http(client, "/connectors/jobber/actions/create-contact", "POST", { jobberClientId: person.jobberId }));
      assert.notEqual(repaired.contactId, created.contactId); assert.equal(repaired.created, true);
      assert.equal((await pool.query("select count(*)::int count from jobber_crm_links where workspace_id=$1 and jobber_id=$2 and crm_entity='contact'", [client.workspaceId, person.jobberId])).rows[0].count, 1);
      assert.equal((await queues(client)).queues.clientsMissingCrmContact.length, 0);
    });
    await suite.test("Scheduled, first/last service and completed count use native visit history once, surviving reimport", async () => {
      const client = await makeClient(); const person = await customer(client);
      const scheduled = daysAgo(10); const completed = daysAgo(9);
      const service = await job(client, person.jobberId, { jobStatus: "active", completedAt: null, startAt: scheduled, totalAmount: "250.00" });
      await db.insert(jobberVisits).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, jobberId: randomUUID(), jobJobberId: service.jobberId, clientJobberId: person.jobberId, visitStatus: "COMPLETED", isComplete: "true", startAt: scheduled, endAt: scheduled, completedAt: completed });
      const result = await reconcile(client, service.jobberId); let record = await lead(result.leadId);
      assert.equal(record.scheduledAt!.toISOString(), scheduled.toISOString());
      assert.equal(record.firstServiceAt!.toISOString(), scheduled.toISOString());
      assert.equal(record.lastServiceAt!.toISOString(), scheduled.toISOString());
      assert.equal(record.completedServiceCount, 1);
      const services = (await pool.query("select source_entity,status,counts_as_service,value_amount,metadata from crm_services where workspace_id=$1 order by source_entity", [client.workspaceId])).rows;
      assert.equal(services.length, 2);
      assert.equal(services.find((row) => row.source_entity === "visit").counts_as_service, true);
      assert.equal(services.find((row) => row.source_entity === "job").counts_as_service, false);
      assert.equal(services.find((row) => row.source_entity === "job").value_amount, "250.00");
      await reconcile(client, service.jobberId); await reconcile(client, service.jobberId);
      assert.equal((await pool.query("select count(*)::int count from crm_services where workspace_id=$1", [client.workspaceId])).rows[0].count, 2);
      record = await lead(result.leadId); assert.equal(record.completedServiceCount, 1);
      const completedMetric = await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "service_operations", metrics: ["completed_services"] }));
      assert.equal(completedMetric.rows[0]!.value, 1);

      const nextClient = await makeClient(); const nextPerson = await customer(nextClient);
      const confirmedAt = daysAgo(4);
      const confirmed = await job(nextClient, nextPerson.jobberId, { jobStatus: "active", completedAt: null, startAt: confirmedAt });
      await db.insert(jobberVisits).values({ workspaceId: nextClient.workspaceId, connectorConfigId: nextClient.connectionId, jobberId: randomUUID(), jobJobberId: confirmed.jobberId, clientJobberId: nextPerson.jobberId, visitStatus: "COMPLETED", isComplete: "true", startAt: confirmedAt, endAt: confirmedAt, completedAt: null });
      const confirmedResult = await reconcile(nextClient, confirmed.jobberId); const confirmedLead = await lead(confirmedResult.leadId);
      assert.equal(confirmedLead.firstServiceAt!.toISOString(), confirmedAt.toISOString());
      assert.equal(confirmedLead.completedServiceCount, 1);
      assert.equal((await pool.query("select metadata->>'completionDateSource' source from crm_services where workspace_id=$1 and source_entity='visit'", [nextClient.workspaceId])).rows[0].source, "confirmed_schedule");
    });
    await suite.test("Clientes cards are won without creating a second commercial sale, and lost customers are not resurrected", async () => {
      const client = await makeClient(); const person = await customer(client);
      const service = await job(client, person.jobberId, { completedAt: daysAgo(5), totalAmount: "300.00" });
      const result = await reconcile(client, service.jobberId);
      const followUp = (await pool.query("select id from pipelines where workspace_id=$1 and key='follow_up'", [client.workspaceId])).rows[0];
      const stages = (await pool.query("select id,key from pipeline_stages where pipeline_id=$1", [followUp.id])).rows;
      const active = stages.find((stage) => stage.key === "active"); const lost = stages.find((stage) => stage.key === "lost");
      assert.ok(active && lost);
      const moved = await json<{ lead: { status: string; recordKind: string } }>(await http(client, `/leads/${result.leadId}/move`, "POST", { pipelineId: followUp.id, stageId: active.id }));
      assert.equal(moved.lead.status, "won"); assert.equal(moved.lead.recordKind, "customer");
      const [record] = await db.select().from(leads).where(eq(leads.id, result.leadId));
      assert.ok(record!.commercialFrozenAt); assert.equal(record!.commercialStatus, "won"); assert.equal(record!.commercialValueAmount, "300.00");
      const commercial = (await pool.query("select count(*)::int count, coalesce(sum(value_amount),0)::numeric total from crm_commercial_leads where workspace_id=$1", [client.workspaceId])).rows[0];
      assert.equal(commercial.count, 1); assert.equal(Number(commercial.total), 300);
      const wonLeads = await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "sales_overview", metrics: ["won_leads"] }));
      assert.equal(wonLeads.rows[0]!.value, 1);
      const revenue = await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "sales_overview", metrics: ["won_revenue"] }));
      assert.equal(revenue.rows.reduce((sum, row) => sum + Number(row.value), 0), 300);
      const activeCustomers = await json<{ rows: Array<{ value: number }> }>(await http(client, "/analytics/query", "POST", { dataset: "customer_portfolio", metrics: ["active_customers"] }));
      assert.equal(activeCustomers.rows[0]!.value, 1);
      await http(client, `/leads/${result.leadId}/move`, "POST", { pipelineId: followUp.id, stageId: lost.id });
      const { reconcileCustomerLifecycle } = await import("../lifecycle/lifecycle.service.js");
      await reconcileCustomerLifecycle(db, client.workspaceId, { workspaceId: client.workspaceId, membershipId: client.membershipId, userId: client.userId });
      assert.equal((await lead(result.leadId)).status, "lost");
      const stillOne = (await pool.query("select count(*)::int count from crm_commercial_leads where workspace_id=$1", [client.workspaceId])).rows[0];
      assert.equal(stillOne.count, 1);
      await http(client, `/leads/${result.leadId}/move`, "POST", { pipelineId: followUp.id, stageId: active.id });
      assert.equal((await lead(result.leadId)).status, "won");
    });
    await suite.test("real browser removes created contacts, leads and matched reconciliations after refresh and page reload", { skip: process.env.INTEGRATIONS_BROWSER_TEST !== "true" || !process.env.SCALYNS_PLAYWRIGHT_MODULE ? "Use --jobber --browser with SCALYNS_PLAYWRIGHT_MODULE" : false, timeout: 120_000 }, async () => {
      const client = await makeClient();
      const person = await customer(client, { name: "Browser Jobber customer", primaryPhone: null, primaryEmail: null });
      const service = await job(client, person.jobberId);
      const { checkJobberReconciliationBrowser } = await import(pathToFileURL(resolve(import.meta.dirname, "../../../../../scripts/integration-browser-checks.mjs")).href);
      await checkJobberReconciliationBrowser({ apiBase: base, client, changeSource: async () => { await db.update(jobberJobs).set({ totalAmount: "987.65" }).where(eq(jobberJobs.id, service.id)); } });
    });
  } finally { suite.mock.restoreAll(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); await pool.end(); }
});
