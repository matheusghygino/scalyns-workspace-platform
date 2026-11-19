import { and, eq, isNull } from "drizzle-orm";

import type { DbClient } from "../client.js";
import { pipelineStages, pipelines, workspaces } from "../schema/index.js";

/** Native pipeline templates are generic (services in general, not a specific vertical).
 * Users create their own models on top; these keys are stable so integrations and
 * native analytics can rely on them. */
export const nativePipelineDefinitions = [
  {
    key: "sales",
    purpose: "sales",
    name: "Sales — New business",
    isDefault: true,
    stages: [
      { name: "New", key: "new", color: "#64748b", order: 10, type: "open", isProtected: false, probability: 10 },
      { name: "Contacted", key: "contacted", color: "#2563eb", order: 20, type: "open", isProtected: false, probability: 40 },
      { name: "Quote", key: "quote", color: "#7c3aed", order: 30, type: "open", isProtected: false, probability: 60 },
      { name: "Service scheduled", key: "service_scheduled", color: "#0891b2", order: 40, type: "open", isProtected: false, probability: 80 },
      { name: "Won", key: "won", color: "#16a34a", order: 50, type: "won", isProtected: true, probability: 100 },
      { name: "Lost", key: "lost", color: "#dc2626", order: 60, type: "lost", isProtected: true, probability: 0 },
    ],
  },
  {
    key: "follow_up",
    purpose: "customers",
    name: "Clientes",
    isDefault: false,
    stages: [
      { name: "Active", key: "active", color: "#16a34a", order: 10, type: "open", isProtected: false, probability: 90 },
      { name: "Next service scheduled", key: "service_scheduled", color: "#0891b2", order: 20, type: "open", isProtected: false, probability: 80 },
      { name: "Recurring", key: "recurring", color: "#0e7490", order: 30, type: "open", isProtected: false, probability: 95 },
      { name: "Follow up", key: "follow_up", color: "#2563eb", order: 40, type: "open", isProtected: false, probability: 50 },
      { name: "Lost", key: "lost", color: "#dc2626", order: 50, type: "lost", isProtected: true, probability: 0 },
    ],
  },
  {
    key: "re_engagement",
    purpose: "reactivation",
    name: "Re-engagement — Reactivation",
    isDefault: false,
    stages: [
      { name: "Eligible", key: "eligible", color: "#f59e0b", order: 10, type: "open", isProtected: false, probability: 20 },
      { name: "Contacted", key: "contacted", color: "#2563eb", order: 20, type: "open", isProtected: false, probability: 40 },
      { name: "Responded", key: "responded", color: "#7c3aed", order: 30, type: "open", isProtected: false, probability: 60 },
      { name: "Return scheduled", key: "return_scheduled", color: "#0891b2", order: 40, type: "open", isProtected: false, probability: 80 },
      { name: "Reactivated", key: "reactivated", color: "#16a34a", order: 50, type: "won", isProtected: true, probability: 100 },
      { name: "Closed", key: "closed", color: "#64748b", order: 60, type: "lost", isProtected: true, probability: 0 },
    ],
  },
] as const;

/** Legacy single-pipeline helper; kept for existing call sites that only need Sales. */
export async function createDefaultPipeline(db: DbClient, input: { createdByMembershipId?: string | null; workspaceId: string }) {
  return createNativePipeline(db, input.workspaceId, "sales", input.createdByMembershipId ?? null);
}

/** Idempotently provision one native pipeline and its stages, preserving existing stage keys. */
export async function createNativePipeline(db: DbClient, workspaceId: string, key: string, createdByMembershipId: string | null) {
  const definition = nativePipelineDefinitions.find((entry) => entry.key === key)!;
  const [existing] = await db.select().from(pipelines).where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.key, key), isNull(pipelines.archivedAt))).limit(1);
  let pipeline = existing;
  if (!pipeline) {
    const [created] = await db
      .insert(pipelines)
      .values({ createdByMembershipId, ownerMembershipId: createdByMembershipId, visibility: "workspace", legacyAccess: !createdByMembershipId, isDefault: definition.isDefault, key: definition.key, purpose: definition.purpose, name: definition.name, workspaceId })
      .returning();
    if (!created) throw new Error("native_pipeline_create_failed");
    pipeline = created;
  }
  const currentStages = await db.select().from(pipelineStages).where(and(eq(pipelineStages.pipelineId, pipeline.id), isNull(pipelineStages.archivedAt)));
  const existingKeys = new Set(currentStages.map((stage) => stage.key));
  const missing = definition.stages.filter((stage) => !existingKeys.has(stage.key));
  if (missing.length) await db.insert(pipelineStages).values(missing.map((stage) => ({ ...stage, pipelineId: pipeline.id, workspaceId })));
  return pipeline;
}

export async function seedNativePipelines(db: DbClient, workspaceId: string, createdByMembershipId?: string | null) {
  for (const definition of nativePipelineDefinitions) {
    await createNativePipeline(db, workspaceId, definition.key, createdByMembershipId ?? null);
  }
}

export async function seedDefaultPipelines(db: DbClient): Promise<void> {
  const rows = await db.select({ id: workspaces.id }).from(workspaces).where(isNull(workspaces.archivedAt));
  for (const row of rows) {
    await seedNativePipelines(db, row.id);
  }
}
