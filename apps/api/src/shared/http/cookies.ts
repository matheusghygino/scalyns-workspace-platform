import type { ApiEnv } from "../env.js";

export const sessionCookieName = "scalyns.sid";
export const demoCookieName = "scalyns_demo";

export function getSessionCookieName(env: ApiEnv): string {
  return env.sessionCookieName ?? sessionCookieName;
}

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

  return `${getSessionCookieName(env)}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${domain}${secure}`;
}

export function clearSessionCookie(env: ApiEnv): string {
  const secure = env.cookieSecure ? "; Secure" : "";
  const domain = env.cookieDomain ? `; Domain=${env.cookieDomain}` : "";

  return `${getSessionCookieName(env)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${domain}${secure}`;
}

/**
 * Non-HttpOnly marker read by the CRM web app to show the demo banner and the
 * "demo expired" screen after the demo session ends.
 */
export function createDemoCookie(env: ApiEnv, maxAgeSeconds: number): string {
  const secure = env.cookieSecure ? "; Secure" : "";
  const domain = env.cookieDomain ? `; Domain=${env.cookieDomain}` : "";

  return `${demoCookieName}=1; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${domain}${secure}`;
}
