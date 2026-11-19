import { and, eq, isNull, or } from "drizzle-orm";
import { fieldDefinitions, type db } from "@scalyns/db";
import type { FieldEntityType } from "./fields.validators.js";

export async function findFields(database: typeof db, workspaceId: string, entityType: FieldEntityType) {
  return database
    .select()
    .from(fieldDefinitions)
    .where(and(eq(fieldDefinitions.entityType, entityType), or(isNull(fieldDefinitions.workspaceId), eq(fieldDefinitions.workspaceId, workspaceId))));
}

export async function findFieldById(database: typeof db, workspaceId: string, fieldId: string) {
  const [field] = await database.select().from(fieldDefinitions).where(and(eq(fieldDefinitions.id, fieldId), eq(fieldDefinitions.workspaceId, workspaceId))).limit(1);

  return field ?? null;
}

export async function createFieldRecord(database: typeof db, input: typeof fieldDefinitions.$inferInsert) {
  const [field] = await database.insert(fieldDefinitions).values(input).returning();

  if (!field) {
    throw new Error("field_create_failed");
  }

  return field;
}

export async function updateFieldRecord(database: typeof db, workspaceId: string, fieldId: string, input: Partial<typeof fieldDefinitions.$inferInsert>) {
  const [field] = await database.update(fieldDefinitions).set({ ...input, updatedAt: new Date() }).where(and(eq(fieldDefinitions.id, fieldId), eq(fieldDefinitions.workspaceId, workspaceId))).returning();

  return field ?? null;
}

export async function deleteFieldRecord(database: typeof db, workspaceId: string, fieldId: string) {
  const [field] = await database.delete(fieldDefinitions).where(and(eq(fieldDefinitions.id, fieldId), eq(fieldDefinitions.workspaceId, workspaceId))).returning();

  return field ?? null;
}
