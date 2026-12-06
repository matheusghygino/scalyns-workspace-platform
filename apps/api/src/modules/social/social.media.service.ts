import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { pipeline } from "node:stream/promises";
import { and, eq, inArray } from "drizzle-orm";
import Busboy from "busboy";
import { socialMediaAssets, type db } from "@scalyns/db";

import type { ApiEnv } from "../../shared/env.js";
import { badRequest, notFound, payloadTooLarge } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import type { SocialActor, SocialMediaAssetRecord } from "./social.types.js";
import { socialMediaStorage } from "./social.storage.js";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/quicktime"]);
const publicKeyPattern = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,200}$/;

export function isAllowedSocialMedia(contentType: string): boolean {
  return imageTypes.has(contentType) || videoTypes.has(contentType);
}

export function isVideoContentType(contentType: string): boolean {
  return videoTypes.has(contentType);
}

export function socialAssetPublicUrl(
  asset: Pick<SocialMediaAssetRecord, "publicUrl" | "storageKey">,
  env: ApiEnv,
): string {
  const storage = socialMediaStorage(env);
  const url = storage.publicUrl(asset.storageKey, env) ?? asset.publicUrl;
  if (!url) throw badRequest("social_media_public_url_not_configured");
  return url;
}

export function serializeSocialAsset(asset: SocialMediaAssetRecord) {
  return {
    contentType: asset.contentType,
    durationSeconds: asset.durationSeconds,
    fileName: asset.fileName,
    height: asset.height,
    id: asset.id,
    previewUrl: `/social/media/${asset.id}/content`,
    sizeBytes: asset.sizeBytes,
    status: asset.status,
    width: asset.width,
  };
}

export async function listSocialAssets(database: typeof db, workspaceId: string, ids: string[]) {
  if (!ids.length) return new Map<string, SocialMediaAssetRecord>();
  const rows = await database
    .select()
    .from(socialMediaAssets)
    .where(and(eq(socialMediaAssets.workspaceId, workspaceId), inArray(socialMediaAssets.id, ids)));
  return new Map(rows.map((row) => [row.id, row as SocialMediaAssetRecord]));
}

export async function getSocialAsset(
  database: typeof db,
  workspaceId: string,
  id: string,
): Promise<SocialMediaAssetRecord> {
  const [asset] = await database
    .select()
    .from(socialMediaAssets)
    .where(and(eq(socialMediaAssets.id, id), eq(socialMediaAssets.workspaceId, workspaceId)))
    .limit(1);
  if (!asset) throw notFound("social_media_not_found");
  return asset as SocialMediaAssetRecord;
}

export async function findSocialAssetByKey(
  database: typeof db,
  storageKey: string,
): Promise<SocialMediaAssetRecord | undefined> {
  if (!publicKeyPattern.test(storageKey)) return undefined;
  const [asset] = await database
    .select()
    .from(socialMediaAssets)
    .where(eq(socialMediaAssets.storageKey, storageKey))
    .limit(1);
  return asset as SocialMediaAssetRecord | undefined;
}

export async function uploadSocialAsset(
  context: { db: typeof db; env: ApiEnv; request: IncomingMessage },
  actor: SocialActor,
) {
  const received = await receiveFile(context.request, context.env.socialMediaMaxBytes);
  if (!isAllowedSocialMedia(received.contentType)) throw badRequest("social_media_type_invalid");
  const storage = socialMediaStorage(context.env);
  const stored = await storage.put({
    bytes: received.bytes,
    contentType: received.contentType,
    fileName: received.fileName,
    workspaceId: actor.workspaceId,
  });
  const checksum = createHash("sha256").update(received.bytes).digest("hex");
  const [asset] = await context.db
    .insert(socialMediaAssets)
    .values({
      checksumSha256: checksum,
      contentType: received.contentType,
      fileName: received.fileName,
      publicUrl: stored.publicUrl,
      sizeBytes: received.bytes.byteLength,
      status: "ready",
      storageKey: stored.storageKey,
      storageProvider: context.env.socialMediaStorage,
      uploadedByMembershipId: actor.membershipId,
      workspaceId: actor.workspaceId,
    })
    .returning();
  await createAuditLog(context.db, {
    action: "social.media.uploaded",
    actorMembershipId: actor.membershipId,
    actorUserId: actor.userId,
    metadata: { contentType: received.contentType, sizeBytes: received.bytes.byteLength },
    resourceId: asset!.id,
    resourceType: "social_media_asset",
    workspaceId: actor.workspaceId,
  });
  return serializeSocialAsset(asset as SocialMediaAssetRecord);
}

