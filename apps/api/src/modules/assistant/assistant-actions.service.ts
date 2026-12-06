import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { assistantAccessEvents, assistantActions, communicationConversations, communicationMessages, type db } from "@scalyns/db";
import { assistantCommands, assistantMcpConfirmedActionInput, assistantMcpConfirmedActionScopes, assistantMcpConfirmedPrepareCommands, assistantMcpWriteCommand, assistantMcpWriteScopes, isAssistantCommandName, isAssistantMcpConfirmedActionName, isAssistantMcpWriteName, isConfirmedCrmCommandName, type AssistantActionEvidenceRef, type AssistantActionStatus, type AssistantCommandName, type AssistantMcpConfirmedActionName, type AssistantMcpWriteName, type AssistantPendingAction, type AssistantQueryResult } from "@scalyns/api-contracts";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../../shared/http/errors.js";
import { assistantRateLimit, resolveAssistantActor, type AssistantActor } from "../assistant-query/assistant-query.service.js";
import { accessibleAssistantScopes } from "../oauth/oauth.grants.js";
import { integrationReadWhere } from "../integrations/integration.policy.js";
import { prepareAssistantCommand } from "./assistant.commands.js";

type ActionRow = typeof assistantActions.$inferSelect;
type Access = Awaited<ReturnType<typeof resolveAssistantActor>>;
const actionLifetimeMs = 15 * 60_000;

function effectiveStatus(row: ActionRow): AssistantActionStatus {
  return row.status === "pending" && row.expiresAt.getTime() <= Date.now() ? "expired" : row.status as AssistantActionStatus;
}
export function assistantActionDto(row: ActionRow): AssistantPendingAction {
  return {
    id: row.id,
    tool: row.tool as AssistantCommandName,
    app: row.app as "crm" | "erp",
    preview: row.preview,
    status: effectiveStatus(row),
    version: row.version,
    expiresAt: row.expiresAt.toISOString(),
    result: row.result,
    errorCode: row.errorCode,
    evidenceRefs: row.evidenceRefs,
  };
}
async function actionContext(database: typeof db, actor: AssistantActor) {
  const access = await resolveAssistantActor(database, actor);
  if (!access.permissions.includes("assistant.use.workspace")) throw forbidden("assistant_permission_denied");
  return access;
}
function assertAppAccess(access: Access, name: AssistantCommandName, actor: AssistantActor) {
  const app = assistantCommands[name].app;
  if (!access.appKeys.includes(app) || (actor.allowedApps && !actor.allowedApps.includes(app))) throw forbidden("app_access_denied");
}
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  return JSON.stringify(value);
}
function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "23505");
}
async function findIdempotentAction(database: typeof db, actor: AssistantActor, idempotencyKey: string) {
  const [row] = await database.select().from(assistantActions).where(and(
    eq(assistantActions.workspaceId, actor.workspaceId),
    eq(assistantActions.userId, actor.userId),
    eq(assistantActions.membershipId, actor.membershipId),
    eq(assistantActions.channel, actor.origin),
    eq(assistantActions.idempotencyKey, idempotencyKey),
  )).limit(1);
  return row;
}
function fallbackMcpWriteKey(tool: AssistantMcpWriteName, rawInput: unknown, actor: AssistantActor): string {
  const bucket = Math.floor(Date.now() / (5 * 60_000));
  const digest = createHash("sha256").update(`${tool}\n${stableJson(rawInput)}\n${actor.workspaceId}:${actor.userId}:${actor.membershipId}:${bucket}`).digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}
