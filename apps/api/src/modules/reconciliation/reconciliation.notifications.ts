import { eq } from "drizzle-orm";
import { reconciliationNotifications, type db } from "@scalyns/db";

import { getSlackBotToken, postSlackMessage } from "../slack/slack.service.js";
import type { ReconciliationRules } from "./reconciliation.model.js";

type CaseRow = {
  id: string;
  workspaceId: string;
  version: number;
  caseType: string;
  severity: string;
  title: string;
  summary: string | null;
};

const severityRank: Record<string, number> = { info: 0, warning: 1, critical: 2 };

export async function notifyReconciliationCase(database: typeof db, caseRow: CaseRow, rules: ReconciliationRules) {
  const connectionId = typeof rules.notifySlackConnectionId === "string" ? rules.notifySlackConnectionId : "";
  const channelId = typeof rules.notifySlackChannelId === "string" ? rules.notifySlackChannelId : "";
  if (!connectionId || !channelId) return;
  const minimum = typeof rules.notifyMinimumSeverity === "string" ? rules.notifyMinimumSeverity : "critical";
  if ((severityRank[caseRow.severity] ?? 0) < (severityRank[minimum] ?? 2)) return;
  const allowed = String(rules.notifyCaseTypes ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  if (allowed.length && !allowed.includes(caseRow.caseType)) return;
  const dedupeKey = `case:${caseRow.id}:v${caseRow.version}`;
  const [queued] = await database.insert(reconciliationNotifications).values({
    workspaceId: caseRow.workspaceId,
    caseId: caseRow.id,
    channel: "slack",
    target: channelId,
    dedupeKey,
    payload: { title: caseRow.title, severity: caseRow.severity, caseType: caseRow.caseType },
    updatedAt: new Date(),
  }).onConflictDoNothing({ target: [reconciliationNotifications.workspaceId, reconciliationNotifications.dedupeKey] }).returning();
  if (!queued) return;
  try {
    const token = await getSlackBotToken(database, connectionId, process.env.SECRETS_ENCRYPTION_KEY);
    const result = await postSlackMessage({ channelId, token, text: `[Scalyns] Conciliação ${caseRow.severity}: ${caseRow.title}` });
    await database.update(reconciliationNotifications).set({ state: "sent", sentAt: new Date(), updatedAt: new Date(), lastError: null }).where(eq(reconciliationNotifications.id, queued.id));
    return { sent: true, ts: result.ts };
  } catch (error) {
    await database.update(reconciliationNotifications).set({ state: "failed", attempts: 1, lastError: error instanceof Error ? error.message.slice(0, 500) : "notification_failed", updatedAt: new Date() }).where(eq(reconciliationNotifications.id, queued.id));
    return { sent: false };
  }
}
