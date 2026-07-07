import type { db } from "@scalyns/db";

import { forbidden, notFound } from "../../shared/http/errors.js";
import { createFieldRecord, deleteFieldRecord, findFieldById, findFields, updateFieldRecord } from "./fields.repository.js";

export async function listFields(database: typeof db, workspaceId: string, entityType: "contact" | "organization" | "lead") {
  return findFields(database, workspaceId, entityType);
}

export async function createField(database: typeof db, input: Parameters<typeof createFieldRecord>[1], actor: { membershipId: string; workspaceId: string }) {
  return createFieldRecord(database, { ...input, createdByMembershipId: actor.membershipId, isSystem: false, workspaceId: actor.workspaceId });
}

export async function updateField(database: typeof db, fieldId: string, input: Parameters<typeof updateFieldRecord>[3], actor: { workspaceId: string }) {
  const field = await findFieldById(database, actor.workspaceId, fieldId);

  if (!field) {
    throw notFound("field_not_found");
  }

  if (field.isSystem) {
    throw forbidden("system_field_is_protected");
  }

  const updated = await updateFieldRecord(database, actor.workspaceId, fieldId, input);

  if (!updated) {
    throw notFound("field_not_found");
  }

  return updated;
}

export async function deleteField(database: typeof db, fieldId: string, actor: { workspaceId: string }) {
  const field = await findFieldById(database, actor.workspaceId, fieldId);

  if (!field) {
    throw notFound("field_not_found");
  }

  if (field.isSystem) {
    throw forbidden("system_field_is_protected");
  }

  await deleteFieldRecord(database, actor.workspaceId, fieldId);
}