function replayedMcpWrite(row: ActionRow, command: AssistantCommandName): AssistantQueryResult {
  if (row.tool !== command) throw conflict("assistant_action_idempotency_conflict");
  if (row.status === "applied" && row.result) return { data: { actionId: row.id, message: row.result.message, resourceId: row.result.resourceId ?? null, resourceType: row.result.resourceType ?? null, replayed: true }, truncated: false, sources: [] };
  if (row.status === "applying") throw conflict("assistant_action_in_progress");
  if (row.status === "failed") throw conflict(row.errorCode ?? "assistant_action_failed");
  throw conflict("assistant_action_not_pending");
}
export async function prepareAssistantAction(database: typeof db, actor: AssistantActor, name: string, rawInput: unknown, conversationId?: string, idempotencyKey?: string, evidenceRefs: AssistantActionEvidenceRef[] = []) {
  if (!isAssistantCommandName(name)) throw badRequest("unknown_tool");
  const access = await actionContext(database, actor);
  assertAppAccess(access, name, actor);
  let prepared;
  try { prepared = await prepareAssistantCommand(database, actor, access, name, rawInput); }
  catch (error) { if (error instanceof Error && error.name === "ZodError") throw badRequest("assistant_action_invalid"); throw error; }
  const existing = idempotencyKey ? await findIdempotentAction(database, actor, idempotencyKey) : undefined;
  if (existing) {
    if (existing.tool !== name || stableJson(existing.input) !== stableJson(prepared.input) || stableJson(existing.evidenceRefs) !== stableJson(evidenceRefs)) throw conflict("assistant_action_idempotency_conflict");
    return assistantActionDto(existing);
  }
  let row: ActionRow | undefined;
  try {
    [row] = await database.insert(assistantActions).values({
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      membershipId: actor.membershipId,
      conversationId: conversationId ?? null,
      channel: actor.origin,
      idempotencyKey: idempotencyKey ?? null,
      evidenceRefs,
      tool: name,
      app: assistantCommands[name].app,
      preview: prepared.preview,
      input: prepared.input,
      expiresAt: new Date(Date.now() + actionLifetimeMs),
    }).returning();
  } catch (error) {
    if (!idempotencyKey || !isUniqueViolation(error)) throw error;
    const concurrent = await findIdempotentAction(database, actor, idempotencyKey);
    if (!concurrent || concurrent.tool !== name || stableJson(concurrent.input) !== stableJson(prepared.input) || stableJson(concurrent.evidenceRefs) !== stableJson(evidenceRefs)) throw conflict("assistant_action_idempotency_conflict");
    return assistantActionDto(concurrent);
  }
  if (!row) throw new ApiError(503, "assistant_action_unavailable", "assistant_action_unavailable");
  return assistantActionDto(row);
}
export async function applyAssistantAction(database: typeof db, actor: AssistantActor, id: string, expectedVersion: number) {
  const access = await actionContext(database, actor);
  const [row] = await database.select().from(assistantActions).where(and(
    eq(assistantActions.id, id),
    eq(assistantActions.workspaceId, actor.workspaceId),
    eq(assistantActions.userId, actor.userId),
    eq(assistantActions.membershipId, actor.membershipId),
  )).limit(1);
  if (!row) throw notFound("assistant_action_not_found");
  const current = assistantActionDto(row);
  if (current.status === "applied") return current;
  if (current.status === "expired") throw conflict("assistant_action_expired");
  if (row.status !== "pending") throw conflict("assistant_action_not_pending");
  if (row.version !== expectedVersion) throw conflict("assistant_action_changed");
  if (row.expiresAt.getTime() <= Date.now()) {
    await database.update(assistantActions).set({ status: "expired", version: row.version + 1, updatedAt: new Date() }).where(and(eq(assistantActions.id, id), eq(assistantActions.status, "pending"), eq(assistantActions.version, row.version)));
    throw conflict("assistant_action_expired");
  }
  if (!isAssistantCommandName(row.tool)) throw badRequest("unknown_tool");
  assertAppAccess(access, row.tool, actor);
  return database.transaction(async (tx) => {
    // Claim, domain write and receipt commit together. A crash rolls all three back.
    const transaction = tx as unknown as typeof db;
    const [claimed] = await transaction.update(assistantActions).set({ status: "applying", version: row.version + 1, updatedAt: new Date() }).where(and(
      eq(assistantActions.id, id),
      eq(assistantActions.status, "pending"),
      eq(assistantActions.version, row.version),
    )).returning();
    if (!claimed) throw conflict("assistant_action_changed");
    const prepared = await prepareAssistantCommand(transaction, actor, access, row.tool as AssistantCommandName, row.input);
    const result = await prepared.execute(transaction, access);
    const [updated] = await transaction.update(assistantActions).set({
      status: "applied",
      version: claimed.version + 1,
      result,
      resourceId: result.resourceId ?? null,
      resourceType: result.resourceType ?? null,
      errorCode: null,
      appliedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(assistantActions.id, id), eq(assistantActions.status, "applying"))).returning();
    if (!updated) throw new ApiError(503, "assistant_action_unavailable", "assistant_action_unavailable");
    return assistantActionDto(updated);
  });
}
export async function discardAssistantAction(database: typeof db, actor: AssistantActor, id: string, expectedVersion: number) {
  await actionContext(database, actor);
  const [row] = await database.select().from(assistantActions).where(and(
    eq(assistantActions.id, id),
    eq(assistantActions.workspaceId, actor.workspaceId),
    eq(assistantActions.userId, actor.userId),
    eq(assistantActions.membershipId, actor.membershipId),
  )).limit(1);
  if (!row) throw notFound("assistant_action_not_found");
  if (row.status === "discarded") return assistantActionDto(row);
  if (row.status !== "pending") throw conflict("assistant_action_not_pending");
  if (row.version !== expectedVersion) throw conflict("assistant_action_changed");
  const [updated] = await database.update(assistantActions).set({ status: "discarded", version: row.version + 1, updatedAt: new Date() }).where(and(
    eq(assistantActions.id, id),
    eq(assistantActions.status, "pending"),
    eq(assistantActions.version, row.version),
  )).returning();
  if (!updated) throw conflict("assistant_action_changed");
  return assistantActionDto(updated);
}
export async function listAssistantActionsForMessages(database: typeof db, actor: AssistantActor, messageIds: string[]) {
  const result = new Map<string, AssistantPendingAction[]>();
  if (!messageIds.length) return result;
  const rows = await database.select().from(assistantActions).where(and(
    eq(assistantActions.workspaceId, actor.workspaceId),
    eq(assistantActions.userId, actor.userId),
    eq(assistantActions.membershipId, actor.membershipId),
    inArray(assistantActions.messageId, messageIds),
  )).orderBy(asc(assistantActions.createdAt));
  for (const row of rows) {
    if (!row.messageId) continue;
    const list = result.get(row.messageId) ?? [];
    list.push(assistantActionDto(row));
    result.set(row.messageId, list);
  }
  return result;
}
export async function discardPendingAssistantActions(database: typeof db, actionIds: string[]) {
  if (!actionIds.length) return;
  await database.update(assistantActions).set({ status: "discarded", version: sql`${assistantActions.version} + 1`, updatedAt: new Date() }).where(and(
    inArray(assistantActions.id, actionIds),
    eq(assistantActions.status, "pending"),
  ));
}

