import type { HealthResponse } from "@scalyns/api-contracts";
import { db } from "@scalyns/db";
import { createServer } from "node:http";

import { registerActivityRoutes } from "./modules/activities/activity.routes.js";
import { registerAnalyticsRoutes } from "./modules/analytics/analytics.routes.js";
import { registerAutomationRoutes } from "./modules/automations/automation.routes.js";
import { registerAccessRoutes } from "./modules/access/access.routes.js";
import { registerAccountRoutes } from "./modules/account/account.routes.js";
import { registerAcquisitionRoutes } from "./modules/acquisition/acquisition.routes.js";
import { registerLifecycleRoutes } from "./modules/lifecycle/lifecycle.routes.js";
import { registerCalendarRoutes } from "./modules/calendar/calendar.routes.js";
import { registerCommunicationRoutes } from "./modules/communications/communication.routes.js";
import { registerConnectorRoutes } from "./modules/connectors/connector.routes.js";
import { registerIntegrationRoutes } from "./modules/integrations/integration.routes.js";
import { registerAiRoutes } from "./modules/ai/ai.routes.js";
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { registerDashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { registerDemoRoutes } from "./modules/demo/demo.routes.js";
import { registerEmailRoutes } from "./modules/email/email.routes.js";
import { registerMarketingSequenceRoutes } from "./modules/marketing-sequences/marketing-sequence.routes.js";
import { registerErpRoutes } from "./modules/erp/erp.routes.js";
import { registerContactRoutes } from "./modules/contacts/contacts.routes.js";
import { registerFieldRoutes } from "./modules/fields/fields.routes.js";
import { registerFileRoutes } from "./modules/files/files.routes.js";
import { registerMembershipRoutes } from "./modules/memberships/membership.routes.js";
import { registerInternalJobRoutes } from "./modules/internal/internal-job.routes.js";
import { registerOrganizationRoutes } from "./modules/organizations/organizations.routes.js";
import { registerPeopleRoutes } from "./modules/people/people.routes.js";
import { registerPipelineRoutes } from "./modules/pipelines/pipeline.routes.js";
import { registerReconciliationRoutes } from "./modules/reconciliation/reconciliation.routes.js";
import { registerRoleRoutes } from "./modules/roles/role.routes.js";
import { registerSlackRoutes } from "./modules/slack/slack.routes.js";
import { registerSmsMarketingRoutes } from "./modules/sms-marketing/sms-marketing.routes.js";
import { registerSocialRoutes } from "./modules/social/social.routes.js";
import { registerTeamRoutes } from "./modules/teams/team.routes.js";
import { registerUserRoutes } from "./modules/users/user.routes.js";
import { registerWorkspaceRoutes } from "./modules/workspaces/workspace.routes.js";
import { registerWorkRequestRoutes } from "./modules/work-requests/work-request.routes.js";
import type { ApiEnv } from "./shared/env.js";
import { Router, sendJson } from "./shared/http/router.js";
import { ensureRequestId } from "./shared/http/request-id.js";
import type { Logger } from "./shared/logger.js";
import { accessLogPath } from "./shared/http/access-log.js";
import { registerOAuthRoutes } from "./modules/oauth/oauth.routes.js";
import { oauthDiscoveryMetadata, oauthProvider } from "./modules/oauth/oauth.provider.js";
import { registerAssistantQueryRoutes } from "./modules/assistant-query/assistant-query.routes.js";
import { registerAssistantCommandRoutes } from "./modules/assistant-query/assistant-command.routes.js";
import { registerAssistantRoutes } from "./modules/assistant/assistant.routes.js";
import { apiRuntimeInfo, assistantContractResponse } from "./shared/runtime-info.js";

interface CreateApiServerOptions {
  env: ApiEnv;
  logger: Logger;
}

export function createApiServer({ env, logger }: CreateApiServerOptions) {
  const router = createRouter();

  return createServer((request, response) => {
    const requestId = ensureRequestId(request, response);

    applySecurityHeaders(response, env);
    applyCors(request, response, env);

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.url === "/health" && request.method === "GET") {
      const payload: HealthResponse = {
        status: "ok",
        service: "scalyns-api",
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
        version: apiRuntimeInfo.version,
        commit: apiRuntimeInfo.commit,
        contractVersion: apiRuntimeInfo.contractVersion,
        catalogHash: apiRuntimeInfo.catalogHash,
      };

      sendJson(response, 200, payload);
      return;
    }

    if (request.url === "/assistant-contract" && request.method === "GET") {
      sendJson(response, 200, assistantContractResponse());
      return;
    }

    const startTime = Date.now();
    const loggedPath = accessLogPath(request.url ?? "/");
    const originalEnd = response.end.bind(response);

    response.end = (...args: unknown[]) => {
      const duration = Date.now() - startTime;
      // OAuth codes, states, reset tokens and tracking URLs must never enter access logs.
      logger.info(`${request.method ?? "UNKNOWN"} ${loggedPath} -> ${response.statusCode} (${duration}ms) [${requestId}]`);
      return originalEnd(...(args as Parameters<typeof originalEnd>));
    };

    if (env.mcpOAuth) {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      // Mount the protocol engine before the JSON router: OAuth token bodies are form encoded.
      const discovery = path === "/.well-known/oauth-authorization-server/oauth" || path === "/.well-known/oauth-authorization-server" || path === "/oauth/.well-known/openid-configuration";
      const protocolRoute = /^\/oauth\/(authorize(?:\/[^/]+)?|token|revoke|jwks)$/.test(path);
      if (discovery) {
        sendJson(response, 200, oauthDiscoveryMetadata(env), { "cache-control": "no-store" });
        return;
      }
      if (protocolRoute) {
        const provider = oauthProvider(db, env);
        const issuer = new URL(env.mcpOAuth.issuer);
        (request as typeof request & { baseUrl: string }).baseUrl = issuer.pathname;
        request.headers.host = issuer.host;
        request.headers["x-forwarded-host"] = issuer.host;
        request.headers["x-forwarded-proto"] = issuer.protocol.slice(0, -1);
        request.url = request.url!.replace(/^\/oauth/, "");
        void provider.callback()(request, response);
        return;
      }
    }

    void router.handle(request, response, { db, env, logger });
  });
}

