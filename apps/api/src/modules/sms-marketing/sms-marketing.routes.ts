import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { archiveSmsCampaign, archiveSmsTemplate, cancelSmsCampaign, createSmsCampaign, createSmsTemplate, estimateSmsCampaignRecipients, getSmsCampaign, getSmsCampaignAnalytics, getSmsMarketingOverview, listSmsCampaigns, listSmsSuppressions, listSmsTemplates, processSmsJobs, retrySmsCampaignFailures, sendSmsCampaign, sendSmsCampaignTest, trackSmsClick, updateSmsCampaign, updateSmsTemplate } from "./sms-marketing.service.js";
import { createSmsCampaignSchema, createSmsTemplateSchema, retrySmsFailuresSchema, runSmsJobsSchema, smsCampaignEstimateSchema, smsCampaignTestSchema, smsOverviewQuerySchema, smsSuppressionsQuerySchema, updateSmsCampaignSchema, updateSmsTemplateSchema } from "./sms-marketing.validators.js";

export function registerSmsMarketingRoutes(router: Router): void {
  router.add("GET", "/sms/track/click/:id", async (context) => {
    const url = context.url.searchParams.get("url") ?? "https://scalyns.com";
    await trackSmsClick(context.db, context.params.id!);
    context.response.writeHead(302, { location: url });
    context.response.end();
  });

  router.add("GET", "/sms/templates", async (context) => {
    await requirePermission(context, "sms.templates.read.workspace");
    return { templates: await listSmsTemplates(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/sms/templates", async (context) => {
    await requirePermission(context, "sms.templates.manage.workspace");
    const input = createSmsTemplateSchema.parse(await readJson(context.request));
    return { template: await createSmsTemplate(context.db, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/sms/templates/:id", async (context) => {
    await requirePermission(context, "sms.templates.manage.workspace");
    const input = updateSmsTemplateSchema.parse(await readJson(context.request));
    return { template: await updateSmsTemplate(context.db, context.params.id!, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/sms/templates/:id", async (context) => {
    await requirePermission(context, "sms.templates.manage.workspace");
    await archiveSmsTemplate(context.db, context.params.id!, { workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("GET", "/sms/campaigns", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    return { campaigns: await listSmsCampaigns(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/sms/reports/overview", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    const query = smsOverviewQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    return await getSmsMarketingOverview(context.db, context.workspace!.id, { from, to });
  });

  router.add("GET", "/sms/marketing/suppressions", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    const query = smsSuppressionsQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    return await listSmsSuppressions(context.db, context.workspace!.id, query);
  });

  router.add("POST", "/sms/campaigns", async (context) => {
    await requirePermission(context, "sms.campaigns.manage.workspace");
    const input = createSmsCampaignSchema.parse(await readJson(context.request));
    return { campaign: await createSmsCampaign(context.db, input, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/sms/campaigns/estimate", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    const input = smsCampaignEstimateSchema.parse(await readJson(context.request));
    return await estimateSmsCampaignRecipients(context.db, input, { workspaceId: context.workspace!.id });
  });

  router.add("GET", "/sms/campaigns/:id", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    return await getSmsCampaign(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("GET", "/sms/campaigns/:id/analytics", async (context) => {
    await requirePermission(context, "sms.campaigns.read.workspace");
    return await getSmsCampaignAnalytics(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("PATCH", "/sms/campaigns/:id", async (context) => {
    await requirePermission(context, "sms.campaigns.manage.workspace");
    const input = updateSmsCampaignSchema.parse(await readJson(context.request));
    return { campaign: await updateSmsCampaign(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/sms/campaigns/:id", async (context) => {
    await requirePermission(context, "sms.campaigns.manage.workspace");
    await archiveSmsCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/sms/campaigns/:id/test", async (context) => {
    await requirePermission(context, "sms.campaigns.send.workspace");
    const input = smsCampaignTestSchema.parse(await readJson(context.request));
    return await sendSmsCampaignTest(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/sms/campaigns/:id/send", async (context) => {
    await requirePermission(context, "sms.campaigns.send.workspace");
    return await sendSmsCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context));
  });

  router.add("POST", "/sms/campaigns/:id/retry-failed", async (context) => {
    await requirePermission(context, "sms.campaigns.send.workspace");
    const input = retrySmsFailuresSchema.parse(await readJson(context.request));
    return await retrySmsCampaignFailures(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context));
  });

  router.add("POST", "/sms/campaigns/:id/cancel", async (context) => {
    await requirePermission(context, "sms.campaigns.send.workspace");
    return await cancelSmsCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/sms/jobs/run", async (context) => {
    await requirePermission(context, "sms.campaigns.send.workspace");
    const input = runSmsJobsSchema.parse(await readJson(context.request));
    return await processSmsJobs(context.db, { limit: input.limit, secretsEncryptionKey: context.env.secretsEncryptionKey, workspaceId: context.workspace!.id });
  });
}

function baseUrl(context: { request: { headers: { host?: string; [key: string]: string | string[] | undefined } } }) {
  const proto = context.request.headers["x-forwarded-proto"]?.toString() ?? "http";
  const host = context.request.headers.host ?? "localhost:4000";
  return `${proto}://${host}/api`;
}