export async function executeAssistantMcpWrite(database: typeof db, actor: AssistantActor, tool: AssistantMcpWriteName, rawInput: unknown, idempotencyKey?: string): Promise<AssistantQueryResult> {
  const startedAt = Date.now();
  if (!isAssistantMcpWriteName(tool)) throw badRequest("unknown_tool");
  const access = await resolveAssistantActor(database, actor);
  const command = assistantMcpWriteCommand(tool);
  const required = assistantMcpWriteScopes(tool);
  if (!required.every((scope) => actor.scopes.includes(scope))) throw forbidden("permission_denied");
  assertAppAccess(access, command, actor);
  await assistantRateLimit(database, `mcp-write:${actor.userId}:${actor.workspaceId}`, 30);
  const key = idempotencyKey ?? fallbackMcpWriteKey(tool, rawInput, actor);
  const existing = await findIdempotentAction(database, actor, key);
  if (existing) return replayedMcpWrite(existing, command);
  let prepared;
  try { prepared = await prepareAssistantCommand(database, actor, access, command, rawInput); }
  catch (error) { if (error instanceof Error && error.name === "ZodError") throw badRequest("assistant_action_invalid"); throw error; }
  let row: ActionRow | undefined;
  try {
    [row] = await database.insert(assistantActions).values({
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      membershipId: actor.membershipId,
      conversationId: null,
      messageId: null,
      channel: "mcp",
      idempotencyKey: key,
      tool: command,
      app: assistantCommands[command].app,
      preview: prepared.preview,
      input: prepared.input,
      status: "applying",
      expiresAt: new Date(Date.now() + actionLifetimeMs),
    }).returning();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const concurrent = await findIdempotentAction(database, actor, key);
    if (!concurrent) throw conflict("assistant_action_in_progress");
    return replayedMcpWrite(concurrent, command);
  }
  if (!row) throw new ApiError(503, "write_unavailable", "write_unavailable");
  try {
    const result = await prepared.execute(database, access);
    const [updated] = await database.update(assistantActions).set({
      status: "applied",
      version: row.version + 1,
      result,
      resourceId: result.resourceId ?? null,
      resourceType: result.resourceType ?? null,
      appliedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(assistantActions.id, row.id), eq(assistantActions.status, "applying"))).returning();
    if (!updated) throw new ApiError(503, "write_unavailable", "write_unavailable");
    await database.insert(assistantAccessEvents).values({ userId: actor.userId, workspaceId: actor.workspaceId, membershipId: actor.membershipId, grantId: actor.grantId, tool, correlationId: actor.correlationId ?? randomUUID(), decision: "allow", outcome: "applied", recordCount: 1, elapsedMs: Math.min(2147483647, Date.now() - startedAt) }).catch(() => {});
    return { data: { actionId: updated.id, message: result.message, resourceId: result.resourceId ?? null, resourceType: result.resourceType ?? null }, truncated: false, sources: [] };
  } catch (error) {
    const code = error instanceof ApiError ? error.code : "write_unavailable";
    await database.update(assistantActions).set({ status: "failed", version: row.version + 1, errorCode: code, updatedAt: new Date() }).where(and(eq(assistantActions.id, row.id), eq(assistantActions.status, "applying")));
    await database.insert(assistantAccessEvents).values({ userId: actor.userId, workspaceId: actor.workspaceId, membershipId: actor.membershipId, grantId: actor.grantId, tool, correlationId: actor.correlationId ?? randomUUID(), decision: "allow", outcome: code, recordCount: 0, elapsedMs: Math.min(2147483647, Date.now() - startedAt) }).catch(() => {});
    throw error;
  }
}

