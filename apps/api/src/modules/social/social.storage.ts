import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { finished } from "node:stream/promises";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import type { ApiEnv } from "../../shared/env.js";
import { badRequest } from "../../shared/http/errors.js";

export interface StoredObject {
  storageKey: string;
  publicUrl: string | null;
  sizeBytes: number;
  contentType: string;
}

export interface SocialMediaStorage {
  put(input: {
    workspaceId: string;
    fileName: string;
    contentType: string;
    bytes: Buffer;
  }): Promise<StoredObject>;
  read(storageKey: string): Promise<{ stream: Readable; contentType?: string; sizeBytes?: number }>;
  remove(storageKey: string): Promise<void>;
  publicUrl(storageKey: string, env: ApiEnv): string | null;
  verifyPublicSignature(
    storageKey: string,
    expires: number,
    signature: string,
    env: ApiEnv,
  ): boolean;
}

function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "asset";
}

function extensionFor(contentType: string): string {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  if (contentType === "video/mp4") return "mp4";
  if (contentType === "video/quicktime") return "mov";
  return "bin";
}

function publicBase(env: ApiEnv): string {
  if (env.socialMediaPublicBaseUrl) return env.socialMediaPublicBaseUrl.replace(/\/$/, "");
  if (env.nodeEnv === "production" && env.publicAppUrl)
    return `${env.publicAppUrl.replace(/\/$/, "")}/api`;
  return `http://localhost:${env.port}`;
}

function signPublic(storageKey: string, expires: number, env: ApiEnv): string {
  const secret = env.socialMediaSigningSecret ?? env.secretsEncryptionKey;
  if (!secret) throw badRequest("social_media_signing_secret_required");
  return createHmac("sha256", secret).update(`${storageKey}:${expires}`).digest("base64url");
}

function localPublicUrl(storageKey: string, env: ApiEnv): string {
  const expires = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
  const url = new URL(`${publicBase(env)}/social/media/public`);
  url.searchParams.set("key", storageKey);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("signature", signPublic(storageKey, expires, env));
  return url.toString();
}

export class LocalSocialMediaStorage implements SocialMediaStorage {
  private ready?: Promise<string>;
  constructor(private readonly directory: string) {}

  private root(): Promise<string> {
    this.ready ??= (async () => {
      const root = isAbsolute(this.directory)
        ? this.directory
        : resolve(process.cwd(), this.directory);
      await mkdir(root, { recursive: true, mode: 0o700 });
      return root;
    })();
    return this.ready;
  }

  async put(input: {
    workspaceId: string;
    fileName: string;
    contentType: string;
    bytes: Buffer;
  }): Promise<StoredObject> {
    const root = await this.root();
    const storageKey =
      `${input.workspaceId}/${randomUUID()}.${extensionFor(input.contentType)}`.replaceAll(
        "\\",
        "/",
      );
    const target = join(root, storageKey);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const writable = createWriteStream(target, { flags: "wx", mode: 0o600 });
    writable.end(input.bytes);
    await finished(writable);
    return {
      contentType: input.contentType,
      publicUrl: null,
      sizeBytes: input.bytes.byteLength,
      storageKey,
    };
  }

  async read(storageKey: string) {
    const root = await this.root();
    const target = join(root, storageKey);
    const info = await lstat(target).catch(() => null);
    if (!info?.isFile()) throw badRequest("social_media_not_found");
    return { stream: createReadStream(target), sizeBytes: info.size };
  }

  async remove(storageKey: string) {
    const root = await this.root();
    await unlink(join(root, storageKey)).catch(() => undefined);
  }

  publicUrl(storageKey: string, env: ApiEnv): string {
    return localPublicUrl(storageKey, env);
  }

  verifyPublicSignature(
    storageKey: string,
    expires: number,
    signature: string,
    env: ApiEnv,
  ): boolean {
    if (!Number.isSafeInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
    const supplied = Buffer.from(signature, "base64url");
    const expected = Buffer.from(signPublic(storageKey, expires, env), "base64url");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
}

export class S3SocialMediaStorage implements SocialMediaStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  constructor(private readonly env: ApiEnv) {
    if (
      !env.socialMediaS3Region ||
      !env.socialMediaS3Bucket ||
      !env.socialMediaS3AccessKeyId ||
      !env.socialMediaS3SecretAccessKey
    ) {
      throw new Error("social_media_s3_configuration_incomplete");
    }
    this.bucket = env.socialMediaS3Bucket;
    this.client = new S3Client({
      credentials: {
        accessKeyId: env.socialMediaS3AccessKeyId,
        secretAccessKey: env.socialMediaS3SecretAccessKey,
      },
      endpoint: env.socialMediaS3Endpoint,
      forcePathStyle: env.socialMediaS3ForcePathStyle,
      region: env.socialMediaS3Region,
    });
  }

  async put(input: {
    workspaceId: string;
    fileName: string;
    contentType: string;
    bytes: Buffer;
  }): Promise<StoredObject> {
    const storageKey = `${input.workspaceId}/${randomUUID()}-${safeFileName(input.fileName)}`;
    await this.client.send(
      new PutObjectCommand({
        Body: input.bytes,
        Bucket: this.bucket,
        ContentLength: input.bytes.byteLength,
        ContentType: input.contentType,
        Key: storageKey,
      }),
    );
    return {
      contentType: input.contentType,
      publicUrl: this.publicUrl(storageKey, this.env),
      sizeBytes: input.bytes.byteLength,
      storageKey,
    };
  }

  async read(storageKey: string) {
    const head = await this.client.send(
      new HeadObjectCommand({ Bucket: this.bucket, Key: storageKey }),
    );
    const object = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: storageKey }),
    );
    if (!object.Body) throw badRequest("social_media_not_found");
    return {
      contentType: head.ContentType,
      sizeBytes: head.ContentLength,
      stream: object.Body as Readable,
    };
  }

  async remove(storageKey: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }));
  }

  publicUrl(storageKey: string, env: ApiEnv): string | null {
    const base = env.socialMediaPublicBaseUrl?.replace(/\/$/, "");
    if (base) return `${base}/${storageKey}`;
    if (env.socialMediaS3Endpoint)
      return `${env.socialMediaS3Endpoint.replace(/\/$/, "")}/${env.socialMediaS3Bucket}/${storageKey}`;
    return null;
  }

  verifyPublicSignature(): boolean {
    return false;
  }
}

const localStores = new Map<string, LocalSocialMediaStorage>();
const s3Stores = new WeakMap<ApiEnv, S3SocialMediaStorage>();

export function socialMediaStorage(env: ApiEnv): SocialMediaStorage {
  if (env.socialMediaStorage === "s3") {
    let storage = s3Stores.get(env);
    if (!storage) {
      storage = new S3SocialMediaStorage(env);
      s3Stores.set(env, storage);
    }
    return storage;
  }
  let storage = localStores.get(env.socialMediaDir);
  if (!storage) {
    storage = new LocalSocialMediaStorage(env.socialMediaDir);
    localStores.set(env.socialMediaDir, storage);
  }
  return storage;
}

export async function readStoredMedia(storage: SocialMediaStorage, storageKey: string) {
  return await storage.read(storageKey);
}