function applyCors(request: { headers: { origin?: string } }, response: { setHeader(name: string, value: string): void }, env: ApiEnv): void {
  const origin = request.headers.origin;
  const fallbackOrigin = env.nodeEnv === "production" ? env.trustedOrigins[0] : "http://localhost:3000";
  const allowedOrigin = origin && (env.nodeEnv !== "production" || env.trustedOrigins.includes(origin)) ? origin : fallbackOrigin;
  if (allowedOrigin) response.setHeader("access-control-allow-origin", allowedOrigin);
  response.setHeader("vary", "Origin");
  response.setHeader("access-control-allow-credentials", "true");
  response.setHeader("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS");
  response.setHeader("access-control-allow-headers", "content-type,x-workspace-id,x-csrf-token,x-request-id");
}

function applySecurityHeaders(response: { setHeader(name: string, value: string): void }, env: ApiEnv): void {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "strict-origin-when-cross-origin");
  response.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader("cross-origin-resource-policy", "same-site");
  if (env.nodeEnv === "production") {
    response.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
}

function createRouter(): Router {
  const router = new Router();

  registerAuthRoutes(router);
  registerAccountRoutes(router);
  registerOAuthRoutes(router);
  registerAssistantQueryRoutes(router);
  registerAssistantCommandRoutes(router);
  registerAssistantRoutes(router);
  registerWorkspaceRoutes(router);
  registerAccessRoutes(router);
  registerAcquisitionRoutes(router);
  registerLifecycleRoutes(router);
  registerContactRoutes(router);
  registerOrganizationRoutes(router);
  registerFieldRoutes(router);
  registerFileRoutes(router);
  registerDemoRoutes(router);
  registerMembershipRoutes(router);
  registerInternalJobRoutes(router);
  registerActivityRoutes(router);
  registerCalendarRoutes(router);
  registerAnalyticsRoutes(router);
  registerAutomationRoutes(router);
  registerCommunicationRoutes(router);
  registerConnectorRoutes(router);
  registerIntegrationRoutes(router);
  registerAiRoutes(router);
  registerDashboardRoutes(router);
  registerEmailRoutes(router);
  registerMarketingSequenceRoutes(router);
  registerErpRoutes(router);
  registerPeopleRoutes(router);
  registerPipelineRoutes(router);
  registerReconciliationRoutes(router);
  registerRoleRoutes(router);
  registerSlackRoutes(router);
  registerSmsMarketingRoutes(router);
  registerSocialRoutes(router);
  registerTeamRoutes(router);
  registerUserRoutes(router);
  registerWorkRequestRoutes(router);

  return router;
}
