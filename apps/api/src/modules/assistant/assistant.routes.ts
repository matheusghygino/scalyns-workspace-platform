import { z } from "zod";
import { requireWorkspace } from "../../shared/http/middleware.js";
import { ApiError, notFound } from "../../shared/http/errors.js";
import { readJson, type Router } from "../../shared/http/router.js";
import type { RequestContext } from "../../shared/http/context.js";
import type { AssistantActor } from "../assistant-query/assistant-query.service.js";
import { assistantContext, createAssistantConversation, deleteAssistantConversation, getAssistantConversation, listAssistantConnections, listAssistantConversations, prepareAssistantTurn } from "./assistant.service.js";
import { applyAssistantAction, discardAssistantAction } from "./assistant-actions.service.js";
import { availableAssistantCommandNames } from "./assistant.commands.js";

async function actor(context: RequestContext): Promise<AssistantActor> {
  if (!context.env.assistantEnabled || context.env.demoMode) throw notFound("assistant_disabled");
  await requireWorkspace(context);
  return { userId: context.auth!.user.id, workspaceId: context.workspace!.id, membershipId: context.workspace!.membership.id, scopes: [], origin: "internal", correlationId: context.response.getHeader("x-request-id")?.toString() };
}
const id = z.string().uuid();
export function registerAssistantRoutes(router: Router) {
  router.add("GET", "/assistant/capabilities", async (context) => {
    const current = await actor(context); context.response.setHeader("cache-control", "no-store");
    const assistant = await assistantContext(context.db, current);
    const connections = await listAssistantConnections(context.db, current);
    const canWrite = connections.some((connection) => availableAssistantCommandNames(assistant.access, connection.apps).length > 0);
    return { readOnly: !canWrite, connections };
  });
  router.add("GET", "/assistant/conversations", async (context) => ({ conversations: await listAssistantConversations(context.db, await actor(context)) }));
  router.add("POST", "/assistant/actions/:id/apply", async (context) => {
    const body = z.object({ version: z.number().int().positive() }).strict().parse(await readJson(context.request, 2048));
    context.response.setHeader("cache-control", "no-store");
    return { action: await applyAssistantAction(context.db, await actor(context), id.parse(context.params.id), body.version) };
  });
  router.add("POST", "/assistant/actions/:id/discard", async (context) => {
    const body = z.object({ version: z.number().int().positive() }).strict().parse(await readJson(context.request, 2048));
    context.response.setHeader("cache-control", "no-store");
    return { action: await discardAssistantAction(context.db, await actor(context), id.parse(context.params.id), body.version) };
  });
  router.add("POST", "/assistant/conversations", async (context) => {
    const current = await actor(context); const body = z.object({ title: z.string().trim().min(1).max(100) }).strict().parse(await readJson(context.request, 2048));
    return { conversation: await createAssistantConversation(context.db, current, body.title) };
  });
  router.add("GET", "/assistant/conversations/:id", async (context) => getAssistantConversation(context.db, await actor(context), id.parse(context.params.id)));
  router.add("DELETE", "/assistant/conversations/:id", async (context) => { await deleteAssistantConversation(context.db, await actor(context), id.parse(context.params.id)); return { ok: true }; });
  router.add("POST", "/assistant/conversations/:id/messages", async (context) => {
    const current = await actor(context);
    const input = z.object({ text: z.string().trim().min(1).max(4000), connectionId: id, model: z.string().min(1).max(150), requestId: id }).strict().parse(await readJson(context.request, 20_000));
    const run = await prepareAssistantTurn(context.db, context.env, current, id.parse(context.params.id), input);
    const abort = new AbortController(); const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(60_000)]);
    const disconnect = () => { if (!context.response.writableEnded) abort.abort(); };
    context.response.once("close", disconnect);
    context.response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" });
    context.response.flushHeaders();
    const emit = (event: unknown) => { if (!signal.aborted && !context.response.destroyed) context.response.write(`data: ${JSON.stringify(event)}\n\n`); };
    try { await run(signal, emit); }
    catch (error) { emit({ type: "error", code: error instanceof ApiError ? error.message : "assistant_unavailable", correlationId: current.correlationId }); }
    finally { context.response.removeListener("close", disconnect); context.response.end(); }
  });
}
