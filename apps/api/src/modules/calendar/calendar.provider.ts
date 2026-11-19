import type { GoogleEvent } from "./calendar.mapping.js";

export interface CalendarEnv {
  integrationAllowed?: boolean;
  googleCalendarClientId?: string; googleCalendarClientSecret?: string; googleCalendarRedirectUri?: string;
  googleCalendarWebhookUrl?: string; crmPublicUrl?: string; publicAppUrl?: string; secretsEncryptionKey?: string; csrfSecret?: string;
}
export interface GoogleCalendarItem { id: string; summary?: string; primary?: boolean; timeZone?: string; accessRole?: string }
export interface CalendarProvider {
  authorizationUrl(state: string): string;
  exchange(code: string): Promise<{ refreshToken: string }>;
  calendars(): Promise<GoogleCalendarItem[]>;
  get(calendarId: string, eventId: string): Promise<GoogleEvent | null>;
  insert(calendarId: string, eventId: string, event: GoogleEvent): Promise<GoogleEvent>;
  patch(calendarId: string, eventId: string, event: GoogleEvent, etag: string): Promise<GoogleEvent>;
  remove(calendarId: string, eventId: string, etag?: string | null): Promise<void>;
  list(calendarId: string, input: { syncToken?: string | null; pageToken?: string | null }): Promise<{ items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string }>;
  watch(calendarId: string, input: { id: string; token: string; address: string; expiration: number }): Promise<{ resourceId: string; expiration: string }>;
  stop(id: string, resourceId: string): Promise<void>;
  revoke(): Promise<void>;
}

export class CalendarProviderError extends Error {
  constructor(public readonly code: string, public readonly status: number, public readonly retryAfterMs = 0) { super(code); }
}

export const calendarScopes = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"];

