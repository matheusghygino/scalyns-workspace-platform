import { and, eq, isNull } from "drizzle-orm";

import type { DbClient } from "../client.js";
import { pipelineStages, pipelines, workspaces } from "../schema/index.js";

const defaultStages = [
  { name: "New", key: "new", color: "#64748b", order: 10, type: "open", isProtected: false, probability: 10 },
  { name: "Contacted", key: "contacted", color: "#2563eb", order: 20, type: "open", isProtected: false, probability: 40 },
  { name: "Won", key: "won", color: "#16a34a", order: 30, type: "won", isProtected: true, probability: 100 },
  { name: "Lost", key: "lost", color: "#dc2626", order: 40, type: "lost", isProtected: true, probability: 0 },
] as const;

export async function createDefaultPipeline(db: DbClient, input: { createdByMembershipId?: string | null; workspaceId: string }) {
  const [existing] = await db.select().from(pipelines).where(and(eq(pipelines.workspaceId, input.workspaceId), eq(pipelines.key, "sales"), isNull(pipelines.archivedAt))).limit(1);

  if (existing) {
    return existing;
  }

  const [pipeline] = await db
    .insert(pipelines)
    .values({ createdByMembershipId: input.createdByMembershipId ?? null, isDefault: true, key: "sales", name: "Sales", workspaceId: input.workspaceId })
    .returning();

  if (!pipeline) {
    throw new Error("default_pipeline_create_failed");
  }

  await db.insert(pipelineStages).values(defaultStages.map((stage) => ({ ...stage, pipelineId: pipeline.id, workspaceId: input.workspaceId })));

  return pipeline;
}

export async function seedDefaultPipelines(db: DbClient): Promise<void> {
  const rows = await db.select({ id: workspaces.id }).from(workspaces).where(isNull(workspaces.archivedAt));

  for (const row of rows) {
    await createDefaultPipeline(db, { workspaceId: row.id });
  }
}
