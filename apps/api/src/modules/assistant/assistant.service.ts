import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { assistantActions, assistantConversations, assistantMessages, assistantTurns, connectorConfigs, type db } from "@scalyns/db";
import { assistantTools, assistantToolNames, isAssistantCommandName, isAssistantToolName, type AssistantConnection, type AssistantMessage, type AssistantPendingAction, type AssistantQueryResult, type AssistantToolName } from "@scalyns/api-contracts";
import type { ApiEnv } from "../../shared/env.js";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { resolveResourceAccess } from "../../shared/rbac/resource-access.js";
import { accessibleAssistantScopes } from "../oauth/oauth.grants.js";
import { hasIntegrationGrant } from "../integrations/integration.policy.js";
import { assertAssistantSourceAccess, assistantRateLimit, executeAssistantQuery, resolveAssistantActor, type AssistantActor } from "../assistant-query/assistant-query.service.js";
import { appendGatewayResults, assistantModels, initialGatewayState, runAssistantModel, type AssistantGatewayToolName, type GatewayMessage } from "./assistant.gateway.js";
import { availableAssistantCommandNames } from "./assistant.commands.js";
import { discardPendingAssistantActions, listAssistantActionsForMessages, prepareAssistantAction } from "./assistant-actions.service.js";

type Reference = AssistantQueryResult["sources"][number];
export type AssistantStreamEvent = { type: "status"; text: string } | { type: "delta"; text: string } | { type: "reset" } | { type: "done"; message: AssistantMessage; conversationId: string };
export interface AssistantTurnInput { text: string; connectionId: string; model: string; requestId: string }

