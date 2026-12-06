import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { testDatabaseUrl } from "./assistant.test-support.js";
import { assistantFixture } from "./assistant.test-support.js";

test("assistant chat: bounded SSE, tool loop, budget, replay and history revalidation", { skip: !testDatabaseUrl, timeout: 120_000 }, async (suite) => {
  const f = await assistantFixture({ assistantEnabled: true });
  const originalFetch = globalThis.fetch;
    let providerRequests = 0;
    let failNextProviderCall = false;
    const providerBodies: string[] = [];
  const { eq } = await import("drizzle-orm");
  const { encryptSecret } = await import("../../shared/crypto/secrets.js");
  const { aiUsageDay } = await import("../ai/ai.budget.js");
  try {
    const { db, schema: s, records: r } = f;
    const contact = (await db.insert(s.contacts).values({ workspaceId: f.a, type: "person", fullName: "Synthetic chat contact", ownerMembershipId: r.owner.membership.id }).returning())[0]!;
    const config = { groq: { apiKey: encryptSecret("synthetic-groq-chat-key", f.env.secretsEncryptionKey) } };
    const connection = (await db.insert(s.connectorConfigs).values({ workspaceId: f.a, connectorKey: "groq", label: "Synthetic Groq", enabled: true, status: "connected", credentialTestRequired: false, config }).returning())[0]!;
    await db.insert(s.integrationAppGrants).values({ workspaceId: f.a, connectorConfigId: connection.id, appKey: "crm", enabled: true, capabilities: ["ai.chat"] });
    const owner = await f.login(r.owner);
    const other = await f.login(r.other);
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(f.base)) return originalFetch(input, init);
      assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
      assert.equal(init?.method, "POST");
      providerRequests += 1;
      providerBodies.push(String(init?.body ?? ""));
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), "Bearer synthetic-groq-chat-key");
      if (failNextProviderCall) { failNextProviderCall = false; return Response.json({ error: "synthetic_provider_failure" }, { status: 500 }); }
      const first = providerRequests === 1;
      const frames = first ? [
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_synthetic", function: { name: "crm_get_contact", arguments: JSON.stringify({ id: contact.id }) } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        { choices: [], usage: { total_tokens: 120 } },
      ] : [
        { choices: [{ delta: { content: "Contact found." } }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
        { choices: [], usage: { total_tokens: 80 } },
      ];
      const body = `${frames.map((frame) => `data: ${JSON.stringify(frame)}\n`).join("\n")}\ndata: [DONE]\n\n`;
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    });
    async function sse(path: string, body: unknown) {
      const response = await f.request(owner, path, "POST", body);
      return { status: response.status, text: await response.text() };
    }
    let conversationId = "";
    const requestId = randomUUID();
    await suite.test("capabilities only expose a tested and granted provider", async () => {
      const response = await f.request(owner, "/assistant/capabilities"); assert.equal(response.status, 200);
      const payload = await response.json() as { readOnly: boolean; connections: Array<{ id: string; provider: string; apps: string[]; models: string[] }> };
      assert.equal(payload.readOnly, false); const row = payload.connections.find((value) => value.id === connection.id); assert.ok(row);
      assert.equal(row.provider, "groq"); assert.deepEqual(row.apps, ["crm"]); assert.ok(row.models.includes("openai/gpt-oss-20b"));
      assert.equal((await f.request(other, "/assistant/capabilities")).status, 200);
      assert.equal((await f.request({ ...owner, workspaceId: f.b }, "/assistant/capabilities")).status, 403);
    });
    await suite.test("a turn streams the model answer, executes one read tool and persists sources", async () => {
      const created = await f.request(owner, "/assistant/conversations", "POST", { title: "Synthetic chat" }); assert.equal(created.status, 200, await created.clone().text());
      conversationId = ((await created.json()) as { conversation: { id: string } }).conversation.id;
      const turn = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "Find the synthetic chat contact", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId });
      assert.equal(turn.status, 200, turn.text);
      assert.ok(turn.text.includes("\"type\":\"delta\"")); assert.ok(turn.text.includes("\"type\":\"done\"")); assert.ok(turn.text.includes("Contact found."));
      assert.ok(!turn.text.includes("synthetic-groq-chat-key"));
      assert.equal(providerRequests, 2);
      assert.ok(providerBodies[1]!.includes("call_synthetic"));
      const history = await f.request(owner, `/assistant/conversations/${conversationId}`); assert.equal(history.status, 200, await history.clone().text());
      const payload = await history.json() as { messages: Array<{ role: string; text: string; sources: Array<{ kind: string; id: string }> }> };
      assert.equal(payload.messages.length, 2); assert.equal(payload.messages[0]!.role, "user");
      assert.equal(payload.messages[1]!.text, "Contact found.");
      assert.ok(payload.messages[1]!.sources.some((source) => source.kind === "contact" && source.id === contact.id));
      const usage = await db.select().from(s.assistantUsage); assert.equal(usage.length, 2); assert.ok(usage.every((row) => row.state === "known" && row.provider === "groq"));
      const audit = JSON.stringify(await db.select().from(s.assistantAccessEvents)); assert.ok(audit.includes("crm_get_contact")); assert.ok(!audit.includes("Synthetic chat contact")); assert.ok(!audit.includes("synthetic-groq-chat-key"));
      const conversations = await f.request(owner, "/assistant/conversations"); assert.equal(conversations.status, 200);
      assert.ok((await conversations.json() as { conversations: Array<{ id: string }> }).conversations.some((row) => row.id === conversationId));
    });
    await suite.test("the same request id replays the stored answer without another provider call", async () => {
      const before = providerRequests;
      const replay = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "Find the synthetic chat contact", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId });
      assert.ok(replay.text.includes("\"type\":\"done\""), replay.text); assert.equal(providerRequests, before);
      const changed = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "Different text", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId });
      assert.ok(changed.text.includes("assistant_request_already_used")); assert.equal(providerRequests, before);
    });
    await suite.test("a failed turn retries with the same request id and removes the orphan user message", async () => {
      const retryRequestId = randomUUID();
      failNextProviderCall = true;
      const failed = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "Retry this turn", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId: retryRequestId });
      assert.equal(failed.status, 200);
      const [turn] = await db.select().from(s.assistantTurns).where(eq(s.assistantTurns.id, retryRequestId));
      assert.equal(turn?.state, "failed");
      assert.ok(turn?.userMessageId);
      const retried = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "Retry this turn", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId: retryRequestId });
      assert.ok(retried.text.includes("\"type\":\"done\""), retried.text);
      const [completed] = await db.select().from(s.assistantTurns).where(eq(s.assistantTurns.id, retryRequestId));
      assert.equal(completed?.state, "completed");
      assert.equal(completed?.attempt, 2);
      const history = await f.request(owner, `/assistant/conversations/${conversationId}`);
      const payload = await history.json() as { messages: Array<{ role: string; text: string }> };
      assert.equal(payload.messages.filter((message) => message.role === "user" && message.text === "Retry this turn").length, 1);
    });
    await suite.test("the daily budget rejects new turns after the configured limit", async () => {
      await db.update(s.connectorConfigs).set({ config: { ...config, aiBudget: { dailyTokenLimit: 10_000, dailyRequestLimit: 1 } } }).where(eq(s.connectorConfigs.id, connection.id));
      const before = providerRequests;
      const turn = await sse(`/assistant/conversations/${conversationId}/messages`, { text: "One more question", connectionId: connection.id, model: "openai/gpt-oss-20b", requestId: randomUUID() });
      assert.ok(turn.text.includes("ai_daily_limit_reached")); assert.equal(providerRequests, before);
      assert.ok((await db.select().from(s.assistantUsage)).length >= 2);
      assert.equal(typeof (await aiUsageDay(db)), "string");
    });
    await suite.test("revoked record access invalidates saved history and other users cannot read it", async () => {
      assert.equal((await f.request(other, `/assistant/conversations/${conversationId}`)).status, 404);
      await db.update(s.contacts).set({ archivedAt: new Date() }).where(eq(s.contacts.id, contact.id));
      const history = await f.request(owner, `/assistant/conversations/${conversationId}`); assert.equal(history.status, 409);
      assert.ok(JSON.stringify(await history.json()).includes("assistant_history_access_changed"));
    });
    await suite.test("conversation deletion is actor-scoped", async () => {
      assert.equal((await f.request(other, `/assistant/conversations/${conversationId}`, "DELETE")).status, 404);
      assert.equal((await f.request(owner, `/assistant/conversations/${conversationId}`, "DELETE")).status, 200);
      assert.equal((await f.request(owner, `/assistant/conversations/${conversationId}`)).status, 404);
    });
    assert.ok(!f.logs.join(" ").includes("synthetic-groq-chat-key"));
  } finally { suite.mock.restoreAll(); await f.close(); }
});
