import { and, eq } from "drizzle-orm";
import { aiReportExecutiveRevisions, aiReportItems, aiReports, type db } from "@scalyns/db";
import type { AiReportCoverage, AiReportExecutive, AiReportMetrics, AiReportNarrative } from "@scalyns/api-contracts";
import { buildExecutiveReport } from "./ai.report-executive.js";

/** Caller supplies a transaction; previous editions remain reproducible in the revision ledger. */
export async function saveExecutiveSnapshot(database: typeof db, input: { reportId: string; workspaceId: string; locale: string; metrics: AiReportMetrics | null; coverage: AiReportCoverage; narrative: AiReportNarrative | null }) {
  const [row] = await database.select({ executive: aiReports.executive }).from(aiReports).where(and(eq(aiReports.id, input.reportId), eq(aiReports.workspaceId, input.workspaceId))).for("update");
  const previous = row?.executive as unknown as AiReportExecutive | null;
  const people = await database.select({ name: aiReportItems.name }).from(aiReportItems).where(and(eq(aiReportItems.reportId, input.reportId), eq(aiReportItems.workspaceId, input.workspaceId)));
  const executive = buildExecutiveReport(input, Number(previous?.revision ?? 0) + 1, people.map((person) => person.name));
  await database.insert(aiReportExecutiveRevisions).values({ workspaceId: input.workspaceId, reportId: input.reportId, revision: executive.revision, executive: executive as unknown as Record<string, unknown>, businessMetrics: input.metrics?.business as unknown as Record<string, unknown> ?? {} });
  await database.update(aiReports).set({ executive: executive as unknown as Record<string, unknown>, updatedAt: new Date() }).where(and(eq(aiReports.id, input.reportId), eq(aiReports.workspaceId, input.workspaceId)));
  return executive;
}
