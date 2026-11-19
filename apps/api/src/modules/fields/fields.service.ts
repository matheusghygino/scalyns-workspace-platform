import type { db } from "@scalyns/db";

import { badRequest, forbidden, notFound } from "../../shared/http/errors.js";
import { createFieldRecord, deleteFieldRecord, findFieldById, findFields, updateFieldRecord } from "./fields.repository.js";
import type { FieldEntityType } from "./fields.validators.js";

export async function listFields(database: typeof db, workspaceId: string, entityType: FieldEntityType) {
  return findFields(database, workspaceId, entityType);
}

export async function validateCustomFieldValues(
  database: typeof db,
  workspaceId: string,
  entityType: FieldEntityType,
  values: Record<string, unknown>,
) {
  const fields = (await findFields(database, workspaceId, entityType)).filter((field) => !field.isSystem);
  for (const field of fields) {
    const value = values[field.key];
    if (field.isRequired && isEmpty(value)) throw badRequest(`custom_field_required:${field.key}`);
    if (isEmpty(value)) continue;

    if ((field.dataType === "number" || field.dataType === "currency") && (typeof value !== "number" || !Number.isFinite(value))) {
      throw badRequest(`custom_field_invalid_number:${field.key}`);
    }
    if (field.dataType === "boolean" && typeof value !== "boolean") throw badRequest(`custom_field_invalid_boolean:${field.key}`);
    if ((field.dataType === "select" || field.dataType === "multi_select") && !hasAllowedOptions(field.options, value, field.dataType === "multi_select")) {
      throw badRequest(`custom_field_invalid_option:${field.key}`);
    }
  }
}

function isEmpty(value: unknown) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

function hasAllowedOptions(options: unknown, value: unknown, multiple: boolean) {
  const allowed = Array.isArray(options) ? options.map(String) : [];
  const values = multiple ? (Array.isArray(value) ? value : []) : [value];
  return values.length > 0 && values.every((item) => typeof item === "string" && allowed.includes(item));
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
