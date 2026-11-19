import { and, count, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { corePermissions, crmFiles, demoSessions, erpInvoices, erpOrders, erpPayments, erpQuotes, membershipAppGrants, permissions, rolePermissions, roles, sessions, users, workspaceApps, workspaceMemberships, workspaces, type db } from "@scalyns/db";

import { createAuditLog } from "../audit/audit.repository.js";
import { copyDefaultRolesToWorkspace } from "../workspaces/workspace.bootstrap.js";
import { hashPassword } from "../../shared/auth/passwords.js";
import { createOpaqueToken, hashToken } from "../../shared/auth/tokens.js";
import { ApiError, badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { LocalPrivateFileStorage } from "../files/files.storage.js";
import { seedDemoWorkspace } from "./demo.seed.js";
import { seedErpDemoWorkspace } from "./demo.erp-seed.js";
import { demoPermissions, type DemoApp, type DemoLocale } from "./demo.policy.js";
import { verifyTurnstile } from "./turnstile.js";
import type { Logger } from "../../shared/logger.js";

export interface DemoEnv {
  crmPublicUrl?: string;
  demoMaxActive: number;
  demoMode: boolean;
  demoApp: DemoApp;
  demoSessionMinutes: number;
  demoTokenMinutes: number;
  nodeEnv: string;
  privateFileDir: string;
  publicAppUrl?: string;
  turnstileSecret?: string;
}

export interface DemoAccessInput {
  email?: string;
  name?: string;
  remoteIp?: string;
  turnstileToken: string;
  locale?: DemoLocale;
}

export async function issueDemoAccess(database: typeof db, env: DemoEnv, input: DemoAccessInput, diagnostics?: { logger: Pick<Logger, "error">; requestId?: string }): Promise<{ url: string }> {
  requireDemoMode(env);

  if (env.turnstileSecret) {
    const result = await verifyTurnstile(env.turnstileSecret, input.turnstileToken, input.remoteIp);
    if (!result.success) {
      diagnostics?.logger.error("Demo Turnstile verification failed", { appKey: env.demoApp, requestId: diagnostics.requestId, reason: result.reason, errorCodes: result.errorCodes, attempts: result.attempts });
      if (result.reason === "configuration") throw new ApiError(503, "demo_not_configured", "demo_not_configured");
      if (result.reason === "unavailable") throw new ApiError(503, "captcha_unavailable", "captcha_unavailable");
      throw badRequest("captcha_failed");
    }
  } else if (env.nodeEnv === "production") {
    diagnostics?.logger.error("Demo Turnstile verification failed", { appKey: env.demoApp, requestId: diagnostics.requestId, reason: "configuration", errorCodes: ["missing-input-secret"], attempts: 0 });
    throw new ApiError(503, "demo_not_configured", "demo_not_configured");
  }

  const [activeRow] = await database
    .select({ value: count() })
    .from(demoSessions)
    .where(and(eq(demoSessions.appKey, env.demoApp), isNotNull(demoSessions.sessionExpiresAt), gt(demoSessions.sessionExpiresAt, new Date())));
  if ((activeRow?.value ?? 0) >= env.demoMaxActive) throw new ApiError(503, "demo_busy", "demo_busy");

  const token = createOpaqueToken();
  await database.insert(demoSessions).values({
    tokenExpiresAt: new Date(Date.now() + env.demoTokenMinutes * 60_000),
    tokenHash: hashToken(token),
    visitorEmail: input.email?.trim().slice(0, 320) || null,
    visitorName: input.name?.trim().slice(0, 160) || null,
    appKey: env.demoApp,
    locale: input.locale ?? "en",
  });

  const base = (env.publicAppUrl ?? env.crmPublicUrl ?? "").replace(/\/$/, "");
  if (!base) throw new ApiError(503, "demo_not_configured", "demo_not_configured");
  return { url: `${base}/api/demo/start?token=${encodeURIComponent(token)}` };
}

export async function redeemDemoAccess(database: typeof db, env: DemoEnv, token: string): Promise<{ expiresAt: Date; sessionToken: string; locale: DemoLocale }> {
  requireDemoMode(env);
  const [row] = await database.select().from(demoSessions).where(eq(demoSessions.tokenHash, hashToken(token))).limit(1);
  if (!row || row.appKey !== env.demoApp || row.consumedAt || row.tokenExpiresAt.getTime() <= Date.now()) throw forbidden("demo_token_invalid");

  const displayName = row.visitorName?.trim() || "Demo Visitor";
  const locale: DemoLocale = row.locale === "pt-BR" ? "pt-BR" : "en";

  return database.transaction(async (tx) => {
    const d = tx as unknown as typeof db;
    // Capacity and redemption are serialized, including when many unused links arrive together.
    await d.execute(sql`select pg_advisory_xact_lock(7319044)`);
    const [active] = await d.select({ value: count() }).from(demoSessions).where(and(eq(demoSessions.appKey, env.demoApp), gt(demoSessions.sessionExpiresAt, new Date())));
    if ((active?.value ?? 0) >= env.demoMaxActive) throw new ApiError(503, "demo_busy", "demo_busy");
    const consumed = await d.update(demoSessions).set({ consumedAt: new Date() }).where(and(eq(demoSessions.id, row.id), isNull(demoSessions.consumedAt), gt(demoSessions.tokenExpiresAt, new Date()))).returning({ id: demoSessions.id });
    if (!consumed.length) throw forbidden("demo_token_invalid");

    const [user] = await d.insert(users).values({
      email: `demo+${randomUUID()}@example.test`,
      name: displayName,
      passwordHash: await hashPassword(createOpaqueToken()),
    }).returning();
    const [workspace] = await d.insert(workspaces).values({ name: `Scalyns ${env.demoApp.toUpperCase()} — ${displayName}`, slug: `demo-${env.demoApp}-${randomUUID().slice(0, 8)}` }).returning();
    if (!user || !workspace) throw new Error("demo_provision_failed");

    await copyDefaultRolesToWorkspace(d, workspace.id);
    const [demoRole] = await d.insert(roles).values({ workspaceId: workspace.id, key: "demo", name: "Demo", description: "Temporary product sandbox — no administration or invitations", isSystem: false }).returning();
    if (!demoRole) throw new Error("demo_provision_failed");
    const allowedKeys = demoPermissions(corePermissions.map((permission) => permission.key), env.demoApp);
    const allPermissions = await d.select().from(permissions);
    await d.insert(rolePermissions).values(allPermissions.filter((permission) => allowedKeys.includes(permission.key)).map((permission) => ({ roleId: demoRole.id, permissionId: permission.id })));
    const [membership] = await d.insert(workspaceMemberships).values({ roleId: demoRole.id, userId: user.id, visibilityScope: "workspace", workspaceId: workspace.id }).returning();
    if (!membership) throw new Error("demo_provision_failed");
    await d.insert(workspaceApps).values({ appKey: env.demoApp, workspaceId: workspace.id });
    await d.insert(membershipAppGrants).values({ appKey: env.demoApp, grantedByMembershipId: membership.id, membershipId: membership.id, source: "bootstrap", workspaceId: workspace.id });

    if (env.demoApp === "erp") await seedErpDemoWorkspace(d, { membershipId: membership.id, workspaceId: workspace.id, locale });
    else await seedDemoWorkspace(d, { membershipId: membership.id, userId: user.id, workspaceId: workspace.id });

    const sessionToken = createOpaqueToken();
    const sessionExpiresAt = new Date(Date.now() + env.demoSessionMinutes * 60_000);
    await d.insert(sessions).values({ currentWorkspaceId: workspace.id, expiresAt: sessionExpiresAt, tokenHash: hashToken(sessionToken), userId: user.id });
    await d.update(demoSessions).set({ sessionExpiresAt, userId: user.id, workspaceId: workspace.id }).where(eq(demoSessions.id, row.id));
    await createAuditLog(d, { action: "demo.session_started", actorMembershipId: membership.id, actorUserId: user.id, resourceId: workspace.id, resourceType: "workspace", workspaceId: workspace.id });

    return { expiresAt: sessionExpiresAt, sessionToken, locale };
  });
}

export async function demoInfoForWorkspace(database: typeof db, workspaceId: string) {
  const [row] = await database.select({ expiresAt: demoSessions.sessionExpiresAt, appKey: demoSessions.appKey, locale: demoSessions.locale }).from(demoSessions).where(eq(demoSessions.workspaceId, workspaceId)).limit(1);
  return row?.expiresAt ? { expiresAt: row.expiresAt.toISOString(), appKey: row.appKey, locale: row.locale, currency: row.locale === "pt-BR" ? "BRL" : "USD", restricted: true } : null;
}

/** Deletes expired demo workspaces (with their files) and stale tokens. */
export async function cleanupDemoSessions(database: typeof db, env: Pick<DemoEnv, "privateFileDir">): Promise<{ removedWorkspaces: number }> {
  const now = new Date();
  const staleTokenCutoff = new Date(now.getTime() - 60 * 60_000);
  const expired = await database.select().from(demoSessions).where(and(isNotNull(demoSessions.workspaceId), lte(demoSessions.sessionExpiresAt, now)));
  let removedWorkspaces = 0;
  const storage = new LocalPrivateFileStorage(env.privateFileDir);
  for (const session of expired) {
    if (!session.workspaceId) continue;
    const files = await database.select({ storageKey: crmFiles.storageKey }).from(crmFiles).where(eq(crmFiles.workspaceId, session.workspaceId));
    for (const file of files) await storage.remove(file.storageKey).catch(() => undefined);
    const removed = await database.transaction(async (tx) => {
      const d = tx as unknown as typeof db;
      const [current] = await d.select().from(demoSessions).where(eq(demoSessions.id, session.id)).for("update");
      if (!current?.workspaceId) return false;
      // RESTRICT customer/payment FKs require child-first deletion. Keep the lifecycle
      // row until the entire transaction succeeds so a failed cleanup can be retried.
      await d.delete(erpPayments).where(eq(erpPayments.workspaceId, current.workspaceId));
      await d.delete(erpInvoices).where(eq(erpInvoices.workspaceId, current.workspaceId));
      await d.delete(erpOrders).where(eq(erpOrders.workspaceId, current.workspaceId));
      await d.delete(erpQuotes).where(eq(erpQuotes.workspaceId, current.workspaceId));
      if (current.userId) await d.delete(sessions).where(eq(sessions.userId, current.userId));
      await d.delete(workspaces).where(eq(workspaces.id, current.workspaceId));
      if (current.userId) await d.delete(users).where(eq(users.id, current.userId));
      return true;
    });
    if (removed) removedWorkspaces += 1;
  }
  await database.delete(demoSessions).where(or(
    and(isNull(demoSessions.consumedAt), lte(demoSessions.tokenExpiresAt, staleTokenCutoff)),
    sql`${demoSessions.sessionExpiresAt} is null and ${demoSessions.consumedAt} is null and ${demoSessions.tokenExpiresAt} <= now()`,
  ));
  return { removedWorkspaces };
}

function requireDemoMode(env: DemoEnv): void {
  if (!env.demoMode) throw notFound("demo_disabled");
}
