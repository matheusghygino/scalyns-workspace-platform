import { and, desc, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { auditLogs, crmFiles, crmFileUploadReservations, workspaces, type db } from "@scalyns/db";

import { conflict, notFound } from "../../shared/http/errors.js";
import { reserveFileCapacity } from "./files.policy.js";
import { UPLOAD_RESERVATION_MS, type FileActor, type FileParent, type PrivateFileMetadata } from "./files.types.js";

export type PrivateFileRecord = typeof crmFiles.$inferSelect;
type FileTransaction = Parameters<Parameters<typeof db["transaction"]>[0]>[0];

export function fileParentColumns(parent: FileParent) {
  return { activityId: parent.entityType === "activity" ? parent.entityId : null, leadId: parent.entityType === "lead" ? parent.entityId : null, workRequestId: parent.entityType === "work_request" ? parent.entityId : null };
}

export function parentOfFile(file: Pick<PrivateFileRecord, "leadId" | "activityId" | "workRequestId">): FileParent {
  if (file.leadId) return { entityId: file.leadId, entityType: "lead" };
  if (file.activityId) return { entityId: file.activityId, entityType: "activity" };
  if (file.workRequestId) return { entityId: file.workRequestId, entityType: "work_request" };
  throw new Error("private_file_missing_parent");
}

function parentCondition(table: typeof crmFiles | typeof crmFileUploadReservations, parent: FileParent) {
  return eq(parent.entityType === "lead" ? table.leadId : parent.entityType === "activity" ? table.activityId : table.workRequestId, parent.entityId);
}

async function lockWorkspace(transaction: FileTransaction, workspaceId: string) {
  const [workspace] = await transaction.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
  if (!workspace) throw notFound("workspace_not_found");
}

export async function reserveUpload(database: typeof db, input: { id: string; actor: FileActor; parent: FileParent; maxBytes: number; quotaBytes: number }) {
  return database.transaction(async (transaction) => {
    await lockWorkspace(transaction, input.actor.workspaceId);
    const now = new Date();
    await transaction.delete(crmFileUploadReservations).where(and(eq(crmFileUploadReservations.workspaceId, input.actor.workspaceId), lte(crmFileUploadReservations.expiresAt, now)));
    const [usage] = await transaction.select({ bytes: sql<number>`coalesce(sum(${crmFiles.sizeBytes}), 0)::float8`, count: sql<number>`count(*)::integer` }).from(crmFiles).where(and(eq(crmFiles.workspaceId, input.actor.workspaceId), isNull(crmFiles.storageRemovedAt)));
    const [reservations] = await transaction.select({ bytes: sql<number>`coalesce(sum(${crmFileUploadReservations.reservedBytes}), 0)::float8`, count: sql<number>`count(*)::integer` }).from(crmFileUploadReservations).where(eq(crmFileUploadReservations.workspaceId, input.actor.workspaceId));
    const [parentFiles] = await transaction.select({ count: sql<number>`count(*)::integer` }).from(crmFiles).where(and(eq(crmFiles.workspaceId, input.actor.workspaceId), parentCondition(crmFiles, input.parent), isNull(crmFiles.archivedAt)));
    const [parentReservations] = await transaction.select({ count: sql<number>`count(*)::integer` }).from(crmFileUploadReservations).where(and(eq(crmFileUploadReservations.workspaceId, input.actor.workspaceId), parentCondition(crmFileUploadReservations, input.parent)));
    const reservedBytes = reserveFileCapacity({ entityCount: (parentFiles?.count ?? 0) + (parentReservations?.count ?? 0), maxBytes: input.maxBytes, quotaBytes: input.quotaBytes, reservedBytes: reservations?.bytes ?? 0, usedBytes: usage?.bytes ?? 0, workspaceCount: (usage?.count ?? 0) + (reservations?.count ?? 0) });
    await transaction.insert(crmFileUploadReservations).values({ ...fileParentColumns(input.parent), expiresAt: new Date(now.getTime() + UPLOAD_RESERVATION_MS), id: input.id, reservedBytes, workspaceId: input.actor.workspaceId });
    return reservedBytes;
  });
}

export async function releaseUpload(database: typeof db, workspaceId: string, id: string) {
  await database.delete(crmFileUploadReservations).where(and(eq(crmFileUploadReservations.id, id), eq(crmFileUploadReservations.workspaceId, workspaceId)));
}

export async function commitUpload(database: typeof db, input: { id: string; actor: FileActor; parent: FileParent; metadata: PrivateFileMetadata }) {
  return database.transaction(async (transaction) => {
    await lockWorkspace(transaction, input.actor.workspaceId);
    const [reservation] = await transaction.select().from(crmFileUploadReservations).where(and(eq(crmFileUploadReservations.id, input.id), eq(crmFileUploadReservations.workspaceId, input.actor.workspaceId), parentCondition(crmFileUploadReservations, input.parent), gt(crmFileUploadReservations.expiresAt, new Date()))).for("update");
    if (!reservation || input.metadata.sizeBytes > reservation.reservedBytes) throw conflict("file_upload_reservation_expired");
    const [file] = await transaction.insert(crmFiles).values({ ...input.metadata, ...fileParentColumns(input.parent), id: input.id, storageKey: input.id, uploadedByMembershipId: input.actor.membershipId, uploadedByUserId: input.actor.userId, workspaceId: input.actor.workspaceId }).returning();
    if (!file) throw new Error("private_file_create_failed");
    await transaction.delete(crmFileUploadReservations).where(eq(crmFileUploadReservations.id, input.id));
    await transaction.insert(auditLogs).values({ action: "file.uploaded", actorMembershipId: input.actor.membershipId, actorUserId: input.actor.userId, metadata: { ...input.parent, contentType: file.contentType, sizeBytes: file.sizeBytes, checksumSha256: file.checksumSha256 }, resourceId: file.id, resourceType: "crm_file", workspaceId: input.actor.workspaceId });
    return file;
  });
}

export async function findPrivateFile(database: typeof db, workspaceId: string, id: string) {
  const [file] = await database.select().from(crmFiles).where(and(eq(crmFiles.id, id), eq(crmFiles.workspaceId, workspaceId), isNull(crmFiles.archivedAt))).limit(1);
  return file ?? null;
}

export function listPrivateFiles(database: typeof db, workspaceId: string, parent: FileParent) {
  return database.select().from(crmFiles).where(and(eq(crmFiles.workspaceId, workspaceId), parentCondition(crmFiles, parent), isNull(crmFiles.archivedAt))).orderBy(desc(crmFiles.createdAt));
}

export async function archivePrivateFile(database: typeof db, file: PrivateFileRecord, actor: FileActor) {
  return database.transaction(async (transaction) => {
    const [archived] = await transaction.update(crmFiles).set({ archivedAt: new Date(), archivedByMembershipId: actor.membershipId }).where(and(eq(crmFiles.id, file.id), eq(crmFiles.workspaceId, actor.workspaceId), isNull(crmFiles.archivedAt))).returning();
    if (!archived) throw notFound("file_not_found");
    await transaction.insert(auditLogs).values({ action: "file.deleted", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { ...parentOfFile(file), sizeBytes: file.sizeBytes, policy: "immediate_storage_removal" }, resourceId: file.id, resourceType: "crm_file", workspaceId: actor.workspaceId });
    return archived;
  });
}

export async function markStorageRemoved(database: typeof db, file: Pick<PrivateFileRecord, "workspaceId" | "id">) {
  await database.update(crmFiles).set({ storageRemovedAt: new Date() }).where(and(eq(crmFiles.id, file.id), eq(crmFiles.workspaceId, file.workspaceId), isNotNull(crmFiles.archivedAt), isNull(crmFiles.storageRemovedAt)));
}

export function filesPendingRemoval(database: typeof db) {
  return database.select().from(crmFiles).where(and(isNotNull(crmFiles.archivedAt), isNull(crmFiles.storageRemovedAt))).orderBy(crmFiles.archivedAt).limit(100);
}

export async function isStorageReferenced(database: typeof db, key: string): Promise<boolean> {
  const [file] = await database.select({ id: crmFiles.id }).from(crmFiles).where(and(eq(crmFiles.storageKey, key), isNull(crmFiles.storageRemovedAt))).limit(1);
  if (file) return true;
  const [reservation] = await database.select({ id: crmFileUploadReservations.id }).from(crmFileUploadReservations).where(and(eq(crmFileUploadReservations.id, key), gt(crmFileUploadReservations.expiresAt, new Date()))).limit(1);
  return Boolean(reservation);
}