async function mcpAction(database: typeof db, actor: AssistantActor, id: string) {
  const [row] = await database.select().from(assistantActions).where(and(
    eq(assistantActions.id, id),
    eq(assistantActions.workspaceId, actor.workspaceId),
    eq(assistantActions.userId, actor.userId),
    eq(assistantActions.membershipId, actor.membershipId),
    eq(assistantActions.channel, "mcp"),
  )).limit(1);
  if (!row) throw notFound("assistant_action_not_found");
  return row;
}
function assertConfirmedAction(row: ActionRow) {
  if (!row.idempotencyKey || !isConfirmedCrmCommandName(row.tool)) throw notFound("assistant_action_not_found");
}
function confirmedActionResult(action: AssistantPendingAction): AssistantQueryResult {
  // AssistantQueryResult is intentionally JSON-only because it crosses the MCP boundary.
  return { data: JSON.parse(JSON.stringify({ action })), truncated: false, sources: [] };
}
function confirmedBatchResult(results: unknown[]): AssistantQueryResult {
  return { data: JSON.parse(JSON.stringify({ results })), truncated: false, sources: [] };
}
async function validateQuoEvidenceRefs(database: typeof db, actor: AssistantActor, refs: AssistantActionEvidenceRef[]) {
  if (!refs.length) return [];
  if (!actor.scopes.includes("crm.communications.read")) throw forbidden("permission_denied");
  const access = await resolveAssistantActor(database, actor);
  const available = await accessibleAssistantScopes(database, access);
  if (!available.includes("crm.communications.read")) throw forbidden("permission_denied");
  const normalized: AssistantActionEvidenceRef[] = [];
  const seenConversations = new Set<string>();
  for (const ref of refs) {
    if (seenConversations.has(ref.conversationId) || new Set(ref.messageIds).size !== ref.messageIds.length) throw badRequest("assistant_action_evidence_invalid");
    seenConversations.add(ref.conversationId);
    const [conversation] = await database.select({ id: communicationConversations.id }).from(communicationConversations).where(and(
      eq(communicationConversations.id, ref.conversationId),
      eq(communicationConversations.workspaceId, actor.workspaceId),
      eq(communicationConversations.provider, "quo"),
      sql`${communicationConversations.archivedAt} is null`,
      integrationReadWhere(actor.workspaceId, "communications.read", communicationConversations.connectorConfigId),
    )).limit(1);
    if (!conversation) throw notFound("communication_conversation_not_found");
    const messages = await database.select({ id: communicationMessages.id }).from(communicationMessages).where(and(
      eq(communicationMessages.workspaceId, actor.workspaceId),
      eq(communicationMessages.conversationId, conversation.id),
      eq(communicationMessages.provider, "quo"),
      inArray(communicationMessages.id, ref.messageIds),
      integrationReadWhere(actor.workspaceId, "communications.read", communicationMessages.connectorConfigId),
    ));
    if (messages.length !== ref.messageIds.length) throw badRequest("assistant_action_evidence_invalid");
    normalized.push({ conversationId: ref.conversationId, messageIds: [...ref.messageIds].sort() });
  }
  return normalized.sort((a, b) => a.conversationId.localeCompare(b.conversationId));
}

