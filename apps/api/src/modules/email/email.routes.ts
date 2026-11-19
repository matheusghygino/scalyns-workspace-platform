import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { badRequest, notFound, payloadTooLarge } from "../../shared/http/errors.js";
import { archiveCampaign, archiveEmailAccount, archiveTemplate, cancelCampaign, createCampaign, createEmailAccount, createScalynsPostalMarketingAccount, createTemplate, estimateCampaignRecipients, getCampaign, getCampaignAnalytics, getMarketingOverview, getThread, listCampaigns, listEmailAccounts, listSuppressions, listTemplates, listThreads, previewCampaign, processEmailJobs, processPostalWebhook, resendUnopened, scalynsPostalMarketingConfig, sendCampaign, sendCampaignTest, sendDirectEmail, syncEmailAccount, testEmailAccount, trackClick, trackOpen, unsubscribeRecipient, updateCampaign, updateEmailAccount, updateMessageReadState, updateTemplate } from "./email.service.js";
import { campaignEstimateSchema, campaignPreviewSchema, campaignTestSchema, createCampaignSchema, createEmailAccountSchema, createScalynsPostalAccountSchema, createTemplateSchema, listThreadsQuerySchema, marketingOverviewQuerySchema, runJobsSchema, sendEmailSchema, suppressionsQuerySchema, syncAccountSchema, updateCampaignSchema, updateEmailAccountSchema, updateMessageReadSchema, updateTemplateSchema } from "./email.validators.js";
import { handleMarketingPostalEvent } from "../marketing-sequences/marketing-sequence.service.js";

