import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";
import type { QuoContact } from "./quo-contact.js";
import type { QuoDiagnostic } from "@scalyns/api-contracts";
import type { QuoSyncSummary, QuoPhoneNumber, QuoConversation, QuoMessage, QuoCall } from "./communication.service.js";

const url = process.env.COMMUNICATIONS_TEST_DATABASE_URL;
test("Quo contacts: documented payloads, persisted conversations, enrichment and automatic worker", { skip: url ? false : "Run node scripts/test-integrations.mjs --communications", timeout: 480_000 }, async (suite) => {
  const address = new URL(url!); assert.equal(address.hostname, "127.0.0.1"); assert.equal(address.pathname, "/scalyns_communications_test");
  process.env.DATABASE_URL = url;
  const { db, pool, seedCore, contacts, contactPhones, communicationIdentities, connectorConfigs, leads, workspaces, users, workspaceMemberships, workspaceApps, membershipAppGrants, createDefaultPipeline } = await import("@scalyns/db");
  const { copyDefaultRolesToWorkspace } = await import("../workspaces/workspace.bootstrap.js");
  const { hashPassword } = await import("../../shared/auth/passwords.js");
  const { eq } = await import("drizzle-orm"); const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { loadApiEnv } = await import("../../shared/env.js"); const { createApiServer } = await import("../../server.js");
  const { scheduleQuoSyncs } = await import("./quo-sync.runner.js");
  const { decryptSecret, encryptSecret } = await import("../../shared/crypto/secrets.js");
  const env = loadApiEnv({ DATABASE_URL: url, NODE_ENV: "test", COOKIE_SECURE: "false", CSRF_SECRET: "synthetic-quo-csrf", SECRETS_ENCRYPTION_KEY: "synthetic-quo-encryption", INTEGRATION_RUNTIME_ENABLED: "true", INTERNAL_JOB_TOKEN: "synthetic-quo-worker", AUTH_RATE_LIMIT_MAX: "1000" });
  const logs: string[] = []; const server = createApiServer({ env, logger: { info: (message) => logs.push(message), error: (message, details) => logs.push(JSON.stringify({ message, details })) } });
  let base = ""; const fetcher = globalThis.fetch;
  const phone = "+15005550007"; const ownPhone = "+15005550006";
  type Network = { phones: QuoPhoneNumber[]; conversations: QuoConversation[]; messages: QuoMessage[]; calls: QuoCall[]; pageLimit?: number };
  type Scenario = { pages: QuoContact[][]; conversations: boolean; requests: number; contactsStatus: number; wait?: () => Promise<void>; pageTokens: string[]; paths: URL[]; messagesStatus?: number; callsStatus?: number; sendStatus?: number; sendError?: Record<string, unknown>; sent?: number; providerError?: Record<string, unknown>; rejectAllCursors?: boolean; expiredCursors?: string[]; network?: Network; customConversations?: Array<{ id: string; participants: string[]; name?: string }> };
  type Client = { workspaceId: string; membershipId: string; connectionId: string; cookie: string; csrf: string; scenario: Scenario };
  type Conversation = { id: string; title: string; identity: string; channelId: string; lastActivityAt: string | null; lastMessagePreview: string | null; contact: { id: string; name: string } | null; participants: Array<{ name?: string; phone?: string }> };
  type SyncFailure = { details: { diagnostics: QuoDiagnostic[]; summary: QuoSyncSummary } };
  const scenarios = new Map<string, Scenario>();
  const cursorForPage = (offset: number) => Buffer.from(JSON.stringify({ offset, scope: "synthetic-contact-cursor" })).toString("base64");
  async function savedCursor(client: Client): Promise<unknown> {
    const [connection] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId));
    return (connection!.config.quo as Record<string, unknown>).contactsNextPageToken;
  }
  async function setCursor(client: Client, value: string | null) {
    await pool.query("update connector_configs set config=jsonb_set(config,'{quo,contactsNextPageToken}',$2::jsonb) where id=$1", [client.connectionId, JSON.stringify(value)]);
  }
  const providerContact = (name: string | null = "Amelia", primaryPhone = phone): QuoContact => ({ id: "quo-real-contact", externalId: "external-jobber-contact", source: "jobber", defaultFields: {
    firstName: name, lastName: name ? "Ng" : null, company: null,
    phoneNumbers: [{ id: "phone-field", name: "mobile", value: primaryPhone }, { name: "office", value: "+15005550008" }],
    emails: [{ name: "work", value: "Amelia@Example.test" }],
  } });
  async function http(client: Partial<Client>, path: string, method = "GET", body?: unknown, internal = false) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (client.cookie) headers.cookie = client.cookie; if (client.csrf) headers["x-csrf-token"] = client.csrf; if (client.workspaceId) headers["x-workspace-id"] = client.workspaceId;
    if (internal) headers.authorization = "Bearer synthetic-quo-worker";
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  }
  async function json<T>(response: Response): Promise<T> { assert.equal(response.status, 200, await response.clone().text()); return response.json() as Promise<T>; }
  async function makeClient(createContact = false): Promise<Client> {
    await pool.query("update connector_configs set config=jsonb_set(config,'{quo,autoSync}','false') where connector_key='quo'");
    const [workspace] = await db.insert(workspaces).values({ name: "Synthetic Quo workspace", slug: randomUUID() }).returning();
    const roles = await copyDefaultRolesToWorkspace(db, workspace!.id);
    const [user] = await db.insert(users).values({ name: "Synthetic Quo owner", email: `${randomUUID()}@example.test`, passwordHash: await hashPassword("synthetic-quo-password") }).returning();
    const [membership] = await db.insert(workspaceMemberships).values({ workspaceId: workspace!.id, userId: user!.id, roleId: roles.get("owner")!, visibilityScope: "workspace" }).returning();
    await db.insert(workspaceApps).values({ workspaceId: workspace!.id, appKey: "crm" });
    await db.insert(membershipAppGrants).values({ workspaceId: workspace!.id, membershipId: membership!.id, appKey: "crm" });
    await createDefaultPipeline(db, { workspaceId: workspace!.id, createdByMembershipId: membership!.id });
    const login = await http({}, "/auth/login", "POST", { email: user!.email, password: "synthetic-quo-password" }); assert.equal(login.status, 200);
    const client: Client = { workspaceId: workspace!.id, membershipId: membership!.id, connectionId: "", cookie: login.headers.getSetCookie()[0]!.split(";")[0]!, csrf: "", scenario: { pages: [[providerContact()]], conversations: true, requests: 0, contactsStatus: 200, pageTokens: [], paths: [] } };
    client.csrf = (await json<{ csrfToken: string }>(await http(client, "/auth/csrf"))).csrfToken;
    const apiKey = `synthetic-quo-${client.workspaceId}`; scenarios.set(apiKey, client.scenario);
    client.connectionId = (await json<{ connection: { id: string } }>(await http(client, "/integrations/connections", "POST", { providerKey: "quo", label: "Synthetic Quo", credentials: { apiKey }, capabilities: ["communications.read", "communications.sync", "sms.send"] }))).connection.id;
    await json(await http(client, `/integrations/connections/${client.connectionId}/test`, "POST"));
    await json(await http(client, `/connectors/configs/${client.connectionId}`, "PATCH", { config: { quo: { autoSync: false, automation: { createContact, createLeadForNewContact: false } } } }));
    return client;
  }
  async function sync(client: Client) { return json(await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 })); }
  async function list(client: Client, query = "") { return (await json<{ conversations: Conversation[] }>(await http(client, `/communications/conversations${query}`))).conversations; }
  async function drain() { return json<{ processed: number }>(await http({}, "/internal/jobs/integration-queue", "POST", undefined, true)); }
  async function due(client: Client) { await pool.query("update connector_configs set last_sync_at=now()-interval '5 minutes',config=jsonb_set(config,'{quo,autoSync}','true') where id=$1", [client.connectionId]); }
  function networkResponse(parsed: URL, data: Network): Response {
    if (parsed.pathname === "/v1/phone-numbers") return Response.json({ data: data.phones });
    const conversationList = parsed.pathname === "/v1/conversations";
    if (conversationList) assert.equal(parsed.searchParams.has("createdAfter"), false, "Old-created conversations with recent activity must remain discoverable");
    const number = parsed.searchParams.get(conversationList ? "phoneNumbers" : "phoneNumberId");
    assert.ok(data.phones.some((phone) => phone.id === number));
    const after = parsed.searchParams.get(conversationList ? "updatedAfter" : "createdAfter");
    const before = parsed.searchParams.get(conversationList ? "updatedBefore" : "createdBefore");
    const participants = parsed.searchParams.getAll("participants");
    let rows: Array<QuoConversation | QuoMessage | QuoCall> = conversationList ? data.conversations : parsed.pathname === "/v1/messages" ? data.messages : data.calls;
    rows = rows.filter((row) => {
      const at = conversationList ? (row as QuoConversation).updatedAt : (row as QuoMessage | QuoCall).createdAt;
      if (row.phoneNumberId !== number || after && (!at || at <= after) || before && (!at || at >= before)) return false;
      if (!conversationList) {
        const phones = parsed.pathname === "/v1/messages" ? [(row as QuoMessage).from, ...(row as QuoMessage).to ?? []] : (row as QuoCall).participants ?? [];
        if (!participants.every((phone) => phones.includes(phone))) return false;
      }
      return true;
    });
    // Deliberately return oldest interactions first: the importer must follow pageToken.
    rows.sort((a, b) => String(conversationList ? a.id : (a as QuoMessage).createdAt).localeCompare(String(conversationList ? b.id : (b as QuoMessage).createdAt)));
    const offset = Number(parsed.searchParams.get("pageToken") ?? "0");
    const limit = Math.min(Number(parsed.searchParams.get("maxResults") ?? "10"), data.pageLimit ?? 100);
    return Response.json({ data: rows.slice(offset, offset + limit), nextPageToken: offset + limit < rows.length ? String(offset + limit) : null });
  }
  try {
    for (let attempt = 0; ; attempt++) { try { await pool.query("select 1"); break; } catch (error) { if (attempt > 60) throw error; await new Promise((done) => setTimeout(done, 200)); } }
    const migrationsFolder = resolve(import.meta.dirname, "../../../../../packages/db/migrations");
    const temporaryParent = process.platform === "win32" ? join(tmpdir(), "opencode") : tmpdir(); await mkdir(temporaryParent, { recursive: true });
    const upgradeFolder = await mkdtemp(join(temporaryParent, "quo-migration-"));
    const upgradeWorkspace = randomUUID(); const upgradeConnection = randomUUID(); const upgradeChannel = randomUUID();
    const upgradeMessageThread = randomUUID(); const upgradeCallThread = randomUUID();
    try {
      await cp(migrationsFolder, upgradeFolder, { recursive: true });
      const journalPath = join(upgradeFolder, "meta/_journal.json"); const journal = JSON.parse(await readFile(journalPath, "utf8"));
      journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 49); await writeFile(journalPath, JSON.stringify(journal));
      await migrate(db, { migrationsFolder: upgradeFolder });
      await pool.query("insert into workspaces(id,name,slug) values($1,'Synthetic upgrade workspace',$2)", [upgradeWorkspace, randomUUID()]);
      await pool.query("insert into connector_configs(id,workspace_id,connector_key,label) values($1,$2,'quo','Synthetic upgrade')", [upgradeConnection, upgradeWorkspace]);
      await pool.query("insert into communication_channels(id,workspace_id,connector_config_id,provider,type,label) values($1,$2,$3,'quo','phone','Upgrade')", [upgradeChannel, upgradeWorkspace, upgradeConnection]);
      for (const [id, external] of [[upgradeMessageThread, "CNupgradeMessage"], [upgradeCallThread, "CNupgradeCall"]]) await pool.query("insert into communication_conversations(id,workspace_id,connector_config_id,channel_id,provider,external_id,last_activity_at) values($1,$2,$3,$4,'quo',$5,'2026-10-31T12:00:00Z')", [id, upgradeWorkspace, upgradeConnection, upgradeChannel, external]);
      await pool.query("insert into communication_messages(workspace_id,connector_config_id,conversation_id,provider,external_id,direction,status,sent_at,created_at) values($1,$2,$3,'quo','ACupgradeMessage','outbound','sent','2026-11-02T09:00:00Z','2026-10-30T12:00:00Z')", [upgradeWorkspace, upgradeConnection, upgradeMessageThread]);
      await pool.query("insert into communication_calls(workspace_id,connector_config_id,conversation_id,provider,external_id,direction,status,started_at,created_at) values($1,$2,$3,'quo','ACupgradeCall','outbound','completed','2026-11-02T10:00:00Z','2026-10-30T12:00:00Z')", [upgradeWorkspace, upgradeConnection, upgradeCallThread]);
      await migrate(db, { migrationsFolder });
    } finally { await rm(upgradeFolder, { recursive: true, force: true }); }
    await seedCore();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done)); const bound = server.address(); assert.ok(bound && typeof bound !== "string"); base = `http://127.0.0.1:${bound.port}`;
    suite.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const target = String(input); if (target.startsWith(base)) return fetcher(input, init);
      const parsed = new URL(target); assert.equal(parsed.origin, "https://api.quo.com");
      const method = init?.method ?? "GET"; assert.ok(method === "GET" || method === "POST" && parsed.pathname === "/v1/messages", "Only supported Quo methods may be used");
      const scenario = scenarios.get(new Headers(init?.headers).get("authorization")!); assert.ok(scenario, "Only synthetic credentials may be used"); scenario.requests++; scenario.paths.push(parsed);
      if (method === "POST" && parsed.pathname === "/v1/messages") {
        const body = JSON.parse(String(init?.body)) as { content: string; from: string; to: string[] };
        assert.ok(body.content.length > 0 && body.content.length <= 1600); assert.match(body.from, /^(PN[\w-]+|\+[1-9]\d{1,14})$/); assert.ok(body.to.every((value) => /^\+[1-9]\d{1,14}$/.test(value)));
        if (scenario.sendStatus && scenario.sendStatus !== 200) return Response.json(scenario.sendError ?? { code: "0801400", title: "Bad Request", message: "Synthetic send rejected" }, { status: scenario.sendStatus, headers: scenario.sendStatus === 429 ? { "retry-after": "120" } : {} });
        scenario.sent = (scenario.sent ?? 0) + 1;
        return Response.json({ data: { id: `MSsent${scenario.sent}`, conversationId: "CNsynthetic", phoneNumberId: "PNsynthetic", from: body.from, to: body.to, direction: "outgoing", status: "sent", text: body.content, createdAt: new Date().toISOString() } });
      }
      if (scenario.network && parsed.pathname !== "/v1/contacts") return networkResponse(parsed, scenario.network);
      if (parsed.pathname === "/v1/phone-numbers") return Response.json({ data: [{ id: "PNsynthetic", name: "JSM Sales", number: ownPhone }] });
      if (parsed.pathname === "/v1/contacts") {
        if (scenario.wait) await scenario.wait();
        if (scenario.contactsStatus !== 200) return Response.json(scenario.providerError ?? { message: "synthetic-provider-error" }, { status: scenario.contactsStatus, headers: scenario.contactsStatus === 429 ? { "retry-after": "120" } : {} });
        const cursor = parsed.searchParams.get("pageToken"); let page = 0;
        if (cursor) {
          try {
            const decoded = JSON.parse(Buffer.from(cursor, "base64").toString("utf8")) as { offset: number };
            if (!Number.isInteger(decoded.offset) || decoded.offset < 0 || scenario.rejectAllCursors || scenario.expiredCursors?.includes(cursor)) throw new Error("Invalid cursor");
            page = decoded.offset;
          } catch {
            return Response.json({ code: "0800400", title: "Bad Request", message: `/pageToken: invalid pagination cursor ${cursor}`, errors: [{ path: "/pageToken", message: `Invalid cursor ${cursor}`, value: cursor }] }, { status: 400 });
          }
        }
        scenario.pageTokens.push(String(page));
        return Response.json({ data: scenario.pages[page] ?? [], nextPageToken: page + 1 < scenario.pages.length ? cursorForPage(page + 1) : null });
      }
      const createdAt = new Date(Date.now() - 60_000).toISOString();
      if (parsed.pathname === "/v1/conversations") { assert.equal(parsed.searchParams.get("phoneNumbers"), "PNsynthetic"); return Response.json({ data: scenario.conversations ? (scenario.customConversations ?? [{ id: "CNsynthetic", participants: [phone] }]).map((row) => ({ ...row, phoneNumberId: "PNsynthetic", lastActivityAt: createdAt })) : [] }); }
      assert.equal(parsed.searchParams.get("phoneNumberId"), "PNsynthetic"); assert.equal(parsed.searchParams.has("conversationId"), false);
      const participants = parsed.searchParams.getAll("participants");
      if (parsed.pathname === "/v1/messages") {
        assert.ok(participants.length > 0 && participants.length <= 10); assert.ok(participants.every((value) => /^\+[1-9]\d{1,14}$/.test(value)), "Non-E.164 participants must never be sent to the messages endpoint");
        if (scenario.messagesStatus) return Response.json(scenario.providerError ?? { message: "Messages query rejected" }, { status: scenario.messagesStatus });
        return Response.json({ data: participants.length === 1 && participants[0] === phone ? [{ id: "MSsynthetic", conversationId: "CNsynthetic", phoneNumberId: "PNsynthetic", from: phone, to: [ownPhone], direction: "incoming", status: "received", text: "Please schedule a cleaning", createdAt }] : [] });
      }
      assert.equal(parsed.pathname, "/v1/calls");
      assert.equal(participants.length, 1);
      if (scenario.callsStatus) return Response.json(scenario.providerError ?? { message: "Calls query rejected" }, { status: scenario.callsStatus });
      if (participants[0] !== phone) return Response.json({ data: [] });
      return Response.json({ data: [{ id: "ACsynthetic", phoneNumberId: "PNsynthetic", participants: [ownPhone, phone], direction: "incoming", status: "completed", duration: 60, createdAt, completedAt: createdAt }] });
    });

    await suite.test("upgrading rc.10 repairs activity dates using legacy outgoing messages and calls", async () => {
      const rows = (await pool.query("select id,last_activity_at,sync_state from communication_conversations where workspace_id=$1 order by last_activity_at", [upgradeWorkspace])).rows;
      assert.equal(rows[0].id, upgradeMessageThread); assert.equal(rows[0].last_activity_at.toISOString(), "2026-11-02T09:00:00.000Z");
      assert.equal(rows[1].id, upgradeCallThread); assert.equal(rows[1].last_activity_at.toISOString(), "2026-11-02T10:00:00.000Z"); assert.deepEqual(rows[1].sync_state, {});
    });

    await suite.test("real defaultFields names match secondary phones even when stale phone identities exist", async () => {
      const client = await makeClient();
      client.scenario.pages = [[providerContact("Amelia", "+15005559999")]];
      client.scenario.pages[0]![0]!.defaultFields!.phoneNumbers!.push({ name: "home", value: phone });
      await db.insert(communicationIdentities).values({ workspaceId: client.workspaceId, connectorConfigId: client.connectionId, provider: "quo", externalId: `phone:${phone.replace(/\D/g, "")}`, phone, displayName: phone });
      await sync(client);
      const [conversation] = await list(client); assert.equal(conversation!.title, "Amelia Ng"); assert.equal(conversation!.contact, null);
      assert.deepEqual(conversation!.participants, [{ name: "Amelia Ng", phone }]);
      const detail = await json<{ conversation: Conversation; interactions: unknown[] }>(await http(client, `/communications/conversations/${conversation!.id}`));
      assert.equal(detail.conversation.title, "Amelia Ng"); assert.equal(detail.interactions.length, 2);
      assert.equal((await list(client, `?channelId=${conversation!.channelId}`)).length, 1);
      assert.equal((await list(client, `?channelId=${randomUUID()}`)).length, 0);
    });

    await suite.test("fallback contacts are enriched in place and human names and primary data are preserved", async () => {
      const client = await makeClient(true); client.scenario.pages = [[providerContact(null)]];
      await sync(client); const [before] = await list(client); assert.ok(before!.contact);
      const id = before!.contact!.id; assert.equal(before!.contact!.name, `Cliente ${phone}`);
      client.scenario.pages = [[providerContact()]]; client.scenario.conversations = false;
      await sync(client); const [after] = await list(client); assert.equal(after!.contact!.id, id); assert.equal(after!.title, "Amelia Ng");
      await db.update(contacts).set({ fullName: "Cliente Amelia (reviewed)", primaryEmail: "human@example.test" }).where(eq(contacts.id, id));
      client.scenario.pages = [[providerContact("Different")]]; await sync(client);
      const [human] = await list(client); assert.equal(human!.title, "Cliente Amelia (reviewed)");
      const [contact] = await db.select().from(contacts).where(eq(contacts.id, id)); assert.equal(contact!.primaryEmail, "human@example.test");
      assert.equal((await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId))).length, 1);
      assert.equal((await db.select().from(contactPhones).where(eq(contactPhones.contactId, id))).length, 2);
    });

    await suite.test("contact pagination continues beyond the per-run page budget and repairs older threads", async () => {
      const client = await makeClient();
      client.scenario.pages = Array.from({ length: 22 }, (_, index) => [{ id: `irrelevant-${index}`, defaultFields: { firstName: `Other ${index}`, phoneNumbers: [{ name: "mobile", value: `+15005551${String(index).padStart(3, "0")}` }] } }]);
      client.scenario.pages[21] = [providerContact()];
      await sync(client); assert.equal(client.scenario.pageTokens.length, 20); assert.equal((await list(client))[0]!.title, phone);
      const encrypted = String(await savedCursor(client)); assert.ok(encrypted.startsWith("enc:v1:")); assert.equal(decryptSecret(encrypted, env.secretsEncryptionKey), cursorForPage(20));
      client.scenario.conversations = false; await sync(client);
      assert.deepEqual(client.scenario.pageTokens.slice(20), ["20", "21"]); assert.equal((await list(client))[0]!.title, "Amelia Ng");
      const [connection] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId)); assert.equal((connection!.config.quo as Record<string, unknown>).contactsNextPageToken, null);
    });

    await suite.test("saving Quo setup between contact pages preserves the opaque cursor and resumes names", async () => {
      const client = await makeClient();
      client.scenario.pages = Array.from({ length: 22 }, () => []); client.scenario.pages[21] = [providerContact()];
      await sync(client); assert.equal((await list(client))[0]!.title, phone);
      await json(await http(client, `/connectors/configs/${client.connectionId}`, "PATCH", { config: { quo: { autoSync: false } } }));
      const stored = await savedCursor(client); assert.equal(typeof stored, "string"); assert.ok(String(stored).startsWith("enc:v1:"));
      assert.equal(decryptSecret(String(stored), env.secretsEncryptionKey), cursorForPage(20));
      const publicConfig = await json<{ config: { config: { quo: { contactsNextPageToken: string } } } }>(await http(client, `/connectors/configs/${client.connectionId}`));
      assert.equal(publicConfig.config.config.quo.contactsNextPageToken, "********");
      client.scenario.conversations = false; await sync(client);
      assert.deepEqual(client.scenario.pageTokens.slice(20), ["20", "21"]); assert.equal((await list(client))[0]!.title, "Amelia Ng");
      assert.equal(await savedCursor(client), null);
    });

    await suite.test("legacy plaintext and already encrypted cursors resume the same contacts without sending ciphertext", async () => {
      for (const encrypted of [false, true]) {
        const client = await makeClient(true); client.scenario.pages = []; await sync(client);
        const before = (await list(client))[0]!;
        const cursor = cursorForPage(1); await setCursor(client, encrypted ? encryptSecret(cursor, env.secretsEncryptionKey)! : cursor);
        client.scenario.pages = [[], [providerContact()]]; client.scenario.pageTokens = []; client.scenario.paths = []; client.scenario.conversations = false;
        await sync(client);
        assert.deepEqual(client.scenario.pageTokens, ["1"]);
        const request = client.scenario.paths.find((path) => path.pathname === "/v1/contacts")!; assert.equal(request.searchParams.get("pageToken"), cursor);
        const after = (await list(client))[0]!; assert.equal(after.title, "Amelia Ng"); assert.equal(after.contact!.id, before.contact!.id);
        assert.equal((await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId))).length, 1);
        assert.equal(await savedCursor(client), null);
      }
    });

    await suite.test("an expired cursor restarts once, clears the marker and enriches existing Inbox customers", async () => {
      const client = await makeClient(true); client.scenario.pages = []; await sync(client);
      const before = (await list(client))[0]!;
      const expired = cursorForPage(7); await setCursor(client, encryptSecret(expired, env.secretsEncryptionKey)!);
      client.scenario.expiredCursors = [expired]; client.scenario.pages = [[providerContact()]]; client.scenario.paths = []; client.scenario.conversations = false;
      const result = await sync(client) as QuoSyncSummary;
      assert.equal(result.incomplete, false); assert.deepEqual(result.diagnostics, []); assert.equal(result.contactsHasMore, false);
      assert.deepEqual(result.warnings, [{ code: "quo_contacts_cursor_reset", count: 1 }]);
      const requests = client.scenario.paths.filter((path) => path.pathname === "/v1/contacts"); assert.equal(requests.length, 2);
      assert.equal(requests[0]!.searchParams.get("pageToken"), expired); assert.equal(requests[1]!.searchParams.has("pageToken"), false);
      const after = (await list(client))[0]!; assert.equal(after.title, "Amelia Ng"); assert.equal(after.contact!.id, before.contact!.id); assert.equal(after.id, before.id);
      assert.equal(await savedCursor(client), null); assert.ok(!logs.join("\n").includes(expired));
    });

    await suite.test("masked or malformed stored cursor values recover before any Quo contacts request", async () => {
      const client = await makeClient();
      for (const cursor of ["********", "enc:v1:synthetic-corrupted-value"]) {
        await setCursor(client, cursor); client.scenario.paths = [];
        const result = await sync(client) as QuoSyncSummary;
        assert.equal(result.incomplete, false); assert.deepEqual(result.warnings, [{ code: "quo_contacts_cursor_reset", count: 1 }]);
        const requests = client.scenario.paths.filter((path) => path.pathname === "/v1/contacts"); assert.equal(requests.length, 1); assert.equal(requests[0]!.searchParams.has("pageToken"), false);
        assert.equal((await list(client))[0]!.title, "Amelia Ng"); assert.equal(await savedCursor(client), null);
      }
    });

    await suite.test("repeated invalid provider cursors stop after one restart and never duplicate contacts", async () => {
      const client = await makeClient(true); client.scenario.pages = [[providerContact()], [providerContact("Later")]]; client.scenario.rejectAllCursors = true;
      const response = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 });
      assert.equal(response.status, 400); const failure = await response.json() as SyncFailure;
      assert.deepEqual(failure.details.summary.warnings, [{ code: "quo_contacts_cursor_reset", count: 1 }, { code: "quo_names_unavailable", count: 1 }]);
      const requests = client.scenario.paths.filter((path) => path.pathname === "/v1/contacts"); assert.equal(requests.length, 4);
      assert.equal(requests.filter((path) => !path.searchParams.has("pageToken")).length, 2);
      assert.equal(await savedCursor(client), null); assert.equal((await list(client))[0]!.title, "Amelia Ng");
      assert.equal((await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId))).length, 1);
    });

    await suite.test("other contacts errors preserve the current cursor and never trigger a pagination reset", async () => {
      const client = await makeClient(); const cursor = cursorForPage(1); await setCursor(client, encryptSecret(cursor, env.secretsEncryptionKey)!);
      client.scenario.contactsStatus = 400; client.scenario.providerError = { code: "0801400", message: "Custom field invalid", errors: [{ path: "/customFields", message: "Invalid field" }] };
      const response = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 });
      assert.equal(response.status, 400); const failure = await response.json() as SyncFailure;
      assert.ok(!failure.details.summary.warnings.some((warning) => warning.code === "quo_contacts_cursor_reset"));
      assert.equal(client.scenario.paths.filter((path) => path.pathname === "/v1/contacts").length, 1);
      assert.equal(decryptSecret(String(await savedCursor(client)), env.secretsEncryptionKey), cursor);
    });

    await suite.test("an unknown conversation creates a phone fallback and later Quo data reuses it", async () => {
      const client = await makeClient(true); client.scenario.pages = [];
      const summary = await sync(client) as { crmContacts: number };
      assert.equal(summary.crmContacts, 1); const [before] = await list(client); assert.equal(before!.contact!.name, `Cliente ${phone}`);
      client.scenario.pages = [[providerContact()]]; await sync(client);
      const [after] = await list(client); assert.equal(after!.contact!.id, before!.contact!.id); assert.equal(after!.title, "Amelia Ng");
      assert.equal((await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId))).length, 1);
    });

    await suite.test("worker refreshes names without manual sync and exposes durable history", async () => {
      const client = await makeClient(); await sync(client);
      client.scenario.pages = [[providerContact("Updated")]]; client.scenario.conversations = false; await due(client);
      assert.equal((await http({}, "/internal/jobs/integration-queue", "POST")).status, 401);
      assert.equal((await drain()).processed, 1); assert.equal((await list(client))[0]!.title, "Updated Ng");
      const history = await json<{ executorAvailable: boolean; jobs: Array<{ state: string; kind: string }>; events: Array<{ type: string }> }>(await http(client, `/integrations/connections/${client.connectionId}/runtime`));
      assert.equal(history.executorAvailable, true); assert.equal(history.jobs[0]!.kind, "quo.sync"); assert.equal(history.jobs[0]!.state, "succeeded");
      assert.ok(history.events.some((event) => event.type === "integration.sync.succeeded"));
      assert.equal((await drain()).processed, 0);
      await due(client); await pool.query("update connector_configs set config=jsonb_set(config,'{quo,autoSync}','false') where id=$1", [client.connectionId]);
      assert.equal((await scheduleQuoSyncs(db)).queued, 0);
    });

    await suite.test("pausing during provider fetch prevents persistence and future worker imports", async () => {
      const client = await makeClient(); await sync(client); await due(client);
      client.scenario.pages = [[providerContact("Must not persist")]];
      let enter!: () => void; let release!: () => void; const entered = new Promise<void>((done) => { enter = done; }); const released = new Promise<void>((done) => { release = done; });
      client.scenario.wait = async () => { enter(); await released; };
      const processing = drain(); await entered;
      const [connection] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId));
      try { await json(await http(client, `/integrations/connections/${client.connectionId}/pause`, "POST", { expectedVersion: connection!.version })); } finally { release(); }
      await processing; client.scenario.wait = undefined;
      assert.equal((await list(client))[0]!.title, "Amelia Ng"); const count = client.scenario.requests; assert.equal((await drain()).processed, 0); assert.equal(client.scenario.requests, count);
    });

    await suite.test("automatic failures expose Quo codes, stop at their retry limit and allow explicit retry", async () => {
      const client = await makeClient(); await sync(client); await due(client); client.scenario.contactsStatus = 429;
      await drain();
      let job = (await pool.query("select id,state,version,last_error_code from integration_jobs where connector_config_id=$1 order by created_at desc limit 1", [client.connectionId])).rows[0];
      assert.equal(job.state, "retry"); assert.equal(job.last_error_code, "quo_rate_limited");
      await pool.query("update integration_jobs set run_after=now()-interval '1 second',max_failures=2 where id=$1", [job.id]);
      await drain(); job = (await pool.query("select id,state,version from integration_jobs where id=$1", [job.id])).rows[0]; assert.equal(job.state, "dead");
      const count = client.scenario.requests; assert.equal((await drain()).processed, 0); assert.equal(client.scenario.requests, count);
      client.scenario.contactsStatus = 200;
      await json(await http(client, `/integrations/jobs/${job.id}/retry`, "POST", { expectedVersion: job.version })); await drain();
      assert.equal((await pool.query("select state from integration_jobs where id=$1", [job.id])).rows[0].state, "succeeded");
      assert.equal((await pool.query("select distinct provider from integration_events where connector_config_id=$1", [client.connectionId])).rows[0].provider, "quo");
      await due(client); const [connection] = await db.select().from(connectorConfigs).where(eq(connectorConfigs.id, client.connectionId));
      await json(await http(client, `/integrations/connections/${client.connectionId}/grants/crm`, "PATCH", { expectedVersion: connection!.version, enabled: true, capabilities: ["communications.read"] }));
      assert.equal((await drain()).processed, 0);
    });

    await suite.test("Quo contact failures are reported and a different workspace never supplies names", async () => {
      const client = await makeClient(); const foreign = await makeClient(); await sync(foreign);
      client.scenario.pages = []; await sync(client); assert.equal((await list(client))[0]!.title, phone);
      assert.equal((await http(client, `/communications/conversations/${(await list(foreign))[0]!.id}`)).status, 404);
      client.scenario.contactsStatus = 403;
      const failure = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 }); assert.equal(failure.status, 400); assert.ok((await failure.text()).includes("quo_authentication_failed"));
      assert.ok(!logs.join("\n").includes(`synthetic-quo-${client.workspaceId}`));
    });

    await suite.test("a contacts 400 exposes its original diagnosis and still imports independent conversations and calls", async () => {
      const client = await makeClient(); client.scenario.contactsStatus = 400;
      client.scenario.providerError = { code: "0801400", title: "Invalid Custom Field Item", message: "Unsupported custom field", trace: "synthetic-contact-trace", errors: [{ path: "customFields.0", message: "Invalid field", value: "private-provider-value" }] };
      const response = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 });
      assert.equal(response.status, 400);
      const payload = await response.json() as SyncFailure; const diagnostic = payload.details.diagnostics[0]!;
      assert.equal(diagnostic.endpoint, "/v1/contacts"); assert.equal(diagnostic.upstreamStatus, 400); assert.equal(diagnostic.providerCode, "0801400"); assert.equal(diagnostic.trace, "synthetic-contact-trace");
      assert.equal(diagnostic.correlationId, response.headers.get("x-request-id"));
      assert.equal(payload.details.summary.conversations, 1); assert.equal(payload.details.summary.calls, 1); assert.equal(payload.details.summary.incomplete, true);
      assert.equal((await list(client)).length, 1); assert.ok(!JSON.stringify(payload).includes("private-provider-value"));
      assert.ok(logs.some((entry) => entry.includes(diagnostic.correlationId) && entry.includes("/v1/contacts") && entry.includes("0801400")));
    });

    await suite.test("fresh Quo names repair existing threads even if messages fail, and cached reads recover missing participant links", async () => {
      const client = await makeClient(true); client.scenario.pages = []; await sync(client);
      const [before] = await list(client); const contactId = before!.contact!.id;
      client.scenario.pages = [[providerContact()]]; client.scenario.messagesStatus = 400;
      const response = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 });
      assert.equal(response.status, 400); const payload = await response.json() as SyncFailure; assert.equal(payload.details.diagnostics[0]!.endpoint, "/v1/messages"); assert.equal(payload.details.summary.calls, 1);
      const [after] = await list(client); assert.equal(after!.title, "Amelia Ng"); assert.equal(after!.contact!.id, contactId);
      await pool.query("delete from communication_conversation_participants where conversation_id=$1", [after!.id]);
      assert.equal((await list(client, "?q=Amelia"))[0]!.title, "Amelia Ng");
      const detail = await json<{ conversation: Conversation }>(await http(client, `/communications/conversations/${after!.id}`)); assert.equal(detail.conversation.participants[0]!.name, "Amelia Ng");
      client.scenario.conversations = false; client.scenario.messagesStatus = undefined; await sync(client);
      assert.equal((await list(client))[0]!.title, "Amelia Ng");
    });

    await suite.test("special caller IDs and oversized groups preserve conversations without invalid message queries or bogus CRM contacts", async () => {
      const client = await makeClient(true);
      client.scenario.customConversations = [{ id: "CNsynthetic", participants: [phone] }, ...["Anonymous", "Blocked", "Restricted", "12345"].map((value, index) => ({ id: `CNspecial${index}`, participants: [value] })), { id: "CNlarge", participants: Array.from({ length: 11 }, (_, index) => `+15005559${String(index).padStart(3, "0")}`) }];
      const result = await sync(client) as { conversations: number; warnings: Array<{ code: string; count: number }> };
      assert.equal(result.conversations, 6); assert.equal(result.warnings.find((item) => item.code === "quo_messages_unsupported_participant")!.count, 4);
      assert.equal(result.warnings.find((item) => item.code === "quo_messages_group_limit")!.count, 1);
      assert.ok(client.scenario.paths.filter((path) => path.pathname === "/v1/messages").every((path) => path.searchParams.getAll("participants").length === 1 && path.searchParams.get("participants") === phone));
      const conversations = await list(client); assert.equal(conversations.find((row) => row.identity.includes("Anonymous"))!.participants.length, 1); assert.equal(conversations.find((row) => row.participants.length === 11)!.participants.length, 11);
      const created = await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId)); assert.ok(created.every((row) => row.primaryPhone?.startsWith("+")));
      const aliases = (await pool.query("select external_id from communication_identities where workspace_id=$1 and external_id like 'address:%'", [client.workspaceId])).rows.map((row) => row.external_id);
      assert.ok(aliases.includes("address:anonymous") && aliases.includes("address:blocked") && aliases.includes("address:restricted"));
    });

    await suite.test("documented custom conversation names are not masked by unnamed phone participants", async () => {
      const client = await makeClient(); client.scenario.pages = [];
      client.scenario.customConversations = [{ id: "CNsynthetic", participants: [phone], name: "Amelia — kitchen cleaning" }];
      await sync(client); assert.equal((await list(client))[0]!.title, "Amelia — kitchen cleaning");
    });

    await suite.test("permanent worker failures retain partial counts and diagnostics and can recover names after explicit retry", async () => {
      const client = await makeClient(); await sync(client); await due(client);
      client.scenario.contactsStatus = 400; client.scenario.providerError = { code: "0801400", message: "Synthetic field validation error", trace: "synthetic-worker-trace" };
      await drain();
      const history = await json<{ jobs: Array<{ id: string; version: number; state: string; correlationId: string; result: { diagnostics: Array<{ endpoint: string; correlationId: string }>; fetchedCounts: { conversations: number } } }> }>(await http(client, `/integrations/connections/${client.connectionId}/runtime`));
      const job = history.jobs[0]!; assert.equal(job.state, "dead"); assert.equal(job.result.fetchedCounts.conversations, 1); assert.equal(job.result.diagnostics[0]!.endpoint, "/v1/contacts"); assert.equal(job.result.diagnostics[0]!.correlationId, job.correlationId);
      assert.equal((await list(client))[0]!.title, "Amelia Ng"); const requests = client.scenario.requests; await drain(); assert.equal(client.scenario.requests, requests);
      client.scenario.contactsStatus = 200; client.scenario.pages = [[providerContact("Recovered")]];
      const expired = cursorForPage(3); client.scenario.expiredCursors = [expired]; await setCursor(client, encryptSecret(expired, env.secretsEncryptionKey)!);
      await json(await http(client, `/integrations/jobs/${job.id}/retry`, "POST", { expectedVersion: job.version })); await drain();
      assert.equal((await list(client))[0]!.title, "Recovered Ng");
      assert.equal((await pool.query("select state from integration_jobs where id=$1", [job.id])).rows[0].state, "succeeded");
      const recovered = await json<{ jobs: Array<{ result: { warnings: Array<{ code: string; count: number }> } }> }>(await http(client, `/integrations/connections/${client.connectionId}/runtime`));
      assert.deepEqual(recovered.jobs[0]!.result.warnings, [{ code: "quo_contacts_cursor_reset", count: 1 }]); assert.equal(await savedCursor(client), null);
    });

    await suite.test("seven numbers paginate old-created active threads fairly and the Inbox shows today's names and new activity", async () => {
      const client = await makeClient(); const at = Date.now() - 10_000;
      const network: Network = { phones: [], conversations: [], messages: [], calls: [] }; const directory: QuoContact[] = [];
      for (let number = 0; number < 7; number++) {
        const phoneId = `PNmulti${number}`; const own = `+15005554${String(number).padStart(3, "0")}`;
        network.phones.push({ id: phoneId, name: `Team ${number}`, number: own });
        for (let index = 0; index < 25; index++) {
          const id = `CNmulti${number}-${String(index).padStart(2, "0")}`; const customer = `+1500555${String(number * 25 + index + 1000).padStart(4, "0")}`;
          const activity = new Date(at - (number * 25 + index) * 60_000).toISOString();
          network.conversations.push({ id, participants: [customer], phoneNumberId: phoneId, createdAt: new Date(at - 30 * 86_400_000).toISOString(), lastActivityAt: activity, updatedAt: activity });
          network.messages.push({ id: `ACmessage${id}`, conversationId: id, phoneNumberId: phoneId, from: customer, to: [own], direction: "incoming", status: "received", text: `Recent message ${id}`, createdAt: activity });
          directory.push({ id: `contact-${id}`, defaultFields: { firstName: `Customer ${number}`, lastName: String(index), phoneNumbers: [{ name: "mobile", value: customer }] } });
        }
      }
      network.conversations.at(-1)!.updatedAt = null;
      client.scenario.network = network; client.scenario.pages = Array.from({ length: Math.ceil(directory.length / 50) }, (_, index) => directory.slice(index * 50, index * 50 + 50)); client.scenario.paths = [];
      let result = await sync(client) as QuoSyncSummary;
      assert.equal(result.channels, 7); assert.equal(result.conversations, 174); assert.equal(result.freshness.numbers.length, 7); assert.equal(result.freshness.recentPending, true);
      const firstContacts = client.scenario.paths.findIndex((path) => path.pathname === "/v1/contacts");
      for (const phone of network.phones) assert.ok(client.scenario.paths.findIndex((path) => path.pathname === "/v1/conversations" && path.searchParams.get("phoneNumbers") === phone.id) < firstContacts);
      assert.ok(client.scenario.paths.some((path) => path.pathname === "/v1/conversations" && path.searchParams.has("pageToken")));
      for (let round = 0; result.freshness.recentPending && round < 4; round++) result = await sync(client) as QuoSyncSummary;
      assert.equal(result.freshness.recentPending, false); assert.ok(result.freshness.checkedThrough); assert.equal(result.freshness.historyPending, true);
      assert.ok(client.scenario.paths.some((path) => path.pathname === "/v1/conversations" && path.searchParams.has("pageToken") && !path.searchParams.has("updatedAfter") && !path.searchParams.has("updatedBefore")), "Nullable updatedAt conversations need unfiltered catalog continuation");
      const firstPage = await json<{ conversations: Conversation[]; pagination: { total: number; nextCursor: string; hasMore: boolean } }>(await http(client, "/communications/conversations"));
      assert.equal(firstPage.pagination.total, 175); assert.equal(firstPage.conversations.length, 100); assert.equal(firstPage.pagination.hasMore, true);
      assert.equal(firstPage.conversations[0]!.title, "Customer 0 0"); assert.equal(firstPage.conversations[0]!.lastActivityAt, new Date(at).toISOString());
      const secondPage = await json<{ conversations: Conversation[] }>(await http(client, `/communications/conversations?cursor=${encodeURIComponent(firstPage.pagination.nextCursor)}`)); assert.equal(secondPage.conversations.length, 75);
      assert.equal(new Set([...firstPage.conversations, ...secondPage.conversations].map((row) => row.id)).size, 175);
      const oldThread = network.conversations.at(-1)!; const previous = [...firstPage.conversations, ...secondPage.conversations].find((row) => row.identity === "Customer 6 24")!; assert.ok(previous);
      const latest = new Date(Date.now() - 1000).toISOString(); oldThread.updatedAt = latest; oldThread.lastActivityAt = new Date(at - 3 * 86_400_000).toISOString();
      network.calls.push({ id: "ACnewOutgoing", phoneNumberId: "PNmulti6", participants: [network.phones[6]!.number!, String(oldThread.participants![0])], direction: "outgoing", status: "completed", createdAt: latest, duration: 42 });
      await sync(client);
      const updated = (await list(client))[0]!; assert.equal(updated.id, previous.id); assert.equal(updated.title, "Customer 6 24"); assert.equal(updated.lastActivityAt, latest); assert.equal(updated.lastMessagePreview, "Outgoing call");
      const byNumber = await list(client, `?channelId=${updated.channelId}`); assert.equal(byNumber.length, 25); assert.ok(byNumber.every((row) => row.channelId === updated.channelId));
      assert.equal((await pool.query("select count(*)::int as n from communication_conversations where workspace_id=$1", [client.workspaceId])).rows[0].n, 175);
    });

    await suite.test("message/call pages are continued even when the newest interactions are not on page one", async () => {
      const client = await makeClient(); const at = Date.now() - 10_000; const activity = new Date(at).toISOString();
      const network: Network = { phones: [{ id: "PNpaged", number: ownPhone }], conversations: [{ id: "CNpaged", phoneNumberId: "PNpaged", participants: [phone], lastActivityAt: new Date(at - 3 * 86_400_000).toISOString(), updatedAt: activity }], messages: [], calls: [], pageLimit: 30 };
      for (let index = 0; index < 130; index++) network.messages.push({ id: `ACpagedMessage${index}`, conversationId: "CNpaged", phoneNumberId: "PNpaged", from: ownPhone, to: [phone], direction: "outgoing", status: "sent", text: `Message ${index}`, createdAt: new Date(at - (129 - index) * 1000).toISOString() });
      for (let index = 0; index < 70; index++) network.calls.push({ id: `ACpagedCall${index}`, phoneNumberId: "PNpaged", participants: [ownPhone, phone], direction: "outgoing", status: "completed", createdAt: new Date(at + 1000 - (69 - index) * 1000).toISOString(), duration: 10 });
      client.scenario.network = network;
      const result = await sync(client) as QuoSyncSummary; assert.equal(result.messages, 130); assert.equal(result.calls, 70); assert.equal(result.freshness.recentPending, false);
      assert.ok(client.scenario.paths.some((path) => path.pathname === "/v1/messages" && path.searchParams.has("pageToken"))); assert.ok(client.scenario.paths.some((path) => path.pathname === "/v1/calls" && path.searchParams.has("pageToken")));
      const row = (await list(client))[0]!; assert.equal(row.title, "Amelia Ng"); assert.equal(row.lastActivityAt, new Date(at + 1000).toISOString()); assert.equal(row.lastMessagePreview, "Outgoing call");
      const detail = await json<{ conversation: Conversation; interactions: Array<{ occurredAt: string; type: string }> }>(await http(client, `/communications/conversations/${row.id}`)); assert.equal(detail.interactions.length, 200); assert.equal(detail.interactions.at(-1)!.type, "call");
      network.conversations[0]!.updatedAt = new Date(Date.now() - 500).toISOString(); await sync(client);
      assert.equal((await list(client))[0]!.lastActivityAt, row.lastActivityAt); assert.equal((await pool.query("select count(*)::int as n from communication_messages where workspace_id=$1", [client.workspaceId])).rows[0].n, 130);
    });

    await suite.test("keyset pagination and search are applied before the 100-row boundary, with null dates last and workspace-bound cursors", async () => {
      const client = await makeClient(); await sync(client); const first = (await list(client))[0]!;
      await pool.query("insert into communication_conversations(id,workspace_id,connector_config_id,channel_id,provider,external_id,title,participants,last_activity_at) select gen_random_uuid(),$1,$2,$3,'quo','CNnull'||n,'Null thread '||n,jsonb_build_array(jsonb_build_object('name','Null customer '||n)),null from generate_series(1,120) as n", [client.workspaceId, client.connectionId, first.channelId]);
      const page = await json<{ conversations: Conversation[]; pagination: { total: number; nextCursor: string } }>(await http(client, "/communications/conversations"));
      assert.equal(page.pagination.total, 121); assert.equal(page.conversations[0]!.id, first.id); assert.equal(page.conversations[1]!.lastActivityAt, null);
      const tail = await json<{ conversations: Conversation[]; pagination: { nextCursor: null } }>(await http(client, `/communications/conversations?cursor=${encodeURIComponent(page.pagination.nextCursor)}`)); assert.equal(tail.conversations.length, 21); assert.equal(tail.pagination.nextCursor, null);
      assert.equal(new Set([...page.conversations, ...tail.conversations].map((row) => row.id)).size, 121);
      const target = tail.conversations.at(-1)!; await pool.query("update communication_conversations set title='SearchOnlyTail',unread_count=1 where id=$1", [target.id]);
      assert.equal((await list(client, "?q=SearchOnlyTail"))[0]!.id, target.id); assert.equal((await list(client, "?unread=true")).length, 2); assert.equal((await list(client, "?q=SearchOnlyTail&unread=false"))[0]!.id, target.id);
      const foreign = await makeClient(); assert.equal((await http(foreign, `/communications/conversations?cursor=${encodeURIComponent(page.pagination.nextCursor)}`)).status, 400);
      assert.equal((await list(client, `?channelId=${randomUUID()}`)).length, 0);
    });

    await suite.test("interaction checkpoints persist across bounded batches and resume the same fixed provider window", async () => {
      const client = await makeClient(); const at = Date.now() - 10_000;
      const network: Network = { phones: [{ id: "PNcontinued", number: ownPhone }], conversations: [{ id: "CNcontinued", phoneNumberId: "PNcontinued", participants: [phone], lastActivityAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString() }], messages: [], calls: [], pageLimit: 1 };
      for (let index = 0; index < 150; index++) network.messages.push({ id: `ACcontinued${index}`, conversationId: "CNcontinued", phoneNumberId: "PNcontinued", from: phone, to: [ownPhone], direction: "incoming", status: "received", text: `Continued ${index}`, createdAt: new Date(at - (149 - index) * 1000).toISOString() });
      client.scenario.network = network;
      const first = await sync(client) as QuoSyncSummary; assert.equal(first.freshness.recentPending, true); assert.equal(first.hasMore, true);
      const stored = (await pool.query("select sync_state from communication_conversations where workspace_id=$1", [client.workspaceId])).rows[0].sync_state;
      assert.ok(stored.messages.recent.pageToken.startsWith("enc:v1:")); const cursor = decryptSecret(stored.messages.recent.pageToken, env.secretsEncryptionKey)!;
      assert.ok(Number(cursor) > 100 && Number(cursor) < 150); const before = stored.messages.recent.before;
      client.scenario.paths = [];
      const second = await sync(client) as QuoSyncSummary; assert.equal(second.freshness.recentPending, false);
      const resumed = client.scenario.paths.find((path) => path.pathname === "/v1/messages" && path.searchParams.has("pageToken"))!;
      assert.equal(resumed.searchParams.get("pageToken"), cursor); assert.equal(resumed.searchParams.get("createdBefore"), before);
      assert.equal((await pool.query("select count(*)::int as n from communication_messages where workspace_id=$1", [client.workspaceId])).rows[0].n, 150);
      assert.equal((await list(client))[0]!.lastMessagePreview, "Continued 149");
    });

    await suite.test("manual synchronization and the worker cannot concurrently overwrite the same connection checkpoints", async () => {
      const client = await makeClient(); let enter!: () => void; let release!: () => void;
      const entered = new Promise<void>((done) => { enter = done; }); const released = new Promise<void>((done) => { release = done; });
      client.scenario.wait = async () => { enter(); await released; };
      const processing = http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 }); await entered;
      try { const busy = await http(client, "/communications/sync/quo", "POST", { connectorConfigId: client.connectionId, limit: 20 }); assert.equal(busy.status, 409); assert.ok((await busy.text()).includes("quo_sync_already_running")); }
      finally { release(); }
      await json(await processing); client.scenario.wait = undefined; await sync(client);
    });

    await suite.test("directory import enriches contacts only; a real inbound interaction qualifies a backdated Sales opportunity", async () => {
      const client = await makeClient(true);
      await json(await http(client, `/connectors/configs/${client.connectionId}`, "PATCH", { config: { quo: { autoSync: false, automation: { createContact: true, createLeadForNewContact: true } } } }));
      // Contacts only, no conversations/messages: the directory must not fabricate a Sales lead.
      client.scenario.pages = [[providerContact()]]; client.scenario.conversations = false;
      await sync(client);
      assert.equal((await db.select().from(contacts).where(eq(contacts.workspaceId, client.workspaceId))).length, 1);
      assert.equal((await db.select().from(leads).where(eq(leads.workspaceId, client.workspaceId))).length, 0);
      // A real inbound message qualifies the contact into Sales, backdated to the interaction time.
      const before = Date.now(); client.scenario.conversations = true;
      await sync(client);
      const created = await db.select().from(leads).where(eq(leads.workspaceId, client.workspaceId));
      assert.equal(created.length, 1);
      assert.equal(created[0]!.source, "Quo"); assert.equal(created[0]!.status, "open");
      assert.ok(created[0]!.createdAt.getTime() <= before);
      assert.equal(created[0]!.title, "Amelia Ng");
    });

    await suite.test("SMS campaign failures persist sanitized Quo diagnostics, retry only failed recipients and block oversized tracked content", async () => {
      const client = await makeClient(true); await sync(client);
      const channels = await json<{ channels: Array<{ id: string; provider: string }> }>(await http(client, "/communications/channels"));
      const channelId = channels.channels.find((channel) => channel.provider === "quo")!.id;
      const create = await json<{ campaign: { id: string } }>(await http(client, "/sms/campaigns", "POST", { body: "Hello from CRM", channelId, name: "Synthetic SMS failure", segmentConfig: { country: "US", manualRecipients: [{ name: "Clenoa", phone }] } }));
      client.scenario.sendStatus = 400; client.scenario.sendError = { code: "0801400", title: "Bad Request", message: "Synthetic provider rejected sender", trace: "trace-sms-synthetic", errors: [{ path: "/from", message: "Invalid sender", value: "private" }] };
      assert.equal((await http(client, `/sms/campaigns/${create.campaign.id}/send`, "POST", {})).status, 200);
      let detail = await json<{ recipients: Array<{ error?: string | null; errorDetails?: { diagnostics?: Array<{ providerCode?: string; providerMessage?: string; trace?: string; upstreamStatus?: number | null }> }; status: string }> }>(await http(client, `/sms/campaigns/${create.campaign.id}`));
      assert.equal(detail.recipients[0]!.status, "failed"); assert.equal(detail.recipients[0]!.error, "quo_request_failed");
      assert.equal(detail.recipients[0]!.errorDetails!.diagnostics![0]!.upstreamStatus, 400); assert.equal(detail.recipients[0]!.errorDetails!.diagnostics![0]!.providerCode, "0801400");
      assert.equal(detail.recipients[0]!.errorDetails!.diagnostics![0]!.trace, "trace-sms-synthetic"); assert.ok(!JSON.stringify(detail.recipients[0]!.errorDetails).includes("private"));
      client.scenario.sendStatus = 200;
      const retry = await json<{ queued: number }>(await http(client, `/sms/campaigns/${create.campaign.id}/retry-failed`, "POST", {}));
      assert.equal(retry.queued, 1);
      detail = await json(await http(client, `/sms/campaigns/${create.campaign.id}`)); assert.equal(detail.recipients[0]!.status, "sent");
      const oversized = await json<{ campaign: { id: string } }>(await http(client, "/sms/campaigns", "POST", { body: `${"a".repeat(1500)} https://example.test/very/long/path`, channelId, name: "Oversized tracked SMS", segmentConfig: { country: "US", manualRecipients: [{ phone }] } }));
      const blocked = await http(client, `/sms/campaigns/${oversized.campaign.id}/send`, "POST", {});
      assert.equal(blocked.status, 400); assert.ok((await blocked.text()).includes("sms_campaign_content_too_long"));
    });
  } finally {
    suite.mock.restoreAll(); if (server.listening) await new Promise<void>((done) => server.close(() => done())); await pool.end();
  }
});
