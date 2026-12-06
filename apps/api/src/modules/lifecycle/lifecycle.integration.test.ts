import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";

const url = process.env.LIFECYCLE_TEST_DATABASE_URL;
test("native pipelines and customer lifecycle reconciliation preserve the sale and classify the client", { skip: url ? false : "Run node scripts/test-integrations.mjs --lifecycle", timeout: 180_000 }, async () => {
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, seedNativePipelines, contacts, leads, leadContactLinks, pipelines, pipelineStages, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, connectorConfigs, jobberJobs, jobberVisits, crmServices, contactTags, contactAddresses, contactEmails, activities } = await import("@scalyns/db");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { and, eq, isNull } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { reconcileCustomerLifecycle, getLifecycleConfig, updateLifecycleConfig, reconcileDueLifecycle } = await import("./lifecycle.service.js");
  const { mergeDuplicateContacts, mergeDuplicateLeads, reconciliationOverview } = await import("./reconciliation.service.js");
  const { syncJobberServiceHistory } = await import("../services/service-history.service.js");

  const migrationsFolder = resolve(import.meta.dirname, "../../../../../packages/db/migrations");
  for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
  await migrate(db, { migrationsFolder }); await seedCore();

  const [workspace] = await db.insert(workspaces).values({ name: "Lifecycle workspace", slug: randomUUID() }).returning();
  const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
  const [user] = await db.insert(users).values({ name: "Owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("password-123") }).returning();
  const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
  await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
  await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
  await seedNativePipelines(db, workspace!.id, membership!.id);

  const pipelineByKey = async (key: string) => (await db.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspace!.id), eq(pipelines.key, key))).limit(1))[0]!;
  const sales = await pipelineByKey("sales");
  const followUp = await pipelineByKey("follow_up");
  const reEngagement = await pipelineByKey("re_engagement");
  assert.ok(sales.id && followUp.id && reEngagement.id);
  const salesStages = await db.select().from(pipelineStages).where(and(eq(pipelineStages.workspaceId, workspace!.id), eq(pipelineStages.pipelineId, sales.id), isNull(pipelineStages.archivedAt)));
  const wonStage = salesStages.find((stage) => stage.key === "won")!;

  const [config] = await db.insert(connectorConfigs).values({ workspaceId: workspace!.id, connectorKey: "jobber", label: "Jobber", enabled: true, status: "connected" }).returning();
  const clientId = "jb-client-1";
  const [contact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Amelia Ng", primaryPhone: "+15005550007", customFields: { jobberClientId: clientId } }).returning();

  const now = Date.now();
  await db.insert(jobberJobs).values([
    { workspaceId: workspace!.id, connectorConfigId: config!.id, jobberId: "job-1", clientJobberId: clientId, jobStatus: "completed", completedAt: new Date(now - 20 * 86_400_000), totalAmount: "200.00", currency: "BRL" },
    { workspaceId: workspace!.id, connectorConfigId: config!.id, jobberId: "job-2", clientJobberId: clientId, jobStatus: "scheduled", startAt: new Date(now + 3 * 86_400_000) },
  ]);
  await db.insert(jobberVisits).values({ workspaceId: workspace!.id, connectorConfigId: config!.id, jobberId: "visit-1", clientJobberId: clientId, jobJobberId: "job-1", visitStatus: "completed", completedAt: new Date(now - 20 * 86_400_000) });

  const [sale] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: sales.id, stageId: wonStage.id, status: "won", title: "+15005550007", source: "Quo", primaryContactId: contact!.id, closedAt: new Date(now - 20 * 86_400_000) }).returning();
  await db.insert(leadContactLinks).values({ contactId: contact!.id, leadId: sale!.id, role: "primary" });

  await syncJobberServiceHistory(db, workspace!.id, config!.id);
  const result = await reconcileCustomerLifecycle(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(result.customersCreated, 1);
  assert.equal(result.titlesEnriched, 1);

  const card = await db.select().from(leads).where(and(eq(leads.workspaceId, workspace!.id), eq(leads.pipelineId, followUp.id), eq(leads.primaryContactId, contact!.id))).limit(1);
  assert.ok(card[0]);
  assert.equal(card[0]!.customFields.lifecycleServiceCount, 1);
  assert.equal(card[0]!.customFields.lifecycleNextServiceAt, new Date(now + 3 * 86_400_000).toISOString());
  assert.equal(card[0]!.customFields.lifecycleCompletedValue, 200);
  const cardStage = await db.select().from(pipelineStages).where(eq(pipelineStages.id, card[0]!.stageId)).limit(1);
  assert.equal(cardStage[0]!.key, "service_scheduled");

  // The original sale remains won in Sales and its title was enriched from the contact name.
  const preserved = await db.select().from(leads).where(eq(leads.id, sale!.id)).limit(1);
  assert.equal(preserved[0]!.status, "won");
  assert.equal(preserved[0]!.pipelineId, sales.id);
  assert.equal(preserved[0]!.title, "Amelia Ng");

  // Idempotent: a second run does not duplicate the customer card.
  const second = await reconcileCustomerLifecycle(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(second.customersCreated, 0);

  // The periodic worker entry point reconciles due workspaces and does not duplicate cards either.
  const due = await reconcileDueLifecycle(db, { batchSize: 5 });
  assert.equal(due.processed, 1);
  const cardCount = (await db.select().from(leads).where(and(eq(leads.workspaceId, workspace!.id), eq(leads.pipelineId, followUp.id), eq(leads.primaryContactId, contact!.id)))).length;
  assert.equal(cardCount, 1);

  // Configurable thresholds round-trip.
  const updated = await updateLifecycleConfig(db, workspace!.id, { inactiveDays: 30, recurringIntervalMinDays: 14 });
  assert.equal(updated.inactiveDays, 30);
  assert.equal((await getLifecycleConfig(db, workspace!.id)).inactiveDays, 30);

  // A client with a completed service must not remain in the first Sales stage.
  const firstSalesStage = salesStages.filter((stage) => stage.type === "open").sort((a, b) => a.order - b.order)[0]!;
  const [stuckContact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Stuck Client", primaryPhone: "+15005558888" }).returning();
  const [stuckLead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: sales.id, stageId: firstSalesStage.id, status: "open", title: "Stuck Client", primaryContactId: stuckContact!.id, recordKind: "opportunity" }).returning();
  const firstServiceAt = new Date(now - 60 * 86_400_000);
  await db.insert(crmServices).values({ workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "stuck-service", leadId: stuckLead!.id, contactId: stuckContact!.id, title: "Cleaning", status: "completed", occurredAt: firstServiceAt, countsAsService: true });
  await reconcileCustomerLifecycle(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  const [movedStuck] = await db.select().from(leads).where(eq(leads.id, stuckLead!.id));
  assert.equal(movedStuck!.status, "won");
  assert.equal(movedStuck!.closedAt?.toISOString(), firstServiceAt.toISOString());

  // Phone-only overlap with different names is not an identity and must stay separate.
  const [named] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Phone Format Customer", primaryPhone: "+15005557777" }).returning();
  const [phoneOnly] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "+1 500 555 7777", primaryPhone: "15005557777" }).returning();
  const [duplicateLead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: sales.id, stageId: wonStage.id, status: "won", title: "Duplicate Customer", primaryContactId: phoneOnly!.id }).returning();
  const phoneOnlyMerge = await mergeDuplicateContacts(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(phoneOnlyMerge.merged, 0);
  assert.equal((await db.select().from(contacts).where(eq(contacts.id, named!.id)))[0]!.archivedAt, null);
  assert.equal((await db.select().from(contacts).where(eq(contacts.id, phoneOnly!.id)))[0]!.archivedAt, null);
  assert.equal((await db.select().from(leads).where(eq(leads.id, duplicateLead!.id)))[0]!.primaryContactId, phoneOnly!.id);

  // Exact normalized name + exact primary e-mail are required; all related records move.
  const [emailNamed] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Email Customer", primaryEmail: "same@example.test", primaryPhone: "+15005551111" }).returning();
  const [emailDuplicate] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "  EMAIL   CUSTOMER ", primaryEmail: "SAME@example.test", primaryPhone: "+15005552222" }).returning();
  await db.insert(contactTags).values({ workspaceId: workspace!.id, contactId: emailDuplicate!.id, tag: "moved-tag" });
  await db.insert(contactAddresses).values({ contactId: emailDuplicate!.id, street: "1 Moved Street", city: "Boston" });
  await db.insert(activities).values({ workspaceId: workspace!.id, title: "Moved activity", type: "task", status: "pending", priority: "medium", ownerMembershipId: membership!.id, createdByMembershipId: membership!.id, contactId: emailDuplicate!.id, timezone: "UTC" });
  const emailMerged = await mergeDuplicateContacts(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(emailMerged.merged, 1);
  assert.equal((await db.select().from(contacts).where(eq(contacts.id, emailNamed!.id)))[0]!.archivedAt, null);
  assert.ok((await db.select().from(contacts).where(eq(contacts.id, emailDuplicate!.id)))[0]!.archivedAt);
  assert.equal((await db.select().from(activities).where(eq(activities.contactId, emailNamed!.id))).length, 1);
  assert.equal((await db.select().from(contactTags).where(eq(contactTags.contactId, emailNamed!.id))).some((row) => row.tag === "moved-tag"), true);
  assert.equal((await db.select().from(contactAddresses).where(eq(contactAddresses.contactId, emailNamed!.id)))[0]!.street, "1 Moved Street");

  // A shared secondary e-mail with different names is not enough to merge.
  const [sharedA] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Shared Secondary A", primaryEmail: "shared.a@example.test" }).returning();
  const [sharedB] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Shared Secondary B", primaryEmail: "shared.b@example.test" }).returning();
  await db.insert(contactEmails).values([{ contactId: sharedA!.id, email: "shared-secondary@example.test" }, { contactId: sharedB!.id, email: "shared-secondary@example.test" }]);
  const sharedMerge = await mergeDuplicateContacts(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(sharedMerge.merged, 0);
  assert.equal((await db.select().from(contacts).where(eq(contacts.id, sharedA!.id)))[0]!.archivedAt, null);
  assert.equal((await db.select().from(contacts).where(eq(contacts.id, sharedB!.id)))[0]!.archivedAt, null);

  // Reconciliation keeps one active Sales card per consolidated identity and moves service history.
  const [duplicateCardContact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Duplicate Card Customer", primaryPhone: "+15005556666" }).returning();
  const [salesCard] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: sales.id, stageId: firstSalesStage.id, status: "open", title: "Duplicate Card Customer", primaryContactId: duplicateCardContact!.id, customFields: { jobberConnectionId: "synthetic-connection", jobberJobId: "synthetic-duplicate-job" }, createdAt: new Date(now - 2 * 86_400_000) }).returning();
  const [newerSalesCard] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: sales.id, stageId: firstSalesStage.id, status: "open", title: "Duplicate Card Customer", primaryContactId: duplicateCardContact!.id, customFields: { jobberConnectionId: "synthetic-connection", jobberJobId: "synthetic-duplicate-job" }, createdAt: new Date(now - 86_400_000) }).returning();
  await db.insert(crmServices).values({ workspaceId: workspace!.id, provider: "manual", sourceEntity: "service", externalId: "duplicate-card-service", leadId: newerSalesCard!.id, contactId: duplicateCardContact!.id, title: "Cleaning", status: "scheduled", scheduledAt: new Date(now + 86_400_000), countsAsService: true });
  const beforeLeadMerge = await reconciliationOverview(db, workspace!.id);
  assert.equal(beforeLeadMerge.leadDuplicates.some((group) => group.kind === "sales" && group.contactId === duplicateCardContact!.id), true);
  const leadMerge = await mergeDuplicateLeads(db, workspace!.id, { workspaceId: workspace!.id, membershipId: membership!.id, userId: user!.id });
  assert.equal(leadMerge.merged >= 1, true);
  const activeSalesCards = await db.select().from(leads).where(and(eq(leads.workspaceId, workspace!.id), eq(leads.pipelineId, sales.id), eq(leads.primaryContactId, duplicateCardContact!.id), isNull(leads.archivedAt)));
  assert.equal(activeSalesCards.length, 1);
  assert.equal(activeSalesCards[0]!.id, salesCard!.id);
  assert.equal((await db.select().from(crmServices).where(eq(crmServices.externalId, "duplicate-card-service")))[0]!.leadId, salesCard!.id);

  const overview = await reconciliationOverview(db, workspace!.id);
  assert.ok(overview.pipelines.some((pipeline) => pipeline.name === "Clientes"));
  assert.ok(!overview.misstaged.some((row) => row.leadId === stuckLead!.id));
  assert.equal(overview.activities.open >= 0, true);

  await pool.end();
});