/** Executes only the explicit prepare/review/apply MCP protocol. Legacy direct writes remain separate. */
export async function executeAssistantMcpConfirmedAction(database: typeof db, actor: AssistantActor, tool: AssistantMcpConfirmedActionName, rawInput: unknown): Promise<AssistantQueryResult> {
  if (!isAssistantMcpConfirmedActionName(tool)) throw badRequest("unknown_tool");
  const parsed = assistantMcpConfirmedActionInput(tool).safeParse(rawInput);
  if (!parsed.success) throw badRequest("assistant_action_invalid");
  if (!assistantMcpConfirmedActionScopes(tool).every((scope) => actor.scopes.includes(scope))) throw forbidden("permission_denied");
  await assistantRateLimit(database, `mcp-confirmed-action:${actor.userId}:${actor.workspaceId}`, 30);

  if (tool === "crm_prepare_confirmed_action") {
    const input = parsed.data as { command: AssistantCommandName; input: unknown; idempotencyKey: string };
    const action = await prepareAssistantAction(database, actor, input.command, input.input, undefined, input.idempotencyKey);
    return confirmedActionResult(action);
  }
  const dedicatedCommand = assistantMcpConfirmedPrepareCommands[tool];
  if (dedicatedCommand) {
    const input = parsed.data as { idempotencyKey: string; input: unknown };
    const action = await prepareAssistantAction(database, actor, dedicatedCommand, input.input, undefined, input.idempotencyKey);
    return confirmedActionResult(action);
  }
  if (tool === "crm_prepare_confirmed_action_batch") {
    const input = parsed.data as { actions: Array<{ command: AssistantCommandName; input: unknown; idempotencyKey: string; evidenceRefs?: AssistantActionEvidenceRef[] }> };
    await assistantRateLimit(database, `mcp-confirmed-action-batch:${actor.userId}:${actor.workspaceId}`, 6);
    const actions = await database.transaction(async (tx) => {
      const prepared: AssistantPendingAction[] = [];
      for (const item of input.actions) {
        const transaction = tx as unknown as typeof db;
        const evidenceRefs = await validateQuoEvidenceRefs(transaction, actor, item.evidenceRefs ?? []);
        prepared.push(await prepareAssistantAction(transaction, actor, item.command, item.input, undefined, item.idempotencyKey, evidenceRefs));
      }
      return prepared;
    });
    return confirmedBatchResult(actions.map((action) => ({ action })));
  }
  if (tool === "crm_apply_confirmed_action_batch") {
    const input = parsed.data as { actions: Array<{ actionId: string; version: number }> };
    const results: unknown[] = [];
    for (const item of input.actions) {
      try {
        const row = await mcpAction(database, actor, item.actionId);
        assertConfirmedAction(row);
        await validateQuoEvidenceRefs(database, actor, row.evidenceRefs);
        results.push({ action: await applyAssistantAction(database, actor, row.id, item.version) });
      } catch (error) {
        results.push({ actionId: item.actionId, errorCode: error instanceof ApiError ? error.code : "assistant_action_failed" });
      }
    }
    return confirmedBatchResult(results);
  }

  const input = parsed.data as { actionId: string; version?: number };
  const row = await mcpAction(database, actor, input.actionId);
  if (tool === "crm_get_confirmed_action") return confirmedActionResult(assistantActionDto(row));
  assertConfirmedAction(row);
  if (tool === "crm_apply_confirmed_action") {
    const action = await applyAssistantAction(database, actor, row.id, input.version!);
    return confirmedActionResult(action);
  }
  const action = await discardAssistantAction(database, actor, row.id, input.version!);
  return confirmedActionResult(action);
}
