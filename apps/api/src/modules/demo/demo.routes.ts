import { z } from "zod";

import { createDemoCookie, createSessionCookie } from "../../shared/http/cookies.js";
import { notFound } from "../../shared/http/errors.js";
import { getClientIp, requireRateLimit } from "../../shared/http/rate-limit.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { issueDemoAccess, redeemDemoAccess } from "./demo.service.js";

const demoAccessSchema = z.object({
  email: z.string().email().max(320).optional(),
  name: z.string().trim().max(160).optional(),
  turnstileToken: z.string().min(1).max(4096),
  locale: z.enum(["en", "pt-BR"]).optional(),
}).strict();

export function registerDemoRoutes(router: Router): void {
  router.add("GET", "/demo/config", async (context) => {
    context.response.setHeader("cache-control", "no-store");
    return { enabled: context.env.demoMode, appKey: context.env.demoMode ? context.env.demoApp : null, sessionMinutes: context.env.demoMode ? context.env.demoSessionMinutes : null };
  });
  // Called by the marketing site after a successful demo form submission.
  router.add("POST", "/demo/access", async (context) => {
    context.response.setHeader("cache-control", "no-store");
    if (!context.env.demoMode) throw notFound("demo_disabled");
    requireRateLimit(context.request, context.env, "demo.access");
    const input = demoAccessSchema.parse(await readJson(context.request, context.env.maxJsonBodyBytes));
    return issueDemoAccess(context.db, context.env, { ...input, remoteIp: getClientIp(context.request) }, { logger: context.logger, requestId: String(context.response.getHeader("x-request-id") ?? "") });
  });

  // One-time entry: redeems the token, provisions the sandbox and starts the 1h session.
  router.add("GET", "/demo/start", async (context) => {
    if (!context.env.demoMode) throw notFound("demo_disabled");
    const fallback = new URL(context.env.demoFallbackUrl ?? context.env.publicAppUrl ?? "/", context.env.publicAppUrl ?? context.url.origin);
    fallback.searchParams.set("demo", "error");
    const token = context.url.searchParams.get("token") ?? "";
    if (!token) return redirect(context, fallback.href);
    try {
      const result = await redeemDemoAccess(context.db, context.env, token);
      const app = (context.env.publicAppUrl ?? "").replace(/\/$/, "");
      context.response.writeHead(302, {
        "cache-control": "no-store",
        "set-cookie": [
          createSessionCookie(result.sessionToken, result.expiresAt, context.env),
          createDemoCookie(context.env, context.env.demoSessionMinutes * 60 + 120),
        ],
        location: `${app}/?demo=1&locale=${encodeURIComponent(result.locale)}`,
      });
      context.response.end();
      return null;
    } catch {
      return redirect(context, fallback.href);
    }
  });
}

function redirect(context: Parameters<Parameters<Router["add"]>[2]>[0], location: string) {
  context.response.writeHead(302, { "cache-control": "no-store", location });
  context.response.end();
  return null;
}