export async function sendSocialAssetContent(
  context: { db: typeof db; env: ApiEnv; response: import("node:http").ServerResponse },
  workspaceId: string,
  id: string,
) {
  const asset = await getSocialAsset(context.db, workspaceId, id);
  const object = await socialMediaStorage(context.env).read(asset.storageKey);
  context.response.writeHead(200, {
    "cache-control": "private, max-age=60",
    "content-length": object.sizeBytes ?? asset.sizeBytes,
    "content-type": asset.contentType,
    "x-content-type-options": "nosniff",
  });
  await pipeline(object.stream, context.response);
}

export async function sendPublicSocialAsset(context: {
  db: typeof db;
  env: ApiEnv;
  response: import("node:http").ServerResponse;
  url: URL;
}) {
  const key = context.url.searchParams.get("key") ?? "";
  const expires = Number(context.url.searchParams.get("expires") ?? 0);
  const signature = context.url.searchParams.get("signature") ?? "";
  const storage = socialMediaStorage(context.env);
  if (!storage.verifyPublicSignature(key, expires, signature, context.env))
    throw notFound("social_media_not_found");
  const asset = await findSocialAssetByKey(context.db, key);
  if (!asset) throw notFound("social_media_not_found");
  const object = await storage.read(asset.storageKey);
  context.response.writeHead(200, {
    "cache-control": "public, max-age=3600",
    "content-length": object.sizeBytes ?? asset.sizeBytes,
    "content-type": asset.contentType,
    "x-content-type-options": "nosniff",
  });
  await pipeline(object.stream, context.response);
}

async function receiveFile(
  request: IncomingMessage,
  maxBytes: number,
): Promise<{ bytes: Buffer; contentType: string; fileName: string }> {
  const contentType = request.headers["content-type"] ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType))
    throw badRequest("social_media_multipart_required");
  const length = request.headers["content-length"];
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes + 64 * 1024))
    throw payloadTooLarge("social_media_too_large");
  let parser: ReturnType<typeof Busboy>;
  try {
    parser = Busboy({
      headers: request.headers,
      limits: { fields: 0, files: 1, fileSize: maxBytes + 1, parts: 2 },
    });
  } catch {
    throw badRequest("social_media_invalid_multipart");
  }
  return await new Promise((resolve, reject) => {
    let found = false;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      parser.destroy();
      reject(error);
    };
    parser.once("filesLimit", () => fail(badRequest("social_media_one_file_per_request")));
    parser.once("partsLimit", () => fail(badRequest("social_media_one_file_per_request")));
    parser.once("error", () => fail(badRequest("social_media_invalid_multipart")));
    parser.on("file", (name, stream, info) => {
      if (name !== "file" || found) {
        stream.resume();
        fail(badRequest("social_media_one_file_per_request"));
        return;
      }
      found = true;
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) {
          stream.destroy();
          fail(payloadTooLarge("social_media_too_large"));
          return;
        }
        chunks.push(chunk);
      });
      stream.once("limit", () => fail(payloadTooLarge("social_media_too_large")));
      stream.once("error", () => fail(badRequest("social_media_upload_failed")));
      stream.once("end", () => {
        if (settled) return;
        settled = true;
        if (!info.mimeType || !isAllowedSocialMedia(info.mimeType)) {
          reject(badRequest("social_media_type_invalid"));
          return;
        }
        const bytes = Buffer.concat(chunks);
        if (!bytes.byteLength) {
          reject(badRequest("social_media_empty"));
          return;
        }
        resolve({ bytes, contentType: info.mimeType, fileName: info.filename || "asset" });
      });
    });
    request.once("aborted", () => fail(badRequest("social_media_upload_interrupted")));
    request.once("error", () => fail(badRequest("social_media_upload_failed")));
    request.pipe(parser);
  });
}
