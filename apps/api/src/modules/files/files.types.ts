export type FileEntityType = "lead" | "activity" | "work_request";
export interface FileParent { entityType: FileEntityType; entityId: string }
export interface FileActor { workspaceId: string; membershipId: string; userId: string }

export interface PrivateFileMetadata {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
}

export const MAX_FILES_PER_ENTITY = 50;
export const MAX_FILES_PER_WORKSPACE = 10_000;
export const UPLOAD_DEADLINE_MS = 5 * 60 * 1000;
export const UPLOAD_RESERVATION_MS = 15 * 60 * 1000;
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
