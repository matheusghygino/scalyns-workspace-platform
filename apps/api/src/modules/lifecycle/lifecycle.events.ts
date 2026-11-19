import { communicationCalls, communicationConversations, communicationMessages, contacts, crmServices, jobberCrmLinks, type db } from "@scalyns/db";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { ServiceEvent } from "./lifecycle.model.js";

/** Derive generic service/contact events for a contact from Jobber operations and Quo communications. */
export async function collectContactServiceEvents(database: typeof db, workspaceId: string, contactId: string): Promise<ServiceEvent[]> {
  const [contact] = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId), isNull(contacts.archivedAt))).limit(1);
  if (!contact) return [];

  const events: ServiceEvent[] = [];
  const services = await database.select().from(crmServices).where(and(eq(crmServices.workspaceId, workspaceId), eq(crmServices.contactId, contactId)));
  for (const service of services) {
    if (service.status === "completed") {
      const at = service.occurredAt ?? (service.scheduledAt && service.scheduledAt.getTime() <= Date.now() ? service.scheduledAt : service.completedAt);
      if (at) events.push({ occurredAt: at, kind: "completed", provider: service.provider, countAsService: service.countsAsService, amount: service.valueAmount === null ? undefined : Number(service.valueAmount), currency: service.valueCurrency ?? undefined, recurring: String(service.metadata.jobType ?? "").toLowerCase() === "recurring" });
    } else if (service.status === "scheduled" && service.countsAsService && service.scheduledAt) events.push({ occurredAt: service.scheduledAt, kind: "scheduled", provider: service.provider });
  }

  // Quo communications count as contact events, never as completed services.
  const conversations = await database.select({ id: communicationConversations.id }).from(communicationConversations).where(and(eq(communicationConversations.workspaceId, workspaceId), eq(communicationConversations.contactId, contactId), isNull(communicationConversations.archivedAt)));
  const conversationIds = conversations.map((row) => row.id);
  if (conversationIds.length) {
    const messages = await database.select().from(communicationMessages).where(and(eq(communicationMessages.workspaceId, workspaceId), inArray(communicationMessages.conversationId, conversationIds)));
    const calls = await database.select().from(communicationCalls).where(and(eq(communicationCalls.workspaceId, workspaceId), inArray(communicationCalls.conversationId, conversationIds)));
    for (const message of messages) { const at = message.sentAt ?? message.receivedAt ?? message.createdAt; events.push({ occurredAt: at, kind: "contact", provider: "quo" }); }
    for (const call of calls) { const at = call.startedAt ?? call.createdAt; events.push({ occurredAt: at, kind: "contact", provider: "quo" }); }
  }

  return events;
}

/** All contact ids that carry integration evidence (Jobber client link or Quo conversation binding). */
export async function integrationLinkedContactIds(database: typeof db, workspaceId: string): Promise<string[]> {
  const ids = new Set<string>();
  const links = await database.select({ crmId: jobberCrmLinks.crmId }).from(jobberCrmLinks).where(and(eq(jobberCrmLinks.workspaceId, workspaceId), eq(jobberCrmLinks.crmEntity, "contact")));
  for (const link of links) ids.add(link.crmId);
  const rows = await database.select().from(contacts).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)));
  for (const row of rows) if (typeof row.customFields.jobberClientId === "string") ids.add(row.id);
  const services = await database.select({ contactId: crmServices.contactId }).from(crmServices).where(eq(crmServices.workspaceId, workspaceId));
  for (const row of services) if (row.contactId) ids.add(row.contactId);
  const conversations = await database.select({ contactId: communicationConversations.contactId }).from(communicationConversations).where(and(eq(communicationConversations.workspaceId, workspaceId), isNull(communicationConversations.archivedAt), eq(communicationConversations.provider, "quo")));
  for (const row of conversations) if (row.contactId) ids.add(row.contactId);
  return [...ids];
}
