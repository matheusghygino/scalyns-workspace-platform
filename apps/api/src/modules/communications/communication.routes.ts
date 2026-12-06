import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, readRawBody, type Router } from "../../shared/http/router.js";
import { getCommunicationConversation, linkCommunicationLead, listCommunicationChannels, listCommunicationConversations, sendSms, syncQuoCommunications, testQuoConnector } from "./communication.service.js";
import { z } from "zod";
import { listConversationsQuerySchema, sendSmsSchema, syncCommunicationsSchema } from "./communication.validators.js";
import { and, eq, isNull } from "drizzle-orm";
import { connectorConfigs } from "@scalyns/db";
import { forbidden } from "../../shared/http/errors.js";
import { readQuoWebhookKey } from "../connectors/connector.service.js";
import { enqueueIntegrationWebhookSync } from "../integrations/integration.queue.js";
import { recordReconciliationEvent } from "../reconciliation/reconciliation.events.js";
import { ensureReconciliationConfig } from "../reconciliation/reconciliation.service.js";
import { verifyQuoWebhookSignature } from "./quo-client.js";

export function registerCommunicationRoutes(router: Router): void {
  router.add("POST", "/connectors/quo/webhooks", async (context) => {
    const rawBody = await readRawBody(context.request, context.env.maxJsonBodyBytes);
    const webhookId = context.request.headers["webhook-id"]?.toString();
    const timestamp = context.request.headers["webhook-timestamp"]?.toString();
    const signature = context.request.headers["webhook-signature"]?.toString();
    const configs = await context.db.select().from(connectorConfigs).where(and(
      eq(connectorConfigs.connectorKey, "quo"),
      eq(connectorConfigs.enabled, true),
      eq(connectorConfigs.status, "connected"),
      isNull(connectorConfigs.pausedAt),
      isNull(connectorConfigs.disconnectedAt),
    ));
    const config = configs.find((candidate) => {
      const quo = objectValue(candidate.config.quo);
      const key = readQuoWebhookKey(candidate.config, context.env.secretsEncryptionKey);
      return quo.webhooksEnabled === true && verifyQuoWebhookSignature({ rawBody, webhookId, timestamp, signature, secret: key });
    });
    if (!config || !webhookId) throw forbidden("quo_webhook_signature_invalid");
    const payload = JSON.parse(rawBody) as Record<string, unknown>;
    const eventType = stringValue(payload.type) ?? stringValue(payload.eventType) ?? "unknown";
    const data = objectValue(payload.data);
    const externalEntityId = stringValue(data.conversationId) ?? stringValue(data.id) ?? stringValue(payload.id) ?? null;
    await ensureReconciliationConfig(context.db, config.workspaceId);
    const receipt = await recordReconciliationEvent(context.db, {
      workspaceId: config.workspaceId,
      connectorConfigId: config.id,
      provider: "quo",
      externalEventId: `quo:webhook:${webhookId}`,
      eventType: "quo.webhook_received",
      entityType: "webhook",
      externalEntityId,
      sourceVersion: eventType,
      occurredAt: new Date(Number(timestamp) * 1000),
      payload: { webhookId, eventType, externalEntityId },
    });
    const queued = await enqueueIntegrationWebhookSync(context.db, { connectionId: config.id, deliveryId: webhookId, provider: "quo" });
    return { ok: true, duplicate: receipt.duplicate || queued.duplicate, queued: !queued.coalesced, jobId: queued.job.id };
  });

  router.add("GET", "/communications/channels", async (context) => {
    await requireWorkspace(context);
    return { channels: await listCommunicationChannels(context.db, { workspaceId: context.workspace!.id }) };
  });

  router.add("GET", "/communications/conversations", async (context) => {
    await requireWorkspace(context);
    const query = listConversationsQuerySchema.parse(Object.fromEntries(context.url.searchParams.entries()));
    return await listCommunicationConversations(context.db, query, { workspaceId: context.workspace!.id });
  });

  router.add("GET", "/communications/conversations/:id", async (context) => {
    await requireWorkspace(context);
    return await getCommunicationConversation(context.db, context.params.id!, { workspaceId: context.workspace!.id });
  });

  router.add("PATCH", "/communications/conversations/:id/lead", async (context) => {
    await requireWorkspace(context);
    const input = z.object({ leadId: z.string().uuid(), expectedLeadId: z.string().uuid().nullable() }).strict().parse(await readJson(context.request));
    return linkCommunicationLead(context.db, z.string().uuid().parse(context.params.id), input, { workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
  });

  router.add("POST", "/communications/sync/quo", async (context) => {
    await requirePermission(context, "analytics.manage_datasets");
    const input = syncCommunicationsSchema.parse(await readJson(context.request));
    return await syncQuoCommunications(context.db, input, { logger: context.logger, correlationId: String(context.response.getHeader("x-request-id")), membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id });
  });

  router.add("POST", "/communications/messages/send-sms", async (context) => {
    await requirePermission(context, "email.messages.send.self");
    const input = sendSmsSchema.parse(await readJson(context.request));
    return { message: await sendSms(context.db, input, { logger: context.logger, correlationId: String(context.response.getHeader("x-request-id")), membershipId: context.workspace!.membership.id, secretsEncryptionKey: context.env.secretsEncryptionKey, userId: context.auth!.user.id, workspaceId: context.workspace!.id }) };
  });

  router.add("POST", "/connectors/quo/configs/:id/test", async (context) => {
    await requirePermission(context, "integrations.manage.workspace");
    return await testQuoConnector(context.db, context.params.id!, { logger: context.logger, correlationId: String(context.response.getHeader("x-request-id")), secretsEncryptionKey: context.env.secretsEncryptionKey, workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
  });
}

function objectValue(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringValue(value: unknown): string | undefined { return typeof value === "string" && value.trim() ? value : undefined; }
