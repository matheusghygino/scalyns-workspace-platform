import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import type { db } from "@scalyns/db";

import type { RequestContext } from "../../shared/http/context.js";
import { badRequest, notFound } from "../../shared/http/errors.js";
import { requireWorkspace } from "../../shared/http/middleware.js";
import type { Logger } from "../../shared/logger.js";
import { createAuditLog } from "../audit/audit.repository.js";
import { fileActor, requireFileParent } from "./files.access.js";
import { receivePrivateFile } from "./files.multipart.js";
import { archivePrivateFile, commitUpload, filesPendingRemoval, findPrivateFile, isStorageReferenced, listPrivateFiles, markStorageRemoved, parentOfFile, releaseUpload, reserveUpload, type PrivateFileRecord } from "./files.repository.js";
import { LocalPrivateFileStorage, type PrivateFileStorage, type StagedPrivateFile } from "./files.storage.js";
import { MAX_FILES_PER_ENTITY, ORPHAN_GRACE_MS, type FileParent } from "./files.types.js";
import { fileContentDisposition } from "./files.validation.js";

interface PrivateFileConfig { privateFileDir: string; privateFileMaxBytes: number; privateFileWorkspaceQuotaBytes: number }
const stores = new Map<string, PrivateFileStorage>();
const maintenance = new Map<string, { next: number; running?: Promise<void> }>();

function configuration(env: object): PrivateFileConfig {
  const values = env as Partial<PrivateFileConfig>;
  const config = { privateFileDir: values.privateFileDir ?? "/app/uploads/crm-private", privateFileMaxBytes: values.privateFileMaxBytes ?? 25 * 1024 * 1024, privateFileWorkspaceQuotaBytes: values.privateFileWorkspaceQuotaBytes ?? 1024 * 1024 * 1024 };
  if (!config.privateFileDir || !Number.isSafeInteger(config.privateFileMaxBytes) || config.privateFileMaxBytes <= 0 || !Number.isSafeInteger(config.privateFileWorkspaceQuotaBytes) || config.privateFileWorkspaceQuotaBytes <= 0 || config.privateFileMaxBytes >= Number.MAX_SAFE_INTEGER) throw new Error("invalid_private_file_config");
  return config;
}

function storageFor(context: RequestContext) {
  const config = configuration(context.env);
  let storage = stores.get(config.privateFileDir);
  if (!storage) { storage = new LocalPrivateFileStorage(config.privateFileDir); stores.set(config.privateFileDir, storage); }
  return { config, storage };
}

function serializeFile(file: PrivateFileRecord) {
  return { ...parentOfFile(file), id: file.id, fileName: file.fileName, contentType: file.contentType, sizeBytes: file.sizeBytes, checksumSha256: file.checksumSha256, createdAt: file.createdAt, uploadedByMembershipId: file.uploadedByMembershipId, canPreview: /^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/(plain|csv))$/.test(file.contentType) };
}

export async function listFiles(context: RequestContext, parent: FileParent) {
  await requireFileParent(context, parent, "read");
  const files = await listPrivateFiles(context.db, context.workspace!.id, parent);
  await createAuditLog(context.db, { ...auditActor(context), action: "file.listed", metadata: { ...parent, count: files.length }, resourceId: parent.entityId, resourceType: "crm_file" });
  const { config, storage } = storageFor(context);
  scheduleMaintenance(context, config.privateFileDir, storage);
  return { files: files.map(serializeFile), limits: { maxBytes: config.privateFileMaxBytes, maxFiles: MAX_FILES_PER_ENTITY } };
}

export async function uploadFile(context: RequestContext, parent: FileParent) {
  // The route has already authenticated workspace + CSRF, before touching bytes.
  await requireFileParent(context, parent, "update");
  const actor = fileActor(context);
  const { config, storage } = storageFor(context);
  const id = randomUUID();
  const controller = new AbortController();
  const disconnected = () => { if (!context.response.writableEnded) controller.abort(); };
  context.response.once("close", disconnected);
  let staged: StagedPrivateFile | undefined;
  let committed = false;
  let published = false;
  let removeOnFailure = true;
  let reserved = false;
  try {
    const maxBytes = await reserveUpload(context.db, { actor, id, maxBytes: config.privateFileMaxBytes, parent, quotaBytes: config.privateFileWorkspaceQuotaBytes });
    reserved = true;
    const received = await receivePrivateFile(context.request, { key: id, limitMessage: maxBytes < config.privateFileMaxBytes ? "file_workspace_quota_exceeded" : "file_too_large", maxBytes, signal: controller.signal, storage });
    staged = received.staged;
    // A long upload cannot retain a revoked membership, scope or parent audience.
    await requireWorkspace(context);
    await requireFileParent(context, parent, "update");
    if (controller.signal.aborted) throw badRequest("file_upload_interrupted");
    await staged.commit();
    published = true;
    if (controller.signal.aborted) throw badRequest("file_upload_interrupted");
    let file: PrivateFileRecord;
    try { file = await commitUpload(context.db, { actor, id, metadata: received.metadata, parent }); }
    catch (error) {
      // Resolve an ambiguous DB commit before deleting a published object. If the
      // DB is unavailable, retain it for the orphan collector rather than deleting
      // an object whose transaction may actually have committed.
      const existing = await findPrivateFile(context.db, actor.workspaceId, id).catch(() => undefined);
      if (!existing) { if (existing === undefined) removeOnFailure = false; throw error; }
      file = existing;
    }
    committed = true;
    return { file: serializeFile(file) };
  } catch (error) {
    if (!context.response.headersSent) context.response.setHeader("connection", "close");
    // Do not drain an unbounded rejected body and do not destroy the socket before
    // the router can send the authenticated error response.
    context.request.pause();
    context.response.once("finish", () => { if (!context.request.complete) context.request.destroy(); });
    throw error;
  } finally {
    context.response.removeListener("close", disconnected);
    if (!committed && staged && (!published || removeOnFailure)) await staged.abort().catch((error: unknown) => context.logger.error("Private file upload cleanup failed", error));
    if (reserved && !committed) await releaseUpload(context.db, actor.workspaceId, id).catch((error: unknown) => context.logger.error("Private file reservation cleanup failed", error));
    scheduleMaintenance(context, config.privateFileDir, storage);
  }
}

