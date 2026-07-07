import type { DbClient } from "../client.js";
import { activityTypes } from "../schema/index.js";

const defaultActivityTypes = [
  { color: "#64748b", icon: "check-square", key: "task", label: "Task" },
  { color: "#0ea5e9", icon: "phone", key: "call", label: "Call" },
  { color: "#8b5cf6", icon: "calendar", key: "meeting", label: "Meeting" },
  { color: "#f59e0b", icon: "mail", key: "email_followup", label: "Email follow-up" },
  { color: "#10b981", icon: "note", key: "note", label: "Note" },
  { color: "#ef4444", icon: "map-pin", key: "visit", label: "Visit" },
] as const;

export async function seedActivityTypes(db: DbClient): Promise<void> {
  await db.insert(activityTypes).values([...defaultActivityTypes]).onConflictDoNothing();
}
