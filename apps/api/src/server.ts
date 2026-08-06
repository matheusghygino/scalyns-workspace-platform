import type { HealthResponse } from "@scalyns/api-contracts";
import { db } from "@scalyns/db";
import { createServer } from "node:http";

import { registerActivityRoutes } from "./modules/activities/activity.routes.js";
import { registerAnalyticsRoutes } from "./modules/analytics/analytics.routes.js";
import { registerAutomationRoutes } from "./modules/automations/automation.routes.js";
import { registerConnectorRoutes } from "./modules/connectors/connector.routes.js";
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { registerDashboardRoutes } from "./modules/dashboard/dashboard.routes.js";
import { registerEmailRoutes } from "./modules/email/email.routes.js";
import { registerErpRoutes } from "./modules/erp/erp.routes.js";
import { registerContactRoutes } from "./modules/contacts/contacts.routes.js";
import { registerFieldRoutes } from "./modules/fields/fields.routes.js";
import { registerMembershipRoutes } from "./modules/memberships/membership.routes.js";
import { registerOrganizationRoutes } from "./modules/organizations/organizations.routes.js";
import { registerPeopleRoutes } from "./modules/people/people.routes.js";
import { registerPipelineRoutes } from "./modules/pipelines/pipeline.routes.js";
import { registerRoleRoutes } from "./modules/roles/role.routes.js";
import { registerSlackRoutes } from "./modules/slack/slack.routes.js";
import { registerTeamRoutes } from "./modules/teams/team.routes.js";
import { registerUserRoutes } from "./modules/users/user.routes.js";
import { registerWorkspaceRoutes } from "./modules/workspaces/workspace.routes.js";
import type { ApiEnv } from "./shared/env.js";
import { Router, sendJson } from "./shared/http/router.js";
import { ensureRequestId } from "./shared/http/request-id.js";
import type { Logger } from "./shared/logger.js";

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
      };

      sendJson(response, 200, payload);
      return;
    }

    const startTime = Date.now();
    const originalEnd = response.end.bind(response);

    response.end = (...args: unknown[]) => {
      const duration = Date.now() - startTime;
      logger.info(`${request.method ?? "UNKNOWN"} ${request.url ?? "/"} -> ${response.statusCode} (${duration}ms) [${requestId}]`);
      return originalEnd(...(args as Parameters<typeof originalEnd>));
    };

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
  registerWorkspaceRoutes(router);
  registerContactRoutes(router);
  registerOrganizationRoutes(router);
  registerFieldRoutes(router);
  registerMembershipRoutes(router);
  registerActivityRoutes(router);
  registerAnalyticsRoutes(router);
  registerAutomationRoutes(router);
  registerConnectorRoutes(router);
  registerDashboardRoutes(router);
  registerEmailRoutes(router);
  registerErpRoutes(router);
  registerPeopleRoutes(router);
  registerPipelineRoutes(router);
  registerRoleRoutes(router);
  registerSlackRoutes(router);
  registerTeamRoutes(router);
  registerUserRoutes(router);

  return router;
}