async function accessibleFile(context: RequestContext, id: string, action: "read" | "update") {
  // UUID and uploader are never authorization predicates.
  const file = await findPrivateFile(context.db, context.workspace!.id, id);
  if (!file) throw notFound("file_not_found");
  await requireFileParent(context, parentOfFile(file), action);
  return file;
}

export async function sendFileContent(context: RequestContext, id: string) {
  const file = await accessibleFile(context, id, "read");
  const { storage } = storageFor(context);
  const object = await storage.open(file.storageKey).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound("file_content_not_found");
    throw error;
  });
  if (object.sizeBytes !== file.sizeBytes) { object.stream.destroy(); throw notFound("file_content_not_found"); }
  const download = context.url.searchParams.get("download") === "1" || !file.contentType.startsWith("image/");
  try {
    await createAuditLog(context.db, { ...auditActor(context), action: "file.content_accessed", metadata: { ...parentOfFile(file), download }, resourceId: file.id, resourceType: "crm_file" });
  } catch (error) { object.stream.destroy(); throw error; }
  context.response.writeHead(200, {
    "content-type": file.contentType,
    "content-length": file.sizeBytes,
    "content-disposition": fileContentDisposition(file.fileName, download),
    "cache-control": "private, no-store, max-age=0",
    "pragma": "no-cache",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "accept-ranges": "none",
  });
  try { await pipeline(object.stream, context.response); }
  catch (error) {
    if (!context.response.destroyed) context.logger.error("Private file content stream failed", error);
    context.response.destroy();
    // The router checks writableEnded. Set it even after a client disconnect,
    // so it cannot attempt to append JSON to a failed binary response.
    if (!context.response.writableEnded) context.response.end();
  }
}

export async function deleteFile(context: RequestContext, id: string) {
  const file = await accessibleFile(context, id, "update");
  await archivePrivateFile(context.db, file, fileActor(context));
  const { config, storage } = storageFor(context);
  let storageRemovalPending = false;
  try { await storage.remove(file.storageKey); await markStorageRemoved(context.db, file); }
  catch (error) { storageRemovalPending = true; context.logger.error("Private file removal queued for retry", error); }
  scheduleMaintenance(context, config.privateFileDir, storage);
  return { ok: true, storageRemovalPending };
}

function auditActor(context: RequestContext) {
  const actor = fileActor(context);
  return { actorMembershipId: actor.membershipId, actorUserId: actor.userId, workspaceId: actor.workspaceId };
}

/** Also callable by an integration-owned scheduled job; requires no running API. */
export async function cleanupPrivateFiles(database: typeof db, storage: PrivateFileStorage, logger: Logger): Promise<void> {
  for (const file of await filesPendingRemoval(database)) {
    try { await storage.remove(file.storageKey); await markStorageRemoved(database, file); }
    catch (error) { logger.error("Private file removal retry failed", error); }
  }
  await storage.collectGarbage(new Date(Date.now() - ORPHAN_GRACE_MS), (key) => isStorageReferenced(database, key));
}

function scheduleMaintenance(context: RequestContext, directory: string, storage: PrivateFileStorage) {
  const previous = maintenance.get(directory);
  if (previous?.running || (previous && previous.next > Date.now())) return;
  const state: { next: number; running?: Promise<void> } = { next: Date.now() + 60 * 60 * 1000 };
  maintenance.set(directory, state);
  state.running = cleanupPrivateFiles(context.db, storage, context.logger).catch((error: unknown) => {
    state.next = Date.now() + 60_000;
    context.logger.error("Private file maintenance failed", error);
  }).finally(() => { state.running = undefined; });
}
