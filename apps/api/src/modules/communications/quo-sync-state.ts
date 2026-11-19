import type { QuoSyncFreshness } from "@scalyns/api-contracts";
import { decryptSecret, encryptSecret } from "../../shared/crypto/secrets.js";

export type QuoWindow = { after?: string; before: string; pageToken?: string; done: boolean };
export type QuoNumberState = { recent: QuoWindow; history: QuoWindow; checkedThrough?: string };
export type QuoResourceState = { recent: QuoWindow; history: QuoWindow; through?: string; headActivity?: string };
export type QuoThreadState = { revision?: string; targetThrough?: string; messages?: QuoResourceState; calls?: QuoResourceState };
export const quoOverlapMs = 5 * 60_000;

export function validIso(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}
export function object(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }

function readWindow(value: unknown, key?: string): QuoWindow | undefined {
  const row = object(value); const before = validIso(row.before);
  if (!before) return undefined;
  let pageToken: string | undefined;
  try { pageToken = typeof row.pageToken === "string" ? decryptSecret(row.pageToken, key) : undefined; } catch { /* Replay this fixed window. */ }
  return { before, after: validIso(row.after), pageToken, done: row.done === true };
}
export function readNumberStates(value: unknown, key: string | undefined, now: string): Record<string, QuoNumberState> {
  let decoded: unknown;
  try { decoded = typeof value === "string" ? JSON.parse(decryptSecret(value, key) ?? "{}") : {}; } catch { decoded = {}; }
  const result: Record<string, QuoNumberState> = {};
  for (const [id, entry] of Object.entries(object(decoded))) {
    if (!/^PN[\w-]+$/.test(id)) continue;
    const row = object(entry); const recent = readWindow(row.recent); const history = readWindow(row.history);
    if (recent && history && recent.before <= now && history.before <= now) result[id] = { recent, history, checkedThrough: validIso(row.checkedThrough) };
  }
  return result;
}
export function numberState(previous: QuoNumberState | undefined, now: string): QuoNumberState {
  if (!previous) return { recent: { after: new Date(Date.parse(now) - 7 * 86_400_000).toISOString(), before: now, done: false }, history: { before: now, done: false } };
  if (previous.recent.done) previous.recent = { after: new Date(Date.parse(previous.recent.before) - quoOverlapMs).toISOString(), before: now, done: false };
  return previous;
}
export function readThreadState(value: unknown, key?: string): QuoThreadState {
  const row = object(value); const result: QuoThreadState = { revision: typeof row.revision === "string" ? row.revision : undefined, targetThrough: validIso(row.targetThrough) };
  for (const kind of ["messages", "calls"] as const) {
    const resource = object(row[kind]); const recent = readWindow(resource.recent, key); const history = readWindow(resource.history, key);
    if (recent && history) result[kind] = { recent, history, through: validIso(resource.through), headActivity: validIso(resource.headActivity) };
  }
  return result;
}
export function resourceState(previous: QuoResourceState | undefined, activity: string | null, target: string): QuoResourceState {
  if (!previous) {
    const after = new Date(Math.min(Date.parse(activity ?? target), Date.parse(target)) - quoOverlapMs).toISOString();
    return { recent: { after, before: target, done: false }, history: { before: new Date(Date.parse(after) + 1).toISOString(), done: false } };
  }
  if (previous.recent.done && (!previous.through || previous.through < target)) previous.recent = { after: new Date(Date.parse(previous.through ?? previous.recent.before) - quoOverlapMs).toISOString(), before: target, done: false };
  return previous;
}
export function writeThreadState(state: QuoThreadState, key?: string): Record<string, unknown> {
  const result: Record<string, unknown> = { revision: state.revision, targetThrough: state.targetThrough };
  for (const kind of ["messages", "calls"] as const) if (state[kind]) {
    const resource = state[kind]!;
    const encode = (window: QuoWindow) => ({ ...window, pageToken: encryptSecret(window.pageToken, key) });
    result[kind] = { ...resource, recent: encode(resource.recent), history: encode(resource.history) };
  }
  return result;
}
export function recentThreadPending(state: QuoThreadState): boolean {
  return Boolean(state.targetThrough && [state.messages, state.calls].some((resource) => !resource?.through || resource.through < state.targetThrough!));
}
export function historyThreadPending(state: QuoThreadState): boolean { return !state.messages?.history.done || !state.calls?.history.done; }

/** Counts/dates only; pagination state and opaque provider cursors never cross this boundary. */
export function safeQuoFreshness(value: unknown): QuoSyncFreshness | undefined {
  const row = object(value);
  if (!Array.isArray(row.numbers)) return undefined;
  return { latestActivityAt: validIso(row.latestActivityAt) ?? null, checkedThrough: validIso(row.checkedThrough) ?? null,
    recentPending: row.recentPending === true, historyPending: row.historyPending === true, contactsPending: row.contactsPending === true,
    numbers: row.numbers.slice(0, 100).flatMap((entry) => {
      const number = object(entry); if (typeof number.phoneNumberId !== "string" || !/^PN[\w-]+$/.test(number.phoneNumberId)) return [];
      return [{ phoneNumberId: number.phoneNumberId, label: typeof number.label === "string" ? number.label.slice(0, 120) : number.phoneNumberId,
        latestActivityAt: validIso(number.latestActivityAt) ?? null, checkedThrough: validIso(number.checkedThrough) ?? null,
        recentPending: number.recentPending === true, historyPending: number.historyPending === true,
        pendingThreads: typeof number.pendingThreads === "number" && Number.isFinite(number.pendingThreads) ? Math.max(0, Math.floor(number.pendingThreads)) : 0 }];
    }),
  };
}
