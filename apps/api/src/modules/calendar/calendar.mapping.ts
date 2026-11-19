import { createHash } from "node:crypto";

export interface CalendarSchedule { startAt: string; endAt: string; timezone: string; allDay: boolean }
export interface SyncSnapshot { title: string; description: string | null; schedule: CalendarSchedule; reminderMinutes: number[] }
export type SyncField = keyof SyncSnapshot;
export const syncFields: SyncField[] = ["title", "description", "schedule", "reminderMinutes"];
export interface GoogleEvent {
  id?: string; etag?: string; status?: string; summary?: string; description?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  reminders?: { useDefault?: boolean; overrides?: Array<{ method?: string; minutes?: number }> };
  extendedProperties?: { private?: Record<string, string> };
  recurrence?: string[]; recurringEventId?: string;
  [key: string]: unknown;
}
export interface ScheduledActivity {
  title: string; description: string | null; startAt: Date | null; endAt: Date | null; timezone: string;
  allDay: boolean; reminderMinutes: number[]; reminderChannel: string;
}

// Hex is a subset of Calendar's base32hex alphabet (0-9,a-v), unlike UUID/base64url.
// Persist generation BEFORE insert. Replays after a crash address exactly the same remote event.
export function deterministicEventId(connectionId: string, activityId: string, calendarId: string, generation: number): string {
  return `crm${createHash("sha256").update(JSON.stringify([connectionId, activityId, calendarId, generation])).digest("hex")}`;
}

export function normalizeMinutes(values: number[]): number[] {
  return [...new Set(values)].filter((value) => Number.isInteger(value) && value >= 0 && value <= 40320).sort((a, b) => a - b).slice(0, 5);
}

export function isTimezone(value: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: value }).format(); return true; } catch { return false; }
}

export function snapshotFromActivity(activity: ScheduledActivity): SyncSnapshot {
  if (!activity.startAt || !activity.endAt) throw new Error("calendar_schedule_required");
  return {
    title: activity.title, description: activity.description || null,
    schedule: { startAt: activity.startAt.toISOString(), endAt: activity.endAt.toISOString(), timezone: activity.timezone, allDay: activity.allDay },
    reminderMinutes: activity.reminderChannel === "google" ? normalizeMinutes(activity.reminderMinutes) : [],
  };
}

export function validateSchedule(schedule: CalendarSchedule): void {
  const start = new Date(schedule.startAt); const end = new Date(schedule.endAt);
  if (!isTimezone(schedule.timezone) || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) throw new Error("calendar_invalid_schedule");
  // All-day instants are date anchors, NOT local midnight instants. End date is exclusive.
  if (schedule.allDay && (!schedule.startAt.endsWith("T00:00:00.000Z") || !schedule.endAt.endsWith("T00:00:00.000Z"))) throw new Error("calendar_all_day_date_required");
}

export function snapshotFromGoogle(event: GoogleEvent, fallbackTimezone: string): SyncSnapshot {
  if (event.recurrence?.length || event.recurringEventId) throw new Error("calendar_recurring_event_unsupported");
  const allDay = Boolean(event.start?.date);
  if (allDay !== Boolean(event.end?.date)) throw new Error("calendar_invalid_schedule");
  const startAt = allDay ? `${event.start?.date}T00:00:00.000Z` : new Date(event.start?.dateTime ?? "").toISOString();
  const endAt = allDay ? `${event.end?.date}T00:00:00.000Z` : new Date(event.end?.dateTime ?? "").toISOString();
  const timezone = event.start?.timeZone ?? event.end?.timeZone ?? fallbackTimezone;
  const schedule = { startAt, endAt, timezone, allDay };
  validateSchedule(schedule);
  if (!event.summary?.trim() || event.summary.length > 255 || (event.description?.length ?? 0) > 5000) throw new Error("calendar_invalid_content");
  // useDefault cannot be inferred without reading calendar-wide settings. Require explicit reminders.
  if (event.reminders?.useDefault) throw new Error("calendar_default_reminders_unsupported");
  return { title: event.summary, description: event.description || null, schedule, reminderMinutes: normalizeMinutes((event.reminders?.overrides ?? []).filter((rule) => rule.method === "popup").map((rule) => rule.minutes ?? 0)) };
}

export function eventFromSnapshot(snapshot: SyncSnapshot, metadata: { workspaceId: string; activityId: string; linkId: string; generation: number; version: number }): GoogleEvent {
  validateSchedule(snapshot.schedule);
  const { schedule } = snapshot;
  return {
    summary: snapshot.title, description: snapshot.description ?? "",
    start: schedule.allDay ? { date: schedule.startAt.slice(0, 10) } : { dateTime: schedule.startAt, timeZone: schedule.timezone },
    end: schedule.allDay ? { date: schedule.endAt.slice(0, 10) } : { dateTime: schedule.endAt, timeZone: schedule.timezone },
    reminders: { useDefault: false, overrides: normalizeMinutes(snapshot.reminderMinutes).map((minutes) => ({ method: "popup", minutes })) },
    extendedProperties: { private: { scalynsWorkspaceId: metadata.workspaceId, scalynsActivityId: metadata.activityId, scalynsLinkId: metadata.linkId, scalynsGeneration: String(metadata.generation), scalynsVersion: String(metadata.version) } },
  };
}

export function equalValue(left: unknown, right: unknown): boolean { return JSON.stringify(left) === JSON.stringify(right); }

export function threeWayMerge(base: SyncSnapshot, crm: SyncSnapshot, google: SyncSnapshot): { merged: SyncSnapshot; conflicts: SyncField[] } {
  const merged = { ...crm }; const conflicts: SyncField[] = [];
  for (const field of syncFields) {
    const localChanged = !equalValue(base[field], crm[field]);
    const remoteChanged = !equalValue(base[field], google[field]);
    if (localChanged && remoteChanged && !equalValue(crm[field], google[field])) conflicts.push(field);
    else if (remoteChanged) Object.assign(merged, { [field]: google[field] });
  }
  return { merged, conflicts };
}

export function matchesManagedEvent(event: GoogleEvent, link: { id: string; workspaceId: string; activityId: string; generation: number }): boolean {
  const meta = event.extendedProperties?.private;
  return meta?.scalynsLinkId === link.id && meta.scalynsWorkspaceId === link.workspaceId && meta.scalynsActivityId === link.activityId && meta.scalynsGeneration === String(link.generation);
}

export function shouldPublish(activity: { status: string; archivedAt: Date | null; calendarSyncEnabled: boolean; startAt: Date | null; endAt: Date | null; ownerMembershipId: string }, connection: { membershipId: string; enabled: boolean; calendarId: string | null }): boolean {
  return connection.enabled && Boolean(connection.calendarId) && activity.ownerMembershipId === connection.membershipId && activity.status === "pending" && !activity.archivedAt && activity.calendarSyncEnabled && Boolean(activity.startAt && activity.endAt);
}
