import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { archiveCampaign, archiveEmailAccount, archiveTemplate, createCampaign, createEmailAccount, createTemplate, getCampaign, getThread, listCampaigns, listEmailAccounts, listTemplates, listThreads, processEmailJobs, resendUnopened, sendCampaign, sendDirectEmail, syncEmailAccount, testEmailAccount, trackClick, trackOpen, unsubscribeRecipient, updateCampaign, updateEmailAccount, updateMessageReadState, updateTemplate } from "./email.service.js";
import { createCampaignSchema, createEmailAccountSchema, createTemplateSchema, listThreadsQuerySchema, runJobsSchema, sendEmailSchema, syncAccountSchema, updateCampaignSchema, updateEmailAccountSchema, updateMessageReadSchema, updateTemplateSchema } from "./email.validators.js";

export function registerEmailRoutes(router: Router): void {
  router.add("GET", "/email/accounts", async (context) => {
    await requireWorkspace(context);
    return { accounts: await listEmailAccounts(context.db, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/email/accounts", async (context) => {
    await requireWorkspace(context);
    const input = createEmailAccountSchema.parse(await readJson(context.request));
    return { account: await createEmailAccount(context.db, input, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/email/accounts/:id", async (context) => {
    await requireWorkspace(context);
    const input = updateEmailAccountSchema.parse(await readJson(context.request));
    return { account: await updateEmailAccount(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/email/accounts/:id", async (context) => {
    await requireWorkspace(context);
    await archiveEmailAccount(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/email/accounts/:id/test", async (context) => {
    await requireWorkspace(context);
    return { account: await testEmailAccount(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/email/accounts/:id/sync", async (context) => {
    await requireWorkspace(context);
    const input = syncAccountSchema.parse(await readJson(context.request));
    return await syncEmailAccount(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/email/threads", async (context) => {
    await requireWorkspace(context);
    const query = listThreadsQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    return { threads: await listThreads(context.db, { accountId: query.accountId, folder: query.folder, membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/email/threads/:id", async (context) => {
    await requireWorkspace(context);
    return await getThread(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/email/messages/send", async (context) => {
    await requirePermission(context, "email.messages.send.self");
    const input = sendEmailSchema.parse(await readJson(context.request));
    return { message: await sendDirectEmail(context.db, input, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/email/messages/:id/read", async (context) => {
    await requireWorkspace(context);
    const input = updateMessageReadSchema.parse(await readJson(context.request));
    return { message: await updateMessageReadState(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/email/templates", async (context) => {
    await requirePermission(context, "email.templates.read.workspace");
    return { templates: await listTemplates(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/email/templates", async (context) => {
    await requirePermission(context, "email.templates.manage.workspace");
    const input = createTemplateSchema.parse(await readJson(context.request));
    return { template: await createTemplate(context.db, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("PATCH", "/email/templates/:id", async (context) => {
    await requirePermission(context, "email.templates.manage.workspace");
    const input = updateTemplateSchema.parse(await readJson(context.request));
    return { template: await updateTemplate(context.db, context.params.id!, input, { workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/email/templates/:id", async (context) => {
    await requirePermission(context, "email.templates.manage.workspace");
    await archiveTemplate(context.db, context.params.id!, { workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("GET", "/email/campaigns", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    return { campaigns: await listCampaigns(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/email/campaigns", async (context) => {
    await requirePermission(context, "email.campaigns.manage.workspace");
    const input = createCampaignSchema.parse(await readJson(context.request));
    return { campaign: await createCampaign(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/email/campaigns/:id", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    return await getCampaign(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("PATCH", "/email/campaigns/:id", async (context) => {
    await requirePermission(context, "email.campaigns.manage.workspace");
    const input = updateCampaignSchema.parse(await readJson(context.request));
    return { campaign: await updateCampaign(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("DELETE", "/email/campaigns/:id", async (context) => {
    await requirePermission(context, "email.campaigns.manage.workspace");
    await archiveCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
    return { ok: true };
  });

  router.add("POST", "/email/campaigns/:id/send", async (context) => {
    await requirePermission(context, "email.campaigns.send.workspace");
    return await sendCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context));
  });

  router.add("POST", "/email/campaigns/:id/resend-unopened", async (context) => {
    await requirePermission(context, "email.campaigns.send.workspace");
    return await resendUnopened(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context));
  });

  router.add("POST", "/email/jobs/run", async (context) => {
    await requirePermission(context, "email.campaigns.send.workspace");
    const input = runJobsSchema.parse(await readJson(context.request));
    return await processEmailJobs(context.db, { limit: input.limit, workspaceId: context.workspace!.id });
  });

  router.add("GET", "/email/track/open/:id", async (context) => {
    await trackOpen(context.db, context.params.id!);
    context.response.writeHead(200, { "cache-control": "no-store", "content-type": "image/gif" });
    context.response.end(Buffer.from("R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64"));
  });

  router.add("GET", "/email/track/click/:id", async (context) => {
    const url = context.url.searchParams.get("url") ?? "http://localhost:3001";
    await trackClick(context.db, context.params.id!, url);
    context.response.writeHead(302, { location: url });
    context.response.end();
  });

  router.add("GET", "/email/unsubscribe/:id", async (context) => {
    await unsubscribeRecipient(context.db, context.params.id!);
    context.response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    context.response.end("<html><body><h1>Unsubscribed</h1><p>You will no longer receive marketing emails from this workspace.</p></body></html>");
  });
}

function baseUrl(context: { request: { headers: { host?: string; [key: string]: string | string[] | undefined } } }) {
  const proto = context.request.headers["x-forwarded-proto"]?.toString() ?? "http";
  const host = context.request.headers.host ?? "localhost:4000";
  return `${proto}://${host}`;
}