export async function assistantContext(database: typeof db, actor: AssistantActor) {
  const access = await resolveAssistantActor(database, actor);
  if (!access.permissions.includes("assistant.use.workspace")) throw forbidden("assistant_permission_denied");
  const resource = await resolveResourceAccess(database, actor.workspaceId, actor.membershipId);
  const scopes = await accessibleAssistantScopes(database, access);
  const fingerprint = createHash("sha256").update(JSON.stringify({ permissions: [...access.permissions].sort(), teams: [...resource.teamIds].sort(), visibility: access.membership.visibilityScope, scopes: [...scopes].sort() })).digest("hex");
  return { access, scopes, fingerprint, actor: { ...actor, scopes } };
}
export async function listAssistantConnections(database: typeof db, actor: AssistantActor): Promise<AssistantConnection[]> {
  const context = await assistantContext(database, actor);
  const connections = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), inArray(connectorConfigs.connectorKey, Object.keys(assistantModels)), eq(connectorConfigs.enabled, true), eq(connectorConfigs.status, "connected"), eq(connectorConfigs.credentialTestRequired, false), isNull(connectorConfigs.pausedAt), isNull(connectorConfigs.disconnectedAt))).limit(20);
  const rows: AssistantConnection[] = [];
  for (const connection of connections) {
    const apps: Array<"crm" | "erp"> = [];
    for (const app of ["crm", "erp"] as const) if (context.access.permissions.includes(`app.access.${app}.workspace`) && await hasIntegrationGrant(database, actor.workspaceId, connection.id, "ai.chat", app)) apps.push(app);
    if (apps.length) rows.push({ id: connection.id, label: connection.label, provider: connection.connectorKey, models: [...assistantModels[connection.connectorKey]!], apps });
  }
  return rows;
}
async function connectionForTurn(database: typeof db, actor: AssistantActor, connectionId: string, model: string) {
  const descriptor = (await listAssistantConnections(database, actor)).find((value) => value.id === connectionId);
  if (!descriptor || !descriptor.models.includes(model)) throw forbidden("assistant_connection_unavailable");
  const [connection] = await database.select().from(connectorConfigs).where(and(eq(connectorConfigs.workspaceId, actor.workspaceId), eq(connectorConfigs.id, connectionId))).limit(1);
  if (!connection) throw forbidden("assistant_connection_unavailable");
  return { connection, apps: descriptor.apps };
}
async function conversation(database: typeof db, actor: AssistantActor, id: string) {
  const [row] = await database.select().from(assistantConversations).where(and(eq(assistantConversations.id, id), eq(assistantConversations.userId, actor.userId), eq(assistantConversations.workspaceId, actor.workspaceId), eq(assistantConversations.membershipId, actor.membershipId))).limit(1);
  if (!row) throw notFound("conversation_not_found");
  return row;
}
function messageDto(row: typeof assistantMessages.$inferSelect, actions: AssistantPendingAction[] = []): AssistantMessage { return { id: row.id, role: row.role as "user" | "assistant", text: row.text, sources: row.sources, actions, createdAt: row.createdAt.toISOString() }; }
async function validateHistory(database: typeof db, actor: AssistantActor, rows: Array<typeof assistantMessages.$inferSelect>) {
  const references = new Map<string, Reference>();
  for (const row of rows) for (const reference of row.sources) references.set(`${reference.app}:${reference.kind}:${reference.id}`, reference);
  if (references.size > 100) throw conflict("assistant_context_limit");
  try { for (const reference of references.values()) await assertAssistantSourceAccess(database, actor, reference); }
  catch { throw conflict("assistant_history_access_changed"); }
}
export async function listAssistantConversations(database: typeof db, actor: AssistantActor) {
  const context = await assistantContext(database, actor);
  const rows = await database.select({ id: assistantConversations.id, title: assistantConversations.title, createdAt: assistantConversations.createdAt, updatedAt: assistantConversations.updatedAt }).from(assistantConversations).where(and(eq(assistantConversations.workspaceId, actor.workspaceId), eq(assistantConversations.userId, actor.userId), eq(assistantConversations.membershipId, actor.membershipId), eq(assistantConversations.authorizationFingerprint, context.fingerprint))).orderBy(desc(assistantConversations.updatedAt)).limit(50);
  // Titles are user-provided, never inferred from private tool data.
  return rows;
}
export async function createAssistantConversation(database: typeof db, actor: AssistantActor, title: string) {
  const context = await assistantContext(database, actor);
  await assistantRateLimit(database, `chat-create:${actor.userId}:${actor.workspaceId}`, 10);
  return (await database.insert(assistantConversations).values({ userId: actor.userId, workspaceId: actor.workspaceId, membershipId: actor.membershipId, title: title.slice(0, 100), authorizationFingerprint: context.fingerprint }).returning({ id: assistantConversations.id, title: assistantConversations.title, createdAt: assistantConversations.createdAt, updatedAt: assistantConversations.updatedAt }))[0]!;
}
export async function getAssistantConversation(database: typeof db, actor: AssistantActor, id: string) {
  const context = await assistantContext(database, actor); const row = await conversation(database, actor, id);
  if (row.authorizationFingerprint !== context.fingerprint) throw conflict("assistant_history_access_changed");
  const messages = await database.select().from(assistantMessages).where(eq(assistantMessages.conversationId, id)).orderBy(asc(assistantMessages.createdAt), asc(assistantMessages.id)).limit(80);
  await validateHistory(database, context.actor, messages);
  const actions = await listAssistantActionsForMessages(database, context.actor, messages.map((message) => message.id));
  return { conversation: { id: row.id, title: row.title, createdAt: row.createdAt, updatedAt: row.updatedAt }, messages: messages.map((message) => messageDto(message, actions.get(message.id) ?? [])) };
}
export async function deleteAssistantConversation(database: typeof db, actor: AssistantActor, id: string) {
  await assistantContext(database, actor); await conversation(database, actor, id);
  await database.delete(assistantConversations).where(and(eq(assistantConversations.id, id), eq(assistantConversations.userId, actor.userId), eq(assistantConversations.workspaceId, actor.workspaceId)));
}