export function registerEmailRoutes(router: Router): void {
  router.add("POST", "/email/webhooks/postal", async (context) => {
    if (!context.env.postalWebhookToken) throw badRequest("postal_webhook_not_configured");
    const token = context.url.searchParams.get("token") ?? context.request.headers["x-postal-webhook-token"]?.toString();
    if (token !== context.env.postalWebhookToken) throw badRequest("invalid_postal_webhook_token");
    const payload = await readJson(context.request) as Record<string, unknown>;
    const sequenceResult = await handleMarketingPostalEvent(context.db, payload);
    if (sequenceResult.matched) return sequenceResult;
    return await processPostalWebhook(context.db, payload);
  });

  router.add("GET", "/email/marketing/postal-config", async (context) => {
    await requireWorkspace(context);
    const config = scalynsPostalMarketingConfig(context.env);
    return { limits: { maxRecipientsPerCampaign: context.env.emailMarketingMaxRecipients }, postal: { defaultDomain: config.defaultDomain, enabled: config.enabled, smtpHost: config.smtpHost, smtpPort: config.smtpPort, smtpSecure: config.smtpSecure, smtpUsername: config.smtpUsername } };
  });

  router.add("POST", "/email/accounts/scalyns-postal", async (context) => {
    await requirePermission(context, "email.accounts.manage.workspace");
    const input = createScalynsPostalAccountSchema.parse(await readJson(context.request));
    return { account: await createScalynsPostalMarketingAccount(context.db, input, context.env, { membershipId: context.workspace!.membership.id, permissions: context.workspace!.permissions, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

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

  router.add("POST", "/email/assets", async (context) => {
    await requirePermission(context, "email.templates.manage.workspace");
    return await uploadEmailAsset(context);
  });

  router.add("GET", "/email/assets/:file", async (context) => {
    await serveEmailAsset(context);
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

  router.add("GET", "/email/reports/overview", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    const query = marketingOverviewQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    return await getMarketingOverview(context.db, context.workspace!.id, { from, to });
  });

  router.add("GET", "/email/marketing/suppressions", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    const query = suppressionsQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    return await listSuppressions(context.db, context.workspace!.id, query);
  });

  router.add("POST", "/email/campaigns", async (context) => {
    await requirePermission(context, "email.campaigns.manage.workspace");
    const input = createCampaignSchema.parse(await readJson(context.request));
    return { campaign: await createCampaign(context.db, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/email/campaigns/estimate", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    const input = campaignEstimateSchema.parse(await readJson(context.request));
    return await estimateCampaignRecipients(context.db, input, { workspaceId: context.workspace!.id });
  });

  router.add("GET", "/email/campaigns/:id", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    return await getCampaign(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("GET", "/email/campaigns/:id/analytics", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    return await getCampaignAnalytics(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("POST", "/email/campaigns/:id/preview", async (context) => {
    await requirePermission(context, "email.campaigns.read.workspace");
    const input = campaignPreviewSchema.parse(await readJson(context.request));
    return await previewCampaign(context.db, context.params.id!, input, { workspaceId: context.workspace!.id }, baseUrl(context));
  });

  router.add("POST", "/email/campaigns/:id/test", async (context) => {
    await requirePermission(context, "email.campaigns.send.workspace");
    const input = campaignTestSchema.parse(await readJson(context.request));
    return await sendCampaignTest(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context));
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
    return await sendCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id }, baseUrl(context), context.env.emailMarketingMaxRecipients);
  });

  router.add("POST", "/email/campaigns/:id/cancel", async (context) => {
    await requirePermission(context, "email.campaigns.send.workspace");
    return await cancelCampaign(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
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
  return `${proto}://${host}/api`;
}

async function uploadEmailAsset(context: { env: { emailAssetDir: string }; request: NodeJS.ReadableStream & { headers: { host?: string; [key: string]: string | string[] | undefined } }; url: URL }) {
  const contentType = context.request.headers["content-type"]?.toString() ?? "";
  const boundary = contentType.match(/boundary=(.+)$/)?.[1];
  if (!boundary) throw badRequest("multipart_boundary_required");
  const body = await readBodyBuffer(context.request, 8_000_000);
  const file = parseMultipartFile(body, boundary);
  if (!file) throw badRequest("image_file_required");
  const allowed = new Map([["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/gif", ".gif"], ["image/webp", ".webp"]]);
  const extension = allowed.get(file.contentType) ?? extname(file.filename).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".gif", ".webp"].includes(extension)) throw badRequest("unsupported_image_type");
  await mkdir(context.env.emailAssetDir, { recursive: true });
  const fileName = `${randomUUID()}${extension === ".jpeg" ? ".jpg" : extension}`;
  await writeFile(join(context.env.emailAssetDir, fileName), file.data);
  return { url: `${baseOrigin(context)}/api/email/assets/${fileName}` };
}

async function serveEmailAsset(context: { env: { emailAssetDir: string }; params: { file?: string }; response: { end(data?: string | Buffer): void; writeHead(statusCode: number, headers?: Record<string, string>): void } }) {
  const fileName = context.params.file ?? "";
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|gif|webp)$/i.test(fileName)) throw notFound("email_asset_not_found");
  try {
    const data = await readFile(join(context.env.emailAssetDir, fileName));
    context.response.writeHead(200, { "cache-control": "public, max-age=31536000, immutable", "content-type": contentTypeFor(fileName) });
    context.response.end(data);
  } catch {
    throw notFound("email_asset_not_found");
  }
}

async function readBodyBuffer(request: NodeJS.ReadableStream, maxBytes: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as unknown as Uint8Array);
    size += buffer.byteLength;
    if (size > maxBytes) throw payloadTooLarge();
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function parseMultipartFile(body: Buffer, boundary: string) {
  const delimiter = `--${boundary}`;
  const raw = body.toString("binary");
  for (const part of raw.split(delimiter)) {
    if (!part.includes("Content-Disposition") || !part.includes("filename=")) continue;
    const [rawHeaders = "", ...rest] = part.split("\r\n\r\n");
    const content = rest.join("\r\n\r\n").replace(/\r\n--$/, "").replace(/\r\n$/, "");
    const filename = rawHeaders.match(/filename="([^"]+)"/)?.[1] ?? "image";
    const contentType = rawHeaders.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() ?? "application/octet-stream";
    return { contentType, data: Buffer.from(content, "binary"), filename };
  }
  return null;
}

function baseOrigin(context: { request: { headers: { host?: string; [key: string]: string | string[] | undefined } } }) {
  const proto = context.request.headers["x-forwarded-proto"]?.toString() ?? "http";
  const host = context.request.headers.host ?? "localhost:4000";
  return `${proto}://${host}`;
}

function contentTypeFor(fileName: string) {
  const ext = extname(fileName).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  return "application/octet-stream";
}
