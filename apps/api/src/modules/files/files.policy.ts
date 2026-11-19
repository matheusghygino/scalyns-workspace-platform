import { conflict, payloadTooLarge } from "../../shared/http/errors.js";
import { MAX_FILES_PER_ENTITY, MAX_FILES_PER_WORKSPACE } from "./files.types.js";

export function reserveFileCapacity(input: { usedBytes: number; reservedBytes: number; entityCount: number; workspaceCount: number; maxBytes: number; quotaBytes: number }): number {
  for (const value of Object.values(input)) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("invalid_private_file_capacity");
  }
  if (input.maxBytes === 0 || input.quotaBytes === 0) throw new Error("invalid_private_file_capacity");
  if (input.entityCount >= MAX_FILES_PER_ENTITY) throw conflict("file_entity_count_limit");
  if (input.workspaceCount >= MAX_FILES_PER_WORKSPACE) throw conflict("file_workspace_count_limit");
  const available = input.quotaBytes - input.usedBytes - input.reservedBytes;
  if (available <= 0) throw payloadTooLarge("file_workspace_quota_exceeded");
  return Math.min(input.maxBytes, available);
}