export async function prepareAssistantTurn(database: typeof db, env: ApiEnv, actor: AssistantActor, id: string, input: AssistantTurnInput) {
  const context = await assistantContext(database, actor);
  const selected = await connectionForTurn(database, context.actor, input.connectionId, input.model);
  const turnActor = { ...context.actor, allowedApps: selected.apps };
  const history = await getAssistantConversation(database, turnActor, id);
  if (history.messages.length >= 80) throw conflict("assistant_conversation_limit");
  const [previous] = await database.select().from(assistantTurns).where(eq(assistantTurns.id, input.requestId)).limit(1);
  const inputHash = createHash("sha256").update(JSON.stringify({ text: input.text, connectionId: input.connectionId, model: input.model })).digest("hex");
  if (previous) {
    if (previous.userId !== actor.userId || previous.workspaceId !== actor.workspaceId || previous.conversationId !== id || previous.inputHash !== inputHash) throw conflict("assistant_request_already_used");
    if (previous.state === "completed") {
      const [message] = previous.messageId ? await database.select().from(assistantMessages).where(and(eq(assistantMessages.id, previous.messageId), eq(assistantMessages.conversationId, id))).limit(1) : [];
      if (!message) throw conflict("assistant_request_already_used");
      const actions = await listAssistantActionsForMessages(database, turnActor, [message.id]);
      return async (_signal: AbortSignal, emit: (event: AssistantStreamEvent) => void) => emit({ type: "done", message: messageDto(message, actions.get(message.id) ?? []), conversationId: id });
    }
  }
  await assistantRateLimit(database, `chat-turn:${actor.userId}:${actor.workspaceId}`, 10);
  const lease = randomUUID();
  let retryAttempt = 1;
  await database.transaction(async (tx) => {
    const [locked] = await tx.select().from(assistantConversations).where(eq(assistantConversations.id, id)).for("update");
    if (!locked || locked.userId !== actor.userId || locked.workspaceId !== actor.workspaceId || locked.authorizationFingerprint !== context.fingerprint) throw conflict("assistant_history_access_changed");
    if (locked.leaseUntil && locked.leaseUntil.getTime() > Date.now()) throw conflict("assistant_conversation_busy");
    if (previous && previous.state !== "completed") {
      if (previous.userMessageId) await tx.delete(assistantMessages).where(and(eq(assistantMessages.id, previous.userMessageId), eq(assistantMessages.conversationId, id), eq(assistantMessages.role, "user")));
      await tx.delete(assistantTurns).where(and(eq(assistantTurns.id, input.requestId), inArray(assistantTurns.state, ["failed", "running"])));
      retryAttempt = previous.attempt + 1;
    }
    const [userMessage] = await tx.insert(assistantMessages).values({ conversationId: id, role: "user", text: input.text }).returning({ id: assistantMessages.id });
    const inserted = await tx.insert(assistantTurns).values({ id: input.requestId, conversationId: id, userId: actor.userId, workspaceId: actor.workspaceId, inputHash, attempt: retryAttempt, userMessageId: userMessage?.id }).onConflictDoNothing().returning({ id: assistantTurns.id });
    if (!inserted.length) throw conflict("assistant_request_already_used");
    await tx.update(assistantConversations).set({ leaseToken: lease, leaseUntil: new Date(Date.now() + 65_000), updatedAt: new Date() }).where(eq(assistantConversations.id, id));
  });
  return async (signal: AbortSignal, emit: (event: AssistantStreamEvent) => void) => {
    let completed = false;
    const check = async () => {
      signal.throwIfAborted();
      const current = await assistantContext(database, actor);
      const connection = await connectionForTurn(database, current.actor, input.connectionId, input.model);
      if (current.fingerprint !== context.fingerprint || connection.connection.version !== selected.connection.version || connection.apps.join(",") !== selected.apps.join(",")) throw conflict("assistant_access_changed");
    };
    const actionIds: string[] = [];
    try {
      let priorMessages = history.messages;
      if (previous && previous.state !== "completed") {
        if (previous.userMessageId) priorMessages = priorMessages.filter((message) => message.id !== previous.userMessageId);
        else {
          let unresolved = -1;
          for (let index = priorMessages.length - 1; index >= 0; index -= 1) if (priorMessages[index]!.role === "user" && priorMessages[index]!.text === input.text) { unresolved = index; break; }
          if (unresolved >= 0) priorMessages = priorMessages.filter((_, index) => index !== unresolved);
        }
      }
      const messages: GatewayMessage[] = priorMessages.slice(-20).map((message) => ({ role: message.role, text: message.text }));
      while (messages.length > 1 && JSON.stringify(messages).length > 40_000) messages.shift();
      messages.push({ role: "user", text: input.text });
      const state = initialGatewayState(selected.connection.connectorKey, messages);
      const names: AssistantGatewayToolName[] = [
        ...assistantToolNames.filter((name) => {
          const definition = assistantTools[name];
          if (definition.app && !selected.apps.includes(definition.app)) return false;
          if (name === "erp_list_documents" || name === "erp_get_document") return context.scopes.some((scope) => /^erp\.(quotes|orders|invoices|expenses)\.read$/.test(scope));
          return definition.scopes.every((scope) => context.scopes.includes(scope));
        }),
        ...availableAssistantCommandNames(context.access, selected.apps),
      ];
      const references = new Map<string, Reference>(); let calls = 0;
      for (let round = 0; round < 4; round++) {
        await check();
        emit({ type: "reset" }); emit({ type: "status", text: "thinking" });
        const result = await runAssistantModel(database, env, selected.connection, actor.userId, input.model, state, names, signal, (text) => emit({ type: "delta", text }));
        if (!result.calls.length) {
          await check();
          const saved = await database.transaction(async (tx) => {
            const locked = await tx.update(assistantConversations).set({ leaseToken: null, leaseUntil: null, updatedAt: new Date() }).where(and(eq(assistantConversations.id, id), eq(assistantConversations.leaseToken, lease))).returning({ id: assistantConversations.id });
            if (!locked.length) throw conflict("assistant_lease_lost");
            const message = (await tx.insert(assistantMessages).values({ conversationId: id, role: "assistant", text: result.text, sources: [...references.values()] }).returning())[0]!;
            if (actionIds.length) await tx.update(assistantActions).set({ messageId: message.id, updatedAt: new Date() }).where(and(inArray(assistantActions.id, actionIds), eq(assistantActions.workspaceId, actor.workspaceId), eq(assistantActions.userId, actor.userId), eq(assistantActions.membershipId, actor.membershipId), eq(assistantActions.status, "pending")));
            await tx.update(assistantTurns).set({ state: "completed", messageId: message.id }).where(eq(assistantTurns.id, input.requestId));
            return message;
          });
          const actions = await listAssistantActionsForMessages(database, turnActor, [saved.id]);
          completed = true; emit({ type: "done", message: messageDto(saved, actions.get(saved.id) ?? []), conversationId: id }); return;
        }
        if (calls + result.calls.length > 6) throw badRequest("assistant_tool_limit");
        const results = [];
        for (const call of result.calls) {
          await check(); calls++;
          const isCommand = isAssistantCommandName(call.name);
          if ((!isCommand && !isAssistantToolName(call.name)) || !names.includes(call.name as AssistantGatewayToolName)) throw forbidden("assistant_tool_denied");
          emit({ type: "status", text: call.name });
          try {
            if (isCommand) {
              const action = await prepareAssistantAction(database, { ...turnActor, correlationId: randomUUID() }, call.name, call.arguments, id);
              actionIds.push(action.id);
              results.push({ call, result: { action, message: "Action prepared and awaiting explicit user confirmation. Do not claim it was applied." } });
            } else {
              const query = await executeAssistantQuery(database, { ...turnActor, correlationId: randomUUID() }, call.name as AssistantToolName, call.arguments, signal);
              for (const reference of query.sources) references.set(`${reference.app}:${reference.kind}:${reference.id}`, reference);
              if (references.size > 100) throw badRequest("assistant_context_limit");
              results.push({ call, result: query });
            }
          } catch (error) {
            if (!(error instanceof ApiError) || ![400, 403, 404, 409].includes(error.status)) throw error;
            results.push({ call, result: { error: error.code, message: error.status === 404 ? "Record unavailable" : error.status === 409 ? "Action changed or expired" : "Query not permitted or malformed" } });
          }
        }
        appendGatewayResults(selected.connection.connectorKey, state, results);
      }
      throw badRequest("assistant_tool_limit");
    } catch (error) {
      await database.update(assistantTurns).set({ state: "failed", errorCode: error instanceof ApiError ? error.code : "assistant_turn_failed", updatedAt: new Date() }).where(and(eq(assistantTurns.id, input.requestId), eq(assistantTurns.state, "running")));
      throw error;
    } finally {
      if (!completed) {
        await discardPendingAssistantActions(database, actionIds);
        await database.update(assistantTurns).set({ state: "failed", updatedAt: new Date() }).where(and(eq(assistantTurns.id, input.requestId), eq(assistantTurns.state, "running")));
        await database.update(assistantConversations).set({ leaseToken: null, leaseUntil: null }).where(and(eq(assistantConversations.id, id), eq(assistantConversations.leaseToken, lease)));
      }
    }
  };
}
