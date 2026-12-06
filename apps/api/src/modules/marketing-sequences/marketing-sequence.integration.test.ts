import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";

const url = process.env.MARKETING_TEST_DATABASE_URL;
test("Marketing sequences: activation, enrollment, eligibility, suppression and cancellation", { skip: url ? false : "Run node scripts/test-integrations.mjs --marketing", timeout: 120_000 }, async (suite) => {
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, pipelines, pipelineStages, contacts, leads, emailAccounts, emailTemplates, erpCustomers, erpInvoices } = await import("@scalyns/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { activateMarketingSequence, cancelMarketingEnrollment, createMarketingSequence, createMarketingSuppression, enrollLeadInSequence, getMarketingSequence, importMarketingEnrollments, moveStageLeadsIntoSequence, previewMarketingSequence, retryMarketingDelivery } = await import("./marketing-sequence.service.js");
  const { claimDelivery, consumeBudget, listDueDeliveries, releaseBudget, reserveBudget, updateDelivery, updateEnrollment } = await import("./marketing-sequence.repository.js");
  const { dayKey } = await import("./marketing-sequence.time.js");

  try {
    for (let attempt = 0; ; attempt += 1) {
      try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); }
    }
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../../../../../packages/db/migrations") });
    await seedCore();

    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic marketing workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ name: "Synthetic marketing owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("synthetic-marketing-password") }).returning();
    const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
    const [pipeline] = await db.insert(pipelines).values({ workspaceId: workspace!.id, key: `reengage-${randomUUID()}`, name: "Reengagement test", purpose: "reactivation", visibility: "workspace", ownerMembershipId: membership!.id, legacyAccess: false }).returning();
    const [stage] = await db.insert(pipelineStages).values({ workspaceId: workspace!.id, pipelineId: pipeline!.id, key: "eligible", name: "Eligible", order: 10, type: "open" }).returning();
    const [bulkSourcePipeline] = await db.insert(pipelines).values({ workspaceId: workspace!.id, key: `source-${randomUUID()}`, name: "Bulk source test", purpose: "reactivation", visibility: "workspace", ownerMembershipId: membership!.id, legacyAccess: false }).returning();
    const [bulkSourceStage] = await db.insert(pipelineStages).values({ workspaceId: workspace!.id, pipelineId: bulkSourcePipeline!.id, key: "lost", name: "Lost", order: 10, type: "open" }).returning();
    const [destinationPipeline] = await db.insert(pipelines).values({ workspaceId: workspace!.id, key: `target-${randomUUID()}`, name: "Target test", purpose: "reactivation", visibility: "workspace", ownerMembershipId: membership!.id, legacyAccess: false }).returning();
    const [destinationStage] = await db.insert(pipelineStages).values({ workspaceId: workspace!.id, pipelineId: destinationPipeline!.id, key: "to-reengage", name: "To re-engage", order: 10, type: "open" }).returning();
    const [account] = await db.insert(emailAccounts).values({ workspaceId: workspace!.id, type: "marketing", provider: "smtp_imap", email: "marketing@example.test", displayName: "Synthetic Marketing", status: "connected", smtpHost: "smtp.example.test", smtpPort: 587, smtpSecure: false, smtpUsername: "synthetic", smtpPassword: "synthetic-password" }).returning();
    const [template] = await db.insert(emailTemplates).values({ workspaceId: workspace!.id, name: "Synthetic reengagement", subject: "Hello {{contact.firstName}}", htmlBody: "<p>Hello {{contact.firstName}}</p><a href=\"{{unsubscribeUrl}}\">Unsubscribe</a>", textBody: "Hello {{contact.firstName}} {{unsubscribeUrl}}", status: "active" }).returning();
    async function leadWithEmail(email: string | null, location = { pipelineId: pipeline!.id, stageId: stage!.id }) {
      const [contact] = await db.insert(contacts).values({ workspaceId: workspace!.id, type: "person", fullName: "Synthetic Contact", firstName: "Synthetic", primaryEmail: email, ownerMembershipId: membership!.id, createdByMembershipId: membership!.id }).returning();
      const [lead] = await db.insert(leads).values({ workspaceId: workspace!.id, pipelineId: location.pipelineId, stageId: location.stageId, title: "Synthetic reengagement lead", primaryContactId: contact!.id, ownerMembershipId: membership!.id, createdByMembershipId: membership!.id }).returning();
      return { contact: contact!, lead: lead! };
    }
    const actor = { membershipId: membership!.id, permissions: undefined, userId: user!.id, workspaceId: workspace!.id };
    const sequence = await createMarketingSequence(db, {
      dailyLimit: 50,
      description: "Synthetic sequence",
      eligibilityPipelineId: pipeline!.id,
      eligibilityStageId: stage!.id,
      emailAccountId: account!.id,
      entryWaitDays: 60,
      initialDailyLimit: 20,
      name: "Synthetic reengagement sequence",
      rampUpDays: 7,
      sendHour: 9,
      sendMinute: 0,
      steps: [
        { dayOffset: 0, stepNo: 1, templateId: template!.id },
        { dayOffset: 7, stepNo: 2, templateId: template!.id },
        { dayOffset: 14, stepNo: 3, templateId: template!.id },
      ],
      timezone: "America/New_York",
    }, actor);
    assert.equal(sequence.status, "draft");
    const active = await activateMarketingSequence(db, sequence.id, actor);
    assert.equal(active.status, "active");
    const bulkSequence = await createMarketingSequence(db, {
      dailyLimit: 50,
      description: "Synthetic bulk sequence",
      eligibilityPipelineId: destinationPipeline!.id,
      eligibilityStageId: destinationStage!.id,
      emailAccountId: account!.id,
      entryWaitDays: 0,
      initialDailyLimit: 20,
      name: "Synthetic bulk sequence",
      rampUpDays: 7,
      sendHour: 9,
      sendMinute: 0,
      steps: [{ dayOffset: 0, stepNo: 1, templateId: template!.id }],
      timezone: "America/New_York",
    }, actor);
    await activateMarketingSequence(db, bulkSequence.id, actor);

    await suite.test("enrollment calculates the wait and rejects a duplicate active contact", async () => {
      const { contact, lead } = await leadWithEmail("eligible@example.test");
      const enteredAt = new Date(Date.now() - 61 * 86_400_000).toISOString();
      const enrollment = await enrollLeadInSequence(db, sequence.id, { enteredAt, leadId: lead.id }, actor);
      assert.equal(enrollment.contactId, contact.id);
      assert.equal(enrollment.state, "active");
      assert.ok(enrollment.eligibleAt.getTime() < Date.now());
      await assert.rejects(() => enrollLeadInSequence(db, sequence.id, { leadId: lead.id }, actor), (error: unknown) => error instanceof Error && error.message === "marketing_sequence_already_enrolled");
      const due = await listDueDeliveries(db, 10);
      const firstDelivery = due.find((row) => row.enrollmentId === enrollment.id);
      assert.ok(firstDelivery);
      const claimed = await claimDelivery(db, firstDelivery.id, randomUUID(), 120_000);
      assert.equal(claimed?.status, "sending");
      await updateDelivery(db, workspace!.id, firstDelivery.id, { leaseToken: null, leaseUntil: null, status: "scheduled" });
      const preview = await previewMarketingSequence(db, sequence.id, workspace!.id, 10);
      assert.ok(preview.rows.some((row) => row.enrollmentId === enrollment.id && row.eligible));
      const details = await getMarketingSequence(db, workspace!.id, sequence.id);
      assert.equal((details.metrics.enrollments as { active: number }).active, 1);
      await cancelMarketingEnrollment(db, enrollment.id, actor);
      const cancelled = await getMarketingSequence(db, workspace!.id, sequence.id);
      assert.equal((cancelled.metrics.enrollments as { active: number }).active, 0);
    });

    await suite.test("daily budget is transactional and does not overrun the limit", async () => {
      const day = dayKey(new Date(), active.timezone);
      for (let index = 0; index < 20; index += 1) assert.ok(await reserveBudget(db, { channel: "email", day, limit: 20, timezone: active.timezone, workspaceId: workspace!.id }));
      assert.equal(await reserveBudget(db, { channel: "email", day, limit: 20, timezone: active.timezone, workspaceId: workspace!.id }), null);
      await releaseBudget(db, workspace!.id, "email", day, active.timezone);
      assert.ok(await reserveBudget(db, { channel: "email", day, limit: 20, timezone: active.timezone, workspaceId: workspace!.id }));
      await consumeBudget(db, workspace!.id, "email", day, active.timezone);
      assert.equal(await reserveBudget(db, { channel: "email", day, limit: 20, timezone: active.timezone, workspaceId: workspace!.id }), null);
    });
    await suite.test("ERP paid invoice stops the sequence", async () => {
      const buyer = await leadWithEmail("paid@example.test");
      const [customer] = await db.insert(erpCustomers).values({ workspaceId: workspace!.id, displayName: "Paid customer", crmContactId: buyer.contact.id, primaryEmail: buyer.contact.primaryEmail }).returning();
      await db.insert(erpInvoices).values({ workspaceId: workspace!.id, customerId: customer!.id, customerName: "Paid customer", number: `INV-${randomUUID()}`, status: "paid", paidAt: new Date(), total: "100.00", subtotal: "100.00", amountPaid: "100.00", balanceDue: "0.00" });
      const preview = await importMarketingEnrollments(db, sequence.id, { dryRun: true, enteredAt: new Date(Date.now() - 61 * 86_400_000).toISOString(), leadIds: [buyer.lead.id] }, actor);
      assert.equal(preview.results[0]?.eligible, false);
      assert.equal(preview.results[0]?.reason, "purchased");
    });
    await suite.test("stage bulk move previews and enrolls cards in the destination-compatible sequence", async () => {
      const candidate = await leadWithEmail("bulk@example.test", { pipelineId: bulkSourcePipeline!.id, stageId: bulkSourceStage!.id });
      const enteredAt = new Date(Date.now() - 61 * 86_400_000);
      await db.update(leads).set({ stageEnteredAt: enteredAt }).where(eq(leads.id, candidate.lead.id));
      const input = { limit: 200, sourcePipelineId: bulkSourcePipeline!.id, sourceStageId: bulkSourceStage!.id, targetPipelineId: destinationPipeline!.id, targetStageId: destinationStage!.id };
      const preview = await moveStageLeadsIntoSequence(db, bulkSequence.id, { ...input, dryRun: true }, actor);
      assert.ok(preview.candidates?.some((row) => row.leadId === candidate.lead.id));
      const result = await moveStageLeadsIntoSequence(db, bulkSequence.id, { ...input, dryRun: false }, actor);
      assert.equal(result.moved, 1);
      assert.equal(result.enrolled, 1);
      const [moved] = await db.select().from(leads).where(eq(leads.id, candidate.lead.id));
      assert.equal(moved?.pipelineId, destinationPipeline!.id);
      assert.equal(moved?.stageId, destinationStage!.id);
    });
    await suite.test("generic import supports dry-run and administrative delivery retry", async () => {
      const candidate = await leadWithEmail("import@example.test");
      const enteredAt = new Date(Date.now() - 61 * 86_400_000).toISOString();
      const preview = await importMarketingEnrollments(db, sequence.id, { dryRun: true, enteredAt, leadIds: [candidate.lead.id] }, actor);
      assert.equal(preview.results[0]?.eligible, true);
      const imported = await importMarketingEnrollments(db, sequence.id, { dryRun: false, enteredAt, leadIds: [candidate.lead.id] }, actor);
      const enrollmentId = imported.results[0]?.enrollmentId;
      assert.ok(enrollmentId);
      const due = await listDueDeliveries(db, 50);
      const delivery = due.find((row) => row.enrollmentId === enrollmentId);
      assert.ok(delivery);
      await updateDelivery(db, workspace!.id, delivery.id, { errorCode: "synthetic_failure", status: "failed" });
      await updateEnrollment(db, workspace!.id, enrollmentId, { exitReason: "failed", state: "cancelled" });
      const retried = await retryMarketingDelivery(db, delivery.id, actor);
      assert.equal(retried?.status, "scheduled");
    });
    await suite.test("phone-only contacts and suppressed addresses are rejected", async () => {
      const phoneOnly = await leadWithEmail(null);
      await assert.rejects(() => enrollLeadInSequence(db, sequence.id, { leadId: phoneOnly.lead.id }, actor), (error: unknown) => error instanceof Error && error.message === "sequence_contact_email_required");
      const suppressed = await leadWithEmail("suppressed@example.test");
      await createMarketingSuppression(db, { address: "suppressed@example.test", channel: "email", reason: "dnc" }, actor);
      await assert.rejects(() => enrollLeadInSequence(db, sequence.id, { leadId: suppressed.lead.id }, actor), (error: unknown) => error instanceof Error && error.message === "sequence_contact_suppressed");
    });
  } finally {
    await pool.end();
  }
});
