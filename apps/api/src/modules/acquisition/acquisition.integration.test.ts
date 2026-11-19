import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";

const url = process.env.ACQUISITION_TEST_DATABASE_URL;
test("acquisition ledger reconciles sources to the CRM and compares arrived versus closed", { skip: url ? false : "Run node scripts/test-integrations.mjs --acquisition", timeout: 180_000 }, async () => {
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, contacts, contactPhones, leads, leadContactLinks, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, pipelines, pipelineStages, createDefaultPipeline, crmServices, crmAcquisitionRequests, acquisitionLeads } = await import("@scalyns/db");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { eq } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { upsertAcquisitionLead, reconcileAcquisitionLeads, acquisitionSummary, listAcquisitionLeadRows } = await import("./acquisition.service.js");

  for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }

  const migrationsFolder = resolve(import.meta.dirname, "../../../../../packages/db/migrations");
  const temporaryParent = process.platform === "win32" ? join(tmpdir(), "opencode") : tmpdir(); await mkdir(temporaryParent, { recursive: true });
  const upgradeFolder = await mkdtemp(join(temporaryParent, "acquisition-migration-"));
  try {
    await cp(migrationsFolder, upgradeFolder, { recursive: true });
    const journalPath = join(upgradeFolder, "meta/_journal.json"); const journal = JSON.parse(await readFile(journalPath, "utf8"));
    journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 51); await writeFile(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: upgradeFolder });
    // Prove the migration is idempotent-safe for existing databases that already have the table.
    await migrate(db, { migrationsFolder: upgradeFolder });
    await migrate(db, { migrationsFolder });
  } finally { await rm(upgradeFolder, { recursive: true, force: true }); }
  await seedCore();

  const [workspace] = await db.insert(workspaces).values({ name: "Acquisition workspace", slug: randomUUID() }).returning();
  const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
  await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
  const [user] = await db.insert(users).values({ name: "Owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("password-123") }).returning();
  const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
  await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
  const pipeline = await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: membership!.id });
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.type, "won"));

  const [contact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Amelia Ng", primaryPhone: "+15005550007" }).returning();
  await db.insert(contactPhones).values({ contactId: contact!.id, phone: "+15005550007", isPrimary: true, label: "mobile" });
  const [lead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: pipeline.id, stageId: stage!.id, status: "won", title: "Amelia Ng", source: "google_local_services", primaryContactId: contact!.id, closedAt: new Date("2026-10-05T10:00:00Z") }).returning();
  await db.insert(leadContactLinks).values({ contactId: contact!.id, leadId: lead!.id, role: "primary" });
  await db.insert(crmServices).values({ workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "first-cleaning", leadId: lead!.id, contactId: contact!.id, title: "First cleaning", status: "completed", occurredAt: new Date("2026-10-05T10:00:00Z"), occurredDateSource: "manual_confirmed", scheduledAt: new Date("2026-10-05T10:00:00Z"), completedAt: new Date("2026-10-05T18:00:00Z"), countsAsService: true });

  const connectorConfigId = undefined;
  await upsertAcquisitionLead(db, workspace!.id, connectorConfigId, { source: "google_local_services", sourceId: "L1", arrivedAt: new Date("2026-10-01T10:00:00Z"), contactPhone: "+1 500 555-0007", contactName: "Amelia" });
  await upsertAcquisitionLead(db, workspace!.id, connectorConfigId, { source: "google_local_services", sourceId: "L2", arrivedAt: new Date("2026-10-02T10:00:00Z"), contactPhone: "+15005559999" });

  const first = await reconcileAcquisitionLeads(db, workspace!.id);
  assert.deepEqual(first, { matched: 1, won: 1 });
  const second = await reconcileAcquisitionLeads(db, workspace!.id);
  assert.deepEqual(second, { matched: 0, won: 0 });

  const sources = await acquisitionSummary(db, workspace!.id);
  const gls = sources.find((source) => source.source === "google_local_services")!;
  assert.equal(gls.arrived, 2);
  assert.equal(gls.won, 1);
  assert.equal(gls.unmatched, 1);
  assert.equal(gls.closedRate, 0.5);

  const unmatched = await listAcquisitionLeadRows(db, workspace!.id, { status: "unmatched", limit: 50 });
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0]!.source, "google_local_services");
  assert.equal(unmatched[0]!.contactPhone, "15005559999");
  const won = await listAcquisitionLeadRows(db, workspace!.id, { status: "won", limit: 50 });
  assert.equal(won.length, 1); assert.equal(won[0]!.contactName, "Amelia"); assert.ok(won[0]!.wonAt);

  const { runAnalyticsQuery, invalidateAnalyticsCache } = await import("../analytics/analytics.query-engine.js");
  const { datasets } = await import("../analytics/analytics.catalog.js");
  const { acquisitionBusinessSummary } = await import("./acquisition-cycle.service.js");
  const query = (metric: string, from: string, to: string, filters: Record<string, unknown> = {}) => runAnalyticsQuery(db, { dataset: datasets.find((dataset) => dataset.metrics.some((entry) => entry.key === metric))!.key, metrics: [metric], dimensions: [], filters: { period: { from, to }, timezone: "America/New_York", ...filters }, timeGrain: "day", limit: 100 }, { workspaceId: workspace!.id, membershipId: membership!.id, scope: "workspace" });
  assert.equal((await query("total_leads", "2026-10-01", "2026-10-05")).rows[0]!.value, 2);
  assert.equal((await query("won_leads", "2026-10-01", "2026-10-04")).rows[0]!.value, 0);
  assert.equal((await query("won_leads", "2026-10-05", "2026-10-05")).rows[0]!.value, 1);
  assert.equal((await query("total_leads", "2026-10-01", "2026-10-05", { source: "Google Local Services" })).rows[0]!.value, 2);
  assert.equal((await query("total_leads", "2026-10-01", "2026-10-05", { pipelineId: pipeline.id })).rows[0]!.value, 1);
  assert.equal((await query("acquisition_leads_arrived", "2026-10-01", "2026-10-05", { source: "Google Local Services", pipelineId: pipeline.id })).rows[0]!.value, 1);
  assert.equal((await query("cohort_conversion_rate", "2026-10-01", "2026-10-05", { period: { from: "2026-10-01T04:00:00Z", to: "2026-10-05T10:00:00Z", endExclusive: true } })).rows[0]!.value, 0);
  const gains = await acquisitionBusinessSummary(db, { workspaceId: workspace!.id, membershipId: membership!.id, scope: "workspace" }, { period: { from: "2026-10-05", to: "2026-10-05" } });
  assert.equal(gains.summary.newLeads, 0); assert.equal(gains.summary.bySource[0]!.wonLeads, 1);
  // The same client can have multiple cards; importing history this week does not create another acquisition.
  await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: pipeline.id, stageId: stage!.id, status: "won", recordKind: "customer", commercialStatus: "won", commercialClosedAt: new Date(), title: "Imported duplicate", primaryContactId: contact!.id, originOpportunityId: lead!.id, createdAt: new Date("2026-11-02T12:00:00Z"), acquisitionDateSource: "historical_import_unknown" });
  await db.insert(crmServices).values({ workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "repeat-cleaning", leadId: lead!.id, contactId: contact!.id, title: "Repeat cleaning", status: "completed", occurredAt: new Date("2026-11-03T10:00:00Z"), occurredDateSource: "manual_confirmed", completedAt: new Date("2026-11-03T18:00:00Z"), countsAsService: true });
  invalidateAnalyticsCache(workspace!.id);
  assert.equal((await query("total_leads", "2026-11-01", "2026-11-05")).rows[0]!.value, 0);
  assert.equal((await query("won_leads", "2026-11-01", "2026-11-05")).rows[0]!.value, 0);
  const business = await acquisitionBusinessSummary(db, { workspaceId: workspace!.id, membershipId: membership!.id, scope: "workspace" }, { period: { from: "2026-11-01T04:00:00Z", to: "2026-11-06T05:00:00Z", endExclusive: true } });
  assert.equal(business.summary.returningCustomers, 1);
  assert.equal(business.summary.unknownDates, 1);
  // A source arrival is not automatically a fresh lead when the customer was recently served.
  await upsertAcquisitionLead(db, workspace!.id, undefined, { source: "google_local_services", sourceId: "L3-recurring", arrivedAt: new Date("2026-11-04T10:00:00Z"), contactPhone: "+15005550007" });
  invalidateAnalyticsCache(workspace!.id);
  assert.equal((await query("total_leads", "2026-11-01", "2026-11-05")).rows[0]!.value, 0);
  assert.equal((await db.select().from(crmAcquisitionRequests)).length, 0);
  assert.equal((await db.select().from(acquisitionLeads)).length, 3);

  // Reimporting a source record with a NULL connector is idempotent, including concurrent imports.
  await Promise.all(Array.from({ length: 3 }, () => upsertAcquisitionLead(db, workspace!.id, undefined, { source: "google_local_services", sourceId: "L3-recurring", arrivedAt: new Date("2026-11-04T10:00:00Z"), contactPhone: "+15005550007" })));
  assert.equal((await db.select().from(acquisitionLeads)).length, 3);

  const { loadApiEnv } = await import("../../shared/env.js"); const { createApiServer } = await import("../../server.js");
  const server = createApiServer({ env: loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-acquisition-csrf", AUTH_RATE_LIMIT_MAX: "1000" }), logger: { info() {}, error() {} } });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const bound = server.address(); assert.ok(bound && typeof bound !== "string"); const base = `http://127.0.0.1:${bound.port}`;
    const login = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: user!.email, password: "password-123" }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie()[0]!.split(";")[0]!;
    const headers = { cookie, "x-workspace-id": workspace!.id, "content-type": "application/json", "x-csrf-token": "" };
    const csrf = await (await fetch(`${base}/auth/csrf`, { headers })).json() as { csrfToken: string }; headers["x-csrf-token"] = csrf.csrfToken;
    const csv = 'title,stage,status,source,contact_name,contact_phone,created_at,acquired_at,closed_at\nHistorical client,Won,won,google_local_services,Historical client,+15005558888,2025-02-01T12:00:00Z,2025-02-01T12:00:00Z,2025-02-06T12:00:00Z';
    const imported = await fetch(`${base}/pipelines/${pipeline.id}/import`, { method: "POST", headers, body: JSON.stringify({ csv }) });
    assert.equal(imported.status, 200, await imported.clone().text()); const importedResult = await imported.json() as { created: number; errors: unknown[] }; assert.equal(importedResult.created, 1, JSON.stringify(importedResult));
    const [historical] = await db.select().from(leads).where(eq(leads.title, "Historical client")); assert.ok(historical);
    assert.equal(historical!.acquiredAt?.toISOString(), "2025-02-01T12:00:00.000Z"); assert.equal(historical!.createdAt.toISOString(), "2025-02-01T12:00:00.000Z"); assert.equal(historical!.closedAt?.toISOString(), "2025-02-06T12:00:00.000Z");
    const audit = await fetch(`${base}/dashboard/acquisition-audit?from=2026-11-01&to=2026-11-05&timezone=America%2FNew_York`, { headers });
    assert.equal(audit.status, 200, await audit.clone().text()); const auditData = await audit.json() as { summary: { newLeads: number; wonLeads: number; bySource: Array<{ source: string; arrivals: number }> }; records: Array<{ reason: string; counted: boolean }> };
    assert.equal(auditData.summary.newLeads, 0); assert.equal(auditData.summary.wonLeads, 0);
    assert.equal(auditData.summary.bySource.find((entry) => entry.source === "google_local_services")?.arrivals, 1);
    assert.ok(auditData.records.some((entry) => entry.reason === "unknown_date" && !entry.counted));

    // A non-admin workspace analyst cannot recover private cards through unmatched source records.
    const [privateUser] = await db.insert(users).values({ name: "Private owner", email: `${randomUUID()}@example.test`, passwordHash: user!.passwordHash }).returning();
    const [privateMembership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: privateUser!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: privateMembership!.id, appKey: "crm" });
    const [privatePipeline] = await db.insert(pipelines).values({ workspaceId: workspace!.id, key: "private", name: "Private pipeline", visibility: "personal", ownerMembershipId: privateMembership!.id, createdByMembershipId: privateMembership!.id }).returning();
    const [privateStage] = await db.insert(pipelineStages).values({ workspaceId: workspace!.id, pipelineId: privatePipeline!.id, key: "private-open", name: "Private stage", type: "open", order: 0 }).returning();
    const [privateContact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Private prospect", primaryPhone: "+15005552222" }).returning();
    const [privateLead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: privatePipeline!.id, stageId: privateStage!.id, title: "Private prospect", primaryContactId: privateContact!.id, acquiredAt: new Date("2026-11-01T12:00:00Z"), acquisitionDateSource: "crm_created_at", source: "Private campaign" }).returning();
    await upsertAcquisitionLead(db, workspace!.id, undefined, { source: "google_local_services", sourceId: "private-source", arrivedAt: new Date("2026-11-02T12:00:00Z"), contactPhone: "+15005552222", contactName: "Private prospect" });
    await db.insert(crmAcquisitionRequests).values({ workspaceId: workspace!.id, requestKey: "private-request", contactId: privateContact!.id, leadId: privateLead!.id, occurredAt: new Date("2026-11-02T12:00:00Z"), source: "Private campaign", dateSource: "crm_created_at" });
    await db.update(workspaceMemberships).set({ roleId: roles.get("viewer")! }).where(eq(workspaceMemberships.id, membership!.id));
    const restricted = await (await fetch(`${base}/dashboard/acquisition-audit?from=2026-11-01&to=2026-11-05`, { headers })).json() as typeof auditData;
    assert.equal(restricted.summary.newLeads, 0);
    assert.ok(!JSON.stringify(restricted).includes("Private"));
    const dashboardResponse = await fetch(`${base}/dashboard?from=2026-11-01&to=2026-11-05`, { headers });
    assert.equal(dashboardResponse.status, 200, await dashboardResponse.clone().text());
    const dashboard = await dashboardResponse.json() as { filters: { pipelines: Array<{ id: string }>; sources: string[] } };
    assert.ok(!dashboard.filters.pipelines.some((row) => row.id === privatePipeline!.id)); assert.ok(!dashboard.filters.sources.includes("Private campaign"));

    await db.insert(contacts).values([{ workspaceId: workspace!.id, type: "person", fullName: "Shared phone A", primaryPhone: "+15005553333" }, { workspaceId: workspace!.id, type: "person", fullName: "Shared phone B", primaryPhone: "+15005553333" }]);
    await upsertAcquisitionLead(db, workspace!.id, undefined, { source: "google_local_services", sourceId: "ambiguous-phone", arrivedAt: new Date("2026-11-03T12:00:00Z"), contactPhone: "+15005553333" });
    const ambiguous = await (await fetch(`${base}/dashboard/acquisition-audit?from=2026-11-01&to=2026-11-05`, { headers })).json() as typeof auditData & { summary: { ambiguousIdentities: number } };
    assert.equal(ambiguous.summary.newLeads, 0); assert.equal(ambiguous.summary.ambiguousIdentities, 1);
    assert.ok(ambiguous.records.some((row) => row.reason === "ambiguous_identity" && !row.counted));
    assert.equal((await query("acquisition_leads_arrived", "2026-11-01", "2026-11-05")).rows[0]!.value, 2);
    assert.equal((await query("company_health", "2026-11-01", "2026-11-05")).rows.find((row) => row.label === "Leads")!.value, 0);

    const preview = await fetch(`${base}/dashboard/reports/executive/preview?from=2026-11-01&to=2026-11-05&timezone=America%2FNew_York`, { headers });
    assert.equal(preview.status, 200, await preview.clone().text());
    const report = await preview.json() as { periodLabel: string; definitions: Array<{ text: string }>; sections: Array<{ kpis?: Array<{ key: string; value: number }> }> };
    assert.equal(report.periodLabel, "Nov 01, 2026 – Nov 05, 2026");
    assert.equal(report.sections.flatMap((section) => section.kpis ?? []).find((kpi) => kpi.key === "total_leads")?.value, 0);
    assert.ok(report.definitions.some((definition) => definition.text.includes("first completed cleaning")));

    // A historical client's later acquisition uses its own service value, never the old card's amount.
    await db.update(leads).set({ valueAmount: "500.00", valueCurrency: "USD" }).where(eq(leads.id, historical!.id));
    await db.insert(crmServices).values([
      { workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "historical-original", leadId: historical!.id, contactId: historical!.primaryContactId, title: "Original cleaning", status: "completed", occurredAt: new Date("2025-02-06T12:00:00Z"), countsAsService: true },
      { workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "historical-reactivated", leadId: historical!.id, contactId: historical!.primaryContactId, title: "New cycle cleaning", status: "completed", occurredAt: new Date("2026-02-03T12:00:00Z"), valueAmount: "125.00", valueCurrency: "USD", countsAsService: true },
    ]);
    await db.insert(crmAcquisitionRequests).values({ workspaceId: workspace!.id, requestKey: "historical-return", leadId: historical!.id, contactId: historical!.primaryContactId, occurredAt: new Date("2026-02-01T12:00:00Z"), source: "google_local_services", dateSource: "confirmed_request" });
    assert.equal((await query("reactivated_leads", "2026-02-01", "2026-02-05")).rows[0]!.value, 1);
    assert.equal((await query("won_revenue", "2026-02-01", "2026-02-05")).rows[0]!.value, 125);
    const [otherWorkspace] = await db.insert(workspaces).values({ name: "Other tenant", slug: randomUUID() }).returning();
    await assert.rejects(db.insert(crmAcquisitionRequests).values({ workspaceId: otherWorkspace!.id, requestKey: "cross-tenant", leadId: historical!.id, occurredAt: new Date(), source: "manual", dateSource: "crm_created_at" }));
    await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: pipeline.id, stageId: stage!.id, title: "Visible customer copy", primaryContactId: privateContact!.id, acquiredAt: new Date("2026-11-03T12:00:00Z"), acquisitionDateSource: "historical_import", source: "Quo" });
    const sharedHistory = await (await fetch(`${base}/dashboard/acquisition-audit?from=2026-11-01&to=2026-11-05`, { headers })).json() as typeof auditData;
    assert.equal(sharedHistory.summary.newLeads, 1);
    assert.equal(sharedHistory.records.filter((row) => row.counted).length, 1);
    assert.ok(!JSON.stringify(sharedHistory).includes("Private campaign"));
    assert.ok(!JSON.stringify(sharedHistory).includes(privatePipeline!.id));
  } finally { await new Promise<void>((done) => server.close(() => done())); }

  await pool.end();
});
