import { createHash } from "node:crypto";
import { z } from "zod";
import { badRequest } from "../../shared/http/errors.js";

const cursorSchema = z.object({ id: z.string().uuid(), activityAt: z.string().datetime().nullable(), scope: z.string().length(64) }).strict();
export function inboxCursorScope(workspaceId: string, input: { channel?: string; channelId?: string; provider?: string; q?: string; status?: string; unread?: boolean; unresponded?: boolean }): string {
  return createHash("sha256").update(JSON.stringify([workspaceId, input.channel ?? "", input.channelId ?? "", input.provider ?? "", input.q?.trim().toLowerCase() ?? "", input.status ?? "all", Boolean(input.unread), Boolean(input.unresponded)])).digest("hex");
}
export function readInboxCursor(value: string | undefined, scope: string) {
  if (!value) return undefined;
  try {
    const cursor = cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    if (cursor.scope !== scope) throw new Error("cursor_scope_mismatch");
    return cursor;
  } catch { throw badRequest("inbox_cursor_invalid"); }
}
export function writeInboxCursor(id: string, activityAt: Date | null, scope: string): string {
  return Buffer.from(JSON.stringify({ id, activityAt: activityAt?.toISOString() ?? null, scope })).toString("base64url");
}
