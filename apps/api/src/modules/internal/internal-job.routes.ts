import { timingSafeEqual } from "node:crypto";

import { unauthorized } from "../../shared/http/errors.js";
import type { Router } from "../../shared/http/router.js";
import { syncDueJobberConnectors } from "../connectors/connector.sync.js";
import { runCalendarJobs, type CalendarRunnerEnv } from "../calendar/calendar.runner.js";
import { cleanupDemoSessions } from "../demo/demo.service.js";
import { runEmailQueue } from "../email/email.service.js";
import { runSmsQueue } from "../sms-marketing/sms-marketing.service.js";
import { runIntegrationJobs, scheduleIntegrationSyncs } from "../integrations/integration.runner.js";
import { runAutomationJobs } from "../automations/automation.engine.js";
import { reconcileDueLifecycle } from "../lifecycle/lifecycle.service.js";
import { processMarketingSequenceQueue } from "../marketing-sequences/marketing-sequence.service.js";

export function registerInternalJobRoutes(router: Router): void {
  router.add("POST", "/internal/jobs/email-queue", async (context) => {
    requireInternalToken(context);
    const base = (context.env.publicAppUrl ?? context.env.crmPublicUrl ?? "http://localhost:3001").replace(/\/$/, "");
    return runEmailQueue(context.db, {
      baseUrl: `${base}/api`,
      limit: 50,
      maxRecipients: context.env.emailMarketingMaxRecipients,
    });
  });

  router.add("POST", "/internal/jobs/sms-queue", async (context) => {
    requireInternalToken(context);
    const base = (context.env.publicAppUrl ?? context.env.crmPublicUrl ?? "http://localhost:3001").replace(/\/$/, "");
    return runSmsQueue(context.db, {
      baseUrl: `${base}/api`,
      limit: 50,
      secretsEncryptionKey: context.env.secretsEncryptionKey,
    });
  });

  router.add("POST", "/internal/jobs/jobber-sync", async (context) => {
    requireInternalToken(context);
    if (context.env.integrationRuntimeEnabled) return scheduleIntegrationSyncs(context.db, { batchSize: context.env.jobberSyncBatchSize, intervalMinutes: context.env.jobberSyncIntervalMinutes }, context.env);
    return syncDueJobberConnectors(context.db, {
      jobberClientId: context.env.jobberClientId,
      jobberClientSecret: context.env.jobberClientSecret,
      secretsEncryptionKey: context.env.secretsEncryptionKey,
    }, {
      batchSize: context.env.jobberSyncBatchSize,
      intervalMinutes: context.env.jobberSyncIntervalMinutes,
    });
  });

  router.add("POST", "/internal/jobs/integration-queue", async (context) => {
    requireInternalToken(context);
    return runIntegrationJobs(context.db, context.env, context.logger);
  });

  router.add("POST", "/internal/jobs/automation-queue", async (context) => {
    requireInternalToken(context);
    return runAutomationJobs(context.db, context.env, context.logger);
  });

  router.add("POST", "/internal/jobs/lifecycle-reconcile", async (context) => {
    requireInternalToken(context);
    return reconcileDueLifecycle(context.db, { batchSize: 3 });
  });

  router.add("POST", "/internal/jobs/marketing-sequence-queue", async (context) => {
    requireInternalToken(context);
    if (!context.env.marketingSequencesEnabled) return { processed: 0, sent: 0, failed: 0, deferred: 0, cancelled: 0 };
    const base = (context.env.publicAppUrl ?? context.env.crmPublicUrl ?? "http://localhost:3001").replace(/\/$/, "");
    return processMarketingSequenceQueue(context.db, { baseUrl: `${base}/api`, limit: 50 });
  });

  router.add("POST", "/internal/jobs/calendar-sync", async (context) => {
    requireInternalToken(context);
    return { processed: await runCalendarJobs(context.db, context.env as CalendarRunnerEnv, context.logger) };
  });

  router.add("POST", "/internal/jobs/demo-cleanup", async (context) => {
    requireInternalToken(context);
    if (!context.env.demoMode) return { removedWorkspaces: 0 };
    return cleanupDemoSessions(context.db, { privateFileDir: context.env.privateFileDir });
  });
}

function requireInternalToken(context: Parameters<Parameters<Router["add"]>[2]>[0]) {
  const token = context.request.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
  if (!context.env.internalJobToken || !safeEqual(token, context.env.internalJobToken)) throw unauthorized("invalid_internal_job_token");
}

function safeEqual(actual: string, expected: string) {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}
