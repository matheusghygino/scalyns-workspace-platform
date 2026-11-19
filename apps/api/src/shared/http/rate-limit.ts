import type { IncomingMessage } from "node:http";

import type { ApiEnv } from "../env.js";
import { tooManyRequests } from "./errors.js";

const buckets = new Map<string, { count: number; resetAt: number }>();

export function requireRateLimit(request: IncomingMessage, env: ApiEnv, key: string): void {
  requireRateLimitWith(request, key, env.authRateLimitMax, env.authRateLimitWindowMs);
}

export function requireRateLimitWith(request: IncomingMessage, key: string, maximum: number, windowMs: number): void {
  const now = Date.now();
  const clientIp = getClientIp(request);
  const bucketKey = `${key}:${clientIp}`;
  const bucket = buckets.get(bucketKey);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return;
  }

  bucket.count += 1;
  if (bucket.count > maximum) throw tooManyRequests("rate_limit_exceeded");
}

export function getClientIp(request: IncomingMessage): string {
  const forwardedFor = request.headers["x-forwarded-for"];
  const firstForwarded = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
  return firstForwarded?.split(",")[0]?.trim() || request.socket.remoteAddress || "unknown";
}
