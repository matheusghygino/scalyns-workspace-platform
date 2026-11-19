import { requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { getCommunicationConversation, linkCommunicationLead, listCommunicationChannels, listCommunicationConversations, sendSms, syncQuoCommunications, testQuoConnector } from "./communication.service.js";
import { z } from "zod";
import { listConversationsQuerySchema, sendSmsSchema, syncCommunicationsSchema } from "./communication.validators.js";

export function registerCommunicationRoutes(router: Router): void {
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
