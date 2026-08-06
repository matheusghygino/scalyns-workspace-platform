import type { ApiEnv } from "../env.js";

export const sessionCookieName = "scalyns.sid";

export function parseCookies(cookieHeader: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();

  for (const part of cookieHeader?.split(";") ?? []) {
    const [rawName, ...rawValue] = part.trim().split("=");

    if (!rawName || rawValue.length === 0) {
      continue;
    }

    cookies.set(rawName, decodeURIComponent(rawValue.join("=")));
  }

  return cookies;
}

export function createSessionCookie(token: string, expiresAt: Date, env: ApiEnv): string {
  const secure = env.cookieSecure ? "; Secure" : "";
  const domain = env.cookieDomain ? `; Domain=${env.cookieDomain}` : "";

  return `${sessionCookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${domain}${secure}`;
}

export function clearSessionCookie(env: ApiEnv): string {
  const secure = env.cookieSecure ? "; Secure" : "";
  const domain = env.cookieDomain ? `; Domain=${env.cookieDomain}` : "";

  return `${sessionCookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${domain}${secure}`;
}
