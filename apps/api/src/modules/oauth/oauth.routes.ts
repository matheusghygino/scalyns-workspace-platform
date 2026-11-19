import { and, desc, eq, inArray } from "drizzle-orm";
import { assistantAccessEvents, workspaceOauthGrants, workspaces } from "@scalyns/db";
import { assistantScopeLabels, type AssistantScope } from "@scalyns/api-contracts";
import { z } from "zod";
import { requireAuth } from "../../shared/http/middleware.js";
import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { readJson, readRawBody, sendJson, type Router } from "../../shared/http/router.js";
import { requireRateLimitWith } from "../../shared/http/rate-limit.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { listWorkspaces } from "../workspaces/workspace.service.js";
import { accessibleAssistantScopes, ownWorkspaceAccess } from "./oauth.grants.js";
import { authenticateDelegationClient, oauthProvider, readOAuthAccessToken, revokeWorkspaceGrant } from "./oauth.provider.js";
import type { RequestContext } from "../../shared/http/context.js";

async function interaction(context: RequestContext) {
  if (!context.env.mcpOAuth) throw notFound();
  await requireAuth(context);
  const provider = oauthProvider(context.db, context.env);
  const details = await provider.interactionDetails(context.request, context.response);
  if (details.uid !== context.params.id || details.params.resource !== context.env.mcpOAuth.resource) throw badRequest("invalid_authorization_request");
  return { provider, details, config: context.env.mcpOAuth };
}
export function registerOAuthRoutes(router: Router) {
  router.add("GET", "/oauth/interaction/:id", async (context) => {
    const { details, config } = await interaction(context);
    const client = config.clients.find((value) => value.client_id === details.params.client_id);
    if (!client) throw badRequest("invalid_client");
    const scopes = String(details.params.scope ?? "").split(" ").filter(Boolean) as AssistantScope[];
    const rows = await listWorkspaces(context.db, context.auth!.user.id);
    const choices = await Promise.all(rows.map(async (row) => {
      const access = await ownWorkspaceAccess(context.db, context.auth!.user.id, row.workspace.id);
      const allowed = await accessibleAssistantScopes(context.db, access);
      return { id: row.workspace.id, name: row.workspace.name, eligible: scopes.every((scope) => allowed.includes(scope)) };
    }));
    return { clientName: client.client_name, redirectHost: new URL(String(details.params.redirect_uri)).host, issuer: config.issuer, resource: config.resource, scopes: scopes.map((scope) => ({ key: scope, label: assistantScopeLabels[scope] })), workspaces: choices };
  });
  router.add("POST", "/oauth/interaction/:id/consent", async (context) => {
    const { provider, details, config } = await interaction(context);
    const body = z.object({ workspaceId: z.string().uuid(), approve: z.boolean() }).strict().parse(await readJson(context.request, 4096));
    if (!body.approve) {
      const redirectUrl = await provider.interactionResult(context.request, context.response, { error: "access_denied" }, { mergeWithLastSubmission: false });
      return { redirectUrl };
    }
    const access = await ownWorkspaceAccess(context.db, context.auth!.user.id, body.workspaceId);
    const scopes = String(details.params.scope ?? "").split(" ").filter(Boolean);
    const allowed = await accessibleAssistantScopes(context.db, access);
    if (!scopes.length || scopes.some((scope) => !allowed.includes(scope as AssistantScope))) throw forbidden("consent_scope_unavailable");
    const client = config.clients.find((value) => value.client_id === details.params.client_id);
    if (!client) throw badRequest("invalid_client");
    const grant = new provider.Grant({ accountId: context.auth!.user.id, clientId: client.client_id });
    grant.addResourceScope(config.resource, scopes.join(" "));
    const providerGrantId = await grant.save();
    await context.db.insert(workspaceOauthGrants).values({ providerGrantId, userId: context.auth!.user.id, workspaceId: body.workspaceId, membershipId: access.membership.id, clientId: client.client_id, clientName: client.client_name, scopes });
    const redirectUrl = await provider.interactionResult(context.request, context.response, { login: { accountId: context.auth!.user.id }, consent: { grantId: providerGrantId } }, { mergeWithLastSubmission: false });
    await createAuditLog(context.db, { action: "oauth.consent", actorUserId: context.auth!.user.id, actorMembershipId: access.membership.id, workspaceId: body.workspaceId, resourceType: "oauth_grant", metadata: { scopes } });
    return { redirectUrl };
  });
  router.add("POST", "/oauth/introspect", async (context) => {
    const config = context.env.mcpOAuth;
    if (!config) throw notFound();
    requireRateLimitWith(context.request, "oauth.introspect", context.env.mcpIntrospectionRateLimitMax, context.env.mcpIntrospectionRateLimitWindowMs);
    if (!authenticateDelegationClient(context.request.headers.authorization, config)) { sendJson(context.response, 401, { error: "invalid_client" }, { "www-authenticate": "Basic", "cache-control": "no-store" }); return; }
    if (!context.request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) throw badRequest("invalid_request");
    const params = new URLSearchParams(await readRawBody(context.request, 8192));
    if (params.getAll("token").length !== 1) throw badRequest("invalid_request");
    try {
      const { token, grant } = await readOAuthAccessToken(context.db, context.env, params.get("token") ?? "", config.resource);
      sendJson(context.response, 200, { active: true, iss: config.issuer, aud: config.resource, sub: grant.userId, client_id: grant.clientId, exp: token.exp, scope: token.scope, workspace_id: grant.workspaceId, membership_id: grant.membershipId, grant_id: grant.id }, { "cache-control": "no-store" });
    } catch { sendJson(context.response, 200, { active: false }, { "cache-control": "no-store" }); }
  });
  router.add("GET", "/account/connections", async (context) => {
    await requireAuth(context);
    const rows = await context.db.select({ grant: workspaceOauthGrants, workspaceName: workspaces.name }).from(workspaceOauthGrants).innerJoin(workspaces, eq(workspaces.id, workspaceOauthGrants.workspaceId)).where(eq(workspaceOauthGrants.userId, context.auth!.user.id)).orderBy(desc(workspaceOauthGrants.createdAt)).limit(100);
    const events = rows.length ? await context.db.select({ grantId: assistantAccessEvents.grantId, createdAt: assistantAccessEvents.createdAt, tool: assistantAccessEvents.tool, outcome: assistantAccessEvents.outcome, recordCount: assistantAccessEvents.recordCount, correlationId: assistantAccessEvents.correlationId }).from(assistantAccessEvents).where(and(eq(assistantAccessEvents.userId, context.auth!.user.id), inArray(assistantAccessEvents.grantId, rows.map((row) => row.grant.id)))).orderBy(desc(assistantAccessEvents.createdAt)).limit(100) : [];
    return { connections: rows.map(({ grant, workspaceName }) => ({ id: grant.id, clientName: grant.clientName, workspaceId: grant.workspaceId, workspaceName, scopes: grant.scopes, createdAt: grant.createdAt, revokedAt: grant.revokedAt, recentAccess: events.filter((event) => event.grantId === grant.id).slice(0, 10).map((event) => ({ createdAt: event.createdAt, tool: event.tool, outcome: event.outcome, recordCount: event.recordCount, correlationId: event.correlationId })) })) };
  });
  router.add("DELETE", "/account/connections/:id", async (context) => {
    await requireAuth(context);
    await revokeWorkspaceGrant(context.db, z.string().uuid().parse(context.params.id), context.auth!.user.id);
    return { ok: true };
  });
}