export function requireCalendarConfig(env: CalendarEnv): void {
  if (env.integrationAllowed === false) throw new CalendarProviderError("integration_access_disabled", 403);
  if (!env.googleCalendarClientId || !env.googleCalendarClientSecret || !env.secretsEncryptionKey) throw new CalendarProviderError("calendar_not_configured", 503);
  for (const value of [env.googleCalendarRedirectUri, env.crmPublicUrl ?? env.publicAppUrl]) {
    let url: URL;
    try { url = new URL(value ?? ""); } catch { throw new CalendarProviderError("calendar_invalid_public_url", 503); }
    if (url.protocol !== "https:" || url.username || url.password || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new CalendarProviderError("calendar_invalid_public_url", 503);
  }
}

// REST transport deliberately accepts fetch for deterministic, credential-free tests.
// Provider errors never retain response bodies, request configs, OAuth codes or bearer tokens.
export function createGoogleCalendarProvider(env: CalendarEnv, refreshToken?: string, fetcher: typeof fetch = fetch): CalendarProvider {
  requireCalendarConfig(env);
  let accessToken: string | undefined; let accessExpires = 0;
  async function request<T>(url: string, init: RequestInit): Promise<T> {
    let response: Response;
    try { response = await fetcher(url, { ...init, signal: AbortSignal.timeout(15_000) }); }
    catch { throw new CalendarProviderError("google_network_timeout", 503); }
    if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
    const body = await response.json().catch(() => ({})) as { error?: string | { errors?: Array<{ reason?: string }> } };
    const reason = typeof body.error === "object" ? body.error.errors?.[0]?.reason : body.error;
    const retry = response.headers.get("retry-after");
    const retryAfterMs = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now())) : 0;
    const code = reason === "invalid_grant" ? "google_reconnect_required"
      : ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"].includes(reason ?? "") || response.status === 429 ? "google_rate_limited"
      : response.status === 401 ? "google_reconnect_required" : response.status === 403 ? "google_calendar_access_denied"
      : response.status === 410 ? "google_gone" : response.status === 409 ? "google_duplicate" : response.status === 412 ? "google_etag_changed"
      : response.status === 404 ? "google_not_found" : response.status >= 500 ? "google_unavailable" : "google_request_invalid";
    throw new CalendarProviderError(code, response.status, Number.isFinite(retryAfterMs) ? retryAfterMs : 0);
  }
  async function token(): Promise<string> {
    if (accessToken && accessExpires > Date.now() + 60_000) return accessToken;
    if (!refreshToken) throw new CalendarProviderError("google_reconnect_required", 401);
    const result = await request<{ access_token: string; expires_in: number }>("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: env.googleCalendarClientId!, client_secret: env.googleCalendarClientSecret!, grant_type: "refresh_token", refresh_token: refreshToken }) });
    if (!result.access_token) throw new CalendarProviderError("google_reconnect_required", 401);
    accessToken = result.access_token; accessExpires = Date.now() + result.expires_in * 1000;
    return accessToken;
  }
  async function api<T>(path: string, method = "GET", body?: unknown, etag?: string | null): Promise<T> {
    const bearer = await token();
    return request<T>(`https://www.googleapis.com/calendar/v3/${path}`, { method, headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", ...(etag ? { "if-match": etag } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  const events = (calendarId: string) => `calendars/${encodeURIComponent(calendarId)}/events`;
  return {
    authorizationUrl(state) {
      return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: env.googleCalendarClientId!, redirect_uri: env.googleCalendarRedirectUri!, response_type: "code", scope: calendarScopes.join(" "), access_type: "offline", prompt: "consent select_account", state, include_granted_scopes: "false" })}`;
    },
    async exchange(code) {
      const result = await request<{ refresh_token?: string; scope?: string }>("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: env.googleCalendarClientId!, client_secret: env.googleCalendarClientSecret!, redirect_uri: env.googleCalendarRedirectUri!, grant_type: "authorization_code", code }) });
      if (!result.refresh_token) throw new CalendarProviderError("google_offline_consent_required", 400);
      if (result.scope && calendarScopes.some((scope) => !result.scope!.split(" ").includes(scope))) throw new CalendarProviderError("google_calendar_scopes_required", 400);
      return { refreshToken: result.refresh_token };
    },
    async calendars() {
      const items: GoogleCalendarItem[] = []; let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({ minAccessRole: "writer", maxResults: "250", ...(pageToken ? { pageToken } : {}) });
        const result = await api<{ items?: GoogleCalendarItem[]; nextPageToken?: string }>(`users/me/calendarList?${query}`);
        items.push(...(result.items ?? [])); pageToken = result.nextPageToken;
      } while (pageToken);
      return items;
    },
    async get(calendarId, eventId) {
      try { return await api<GoogleEvent>(`${events(calendarId)}/${encodeURIComponent(eventId)}`); }
      catch (error) { if (error instanceof CalendarProviderError && [404, 410].includes(error.status)) return null; throw error; }
    },
    insert: (calendarId, eventId, event) => api(`${events(calendarId)}?sendUpdates=none`, "POST", { ...event, id: eventId }),
    patch: (calendarId, eventId, event, etag) => api(`${events(calendarId)}/${encodeURIComponent(eventId)}?sendUpdates=none`, "PATCH", event, etag),
    async remove(calendarId, eventId, etag) {
      try { await api(`${events(calendarId)}/${encodeURIComponent(eventId)}?sendUpdates=none`, "DELETE", undefined, etag); }
      catch (error) { if (!(error instanceof CalendarProviderError && [404, 410].includes(error.status))) throw error; }
    },
    list: (calendarId, input) => api(`${events(calendarId)}?${new URLSearchParams({ maxResults: "250", showDeleted: "true", singleEvents: "false", ...(input.syncToken ? { syncToken: input.syncToken } : {}), ...(input.pageToken ? { pageToken: input.pageToken } : {}) })}`),
    watch: (calendarId, input) => api(`${events(calendarId)}/watch`, "POST", { id: input.id, type: "web_hook", address: input.address, token: input.token, expiration: String(input.expiration) }),
    async stop(id, resourceId) {
      try { await api("channels/stop", "POST", { id, resourceId }); }
      catch (error) { if (!(error instanceof CalendarProviderError && [404, 410].includes(error.status))) throw error; }
    },
    async revoke() {
      if (refreshToken) await request(`https://oauth2.googleapis.com/revoke?${new URLSearchParams({ token: refreshToken })}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } });
    },
  };
}

export function retryDelay(attempt: number, retryAfterMs = 0, random = Math.random()): number {
  return Math.max(retryAfterMs, Math.min(6 * 60 * 60_000, 2 ** Math.min(attempt, 12) * 5_000) * (0.75 + random * 0.5));
}
