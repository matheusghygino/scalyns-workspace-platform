import { createHash } from "node:crypto";
import { extname } from "node:path";
import { Transform, type TransformCallback } from "node:stream";
import { TextDecoder } from "node:util";
import { z } from "zod";

import { badRequest, payloadTooLarge } from "../../shared/http/errors.js";
import type { PrivateFileMetadata } from "./files.types.js";

export const fileParentSchema = z.object({ entityType: z.enum(["lead", "activity", "work_request"]), entityId: z.string().uuid() });
export const fileIdSchema = z.string().uuid();
const UUID_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function assertStorageKey(key: string): void {
  if (!UUID_KEY.test(key)) throw badRequest("invalid_file_storage_key");
}

export function safeFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected here
  if (!raw || raw.length > 1024 || /[\x00-\x1f\x7f]/.test(raw)) throw badRequest("invalid_file_name");
  // Treat both separators as paths on every OS. The name is display-only.
  let name = raw.replace(/\\/g, "/").split("/").pop()!.normalize("NFC")
    .replace(/[<>:"|?*\u202a-\u202e\u2066-\u2069]/g, "_").replace(/^\.+/, "").replace(/[.\s]+$/, "").trim();
  if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw badRequest("invalid_file_name");
  const extension = extname(name).toLowerCase();
  if (!extension || !TYPES[extension]) throw badRequest("file_type_not_supported");
  const base = [...name.slice(0, -extension.length)];
  while (Buffer.byteLength(base.join("") + extension, "utf8") > 240) base.pop();
  name = base.join("").trim() + extension;
  if (!base.length) throw badRequest("invalid_file_name");
  return name;
}

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp",
  ".pdf": "application/pdf", ".txt": "text/plain", ".csv": "text/csv",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const PREFIX_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

/** Bounded memory: only signature/ZIP directory windows, never the whole upload. */
export class PrivateFileValidator extends Transform {
  private size = 0;
  private prefix = Buffer.alloc(0);
  private tail = Buffer.alloc(0);
  private readonly hash = createHash("sha256");
  private readonly decoder: TextDecoder | null;
  private metadata?: PrivateFileMetadata;
  readonly fileName: string;
  readonly contentType: string;

  constructor(fileName: string, declaredMime: string, private readonly maxBytes: number, private readonly limitMessage = "file_too_large") {
    super();
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("invalid_private_file_limit");
    this.fileName = safeFileName(fileName);
    this.contentType = TYPES[extname(this.fileName)]!;
    const declared = declaredMime.toLowerCase().split(";")[0]?.trim();
    const aliases = this.contentType === "image/jpeg" ? ["image/jpg"] : this.contentType === "text/csv" ? ["text/plain", "application/csv", "application/vnd.ms-excel"] : [];
    if (declared && declared !== "application/octet-stream" && declared !== this.contentType && !aliases.includes(declared)) throw badRequest("file_mime_mismatch");
    this.decoder = this.contentType.startsWith("text/") ? new TextDecoder("utf-8", { fatal: true }) : null;
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    try {
      this.size += chunk.length;
      if (this.size > this.maxBytes) throw payloadTooLarge(this.limitMessage);
      this.hash.update(chunk);
      if (this.prefix.length < PREFIX_BYTES) this.prefix = Buffer.concat([this.prefix, chunk.subarray(0, PREFIX_BYTES - this.prefix.length)]);
      this.tail = chunk.length >= TAIL_BYTES ? Buffer.from(chunk.subarray(-TAIL_BYTES)) : Buffer.concat([this.tail.subarray(Math.max(0, this.tail.length + chunk.length - TAIL_BYTES)), chunk]);
      if (this.decoder) validateText(this.decoder.decode(chunk, { stream: true }));
      callback(null, chunk);
    } catch (error) { callback(validationError(error)); }
  }

  override _flush(callback: TransformCallback): void {
    try {
      if (this.size === 0) throw badRequest("file_empty");
      if (this.decoder) { validateText(this.decoder.decode()); rejectActiveText(this.prefix); }
      else validateSignature(this.contentType, this.prefix, this.tail, this.size);
      this.metadata = { checksumSha256: this.hash.digest("hex"), contentType: this.contentType, fileName: this.fileName, sizeBytes: this.size };
      callback();
    } catch (error) { callback(validationError(error)); }
  }

  result(): PrivateFileMetadata {
    if (!this.metadata) throw new Error("file_validation_incomplete");
    return this.metadata;
  }
}

function validationError(error: unknown): Error { return error instanceof TypeError ? badRequest("file_text_must_be_utf8") : error instanceof Error ? error : badRequest("file_invalid_content"); }
// eslint-disable-next-line no-control-regex -- NUL and control bytes in ordinary text are rejected on purpose
function validateText(text: string) { if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw badRequest("file_invalid_text"); }
function rejectActiveText(prefix: Buffer) { if (/^\s*(?:\uFEFF)?\s*(?:<\?xml|<!doctype|<html\b|<svg\b|<script\b)/i.test(prefix.toString("utf8"))) throw badRequest("file_active_content_not_supported"); }
function imageDimensions(width: number, height: number) { if (width < 1 || height < 1 || width * height > MAX_IMAGE_PIXELS) throw badRequest("file_image_dimensions_exceeded"); }
function invalid(): never { throw badRequest("file_signature_mismatch"); }

function validateSignature(mime: string, head: Buffer, tail: Buffer, size: number): void {
  if (mime === "image/png") {
    if (head.length < 33 || !head.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) || head.readUInt32BE(8) !== 13 || head.toString("ascii", 12, 16) !== "IHDR" || !tail.subarray(-12).equals(Buffer.from("0000000049454e44ae426082", "hex"))) invalid();
    imageDimensions(head.readUInt32BE(16), head.readUInt32BE(20));
  } else if (mime === "image/jpeg") {
    if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8 || tail[tail.length - 2] !== 0xff || tail[tail.length - 1] !== 0xd9) invalid();
    let found = false;
    for (let offset = 2; offset + 4 < head.length;) {
      if (head[offset++] !== 0xff) invalid();
      while (head[offset] === 0xff) offset++;
      const marker = head[offset++];
      if (marker === undefined || marker === 0xda || marker === 0xd9) break;
      const length = head.readUInt16BE(offset);
      if (length < 2 || offset + length > head.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) { imageDimensions(head.readUInt16BE(offset + 5), head.readUInt16BE(offset + 3)); found = true; break; }
      offset += length;
    }
    if (!found) invalid();
  } else if (mime === "image/gif") {
    if (head.length < 13 || !["GIF87a", "GIF89a"].includes(head.toString("ascii", 0, 6)) || tail[tail.length - 1] !== 0x3b) invalid();
    imageDimensions(head.readUInt16LE(6), head.readUInt16LE(8));
  } else if (mime === "image/webp") {
    if (head.length < 30 || head.toString("ascii", 0, 4) !== "RIFF" || head.toString("ascii", 8, 12) !== "WEBP" || head.readUInt32LE(4) + 8 !== size) invalid();
    const kind = head.toString("ascii", 12, 16);
    if (kind === "VP8X") imageDimensions(head.readUIntLE(24, 3) + 1, head.readUIntLE(27, 3) + 1);
    else if (kind === "VP8 " && head.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) imageDimensions(head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff);
    else if (kind === "VP8L" && head[20] === 0x2f) { const bits = head.readUInt32LE(21); imageDimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1); }
    else invalid();
  } else if (mime === "application/pdf") {
    if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(head.subarray(0, 16).toString("ascii")) || !/%%EOF[\t\n\r ]*$/.test(tail.subarray(-1024).toString("ascii"))) invalid();
  } else validateOfficeZip(mime, head, tail, size);
}

function validateOfficeZip(mime: string, head: Buffer, tail: Buffer, size: number): void {
  if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) invalid();
  let end = tail.length - 22;
  for (; end >= Math.max(0, tail.length - 65557); end--) {
    if (tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length) break;
  }
  if (end < 0 || tail.readUInt16LE(end + 4) !== 0 || tail.readUInt16LE(end + 6) !== 0) invalid();
  const entries = tail.readUInt16LE(end + 10);
  const directorySize = tail.readUInt32LE(end + 12);
  const directoryOffset = tail.readUInt32LE(end + 16);
  const start = directoryOffset - (size - tail.length);
  if (entries < 3 || entries > 2048 || start < 0 || start + directorySize !== end || tail.readUInt16LE(end + 8) !== entries) invalid();
  const names = new Set<string>();
  let offset = start;
  let expanded = 0;
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > end || tail.readUInt32LE(offset) !== 0x02014b50 || (tail.readUInt16LE(offset + 8) & 1)) invalid();
    const length = tail.readUInt16LE(offset + 28);
    const next = offset + 46 + length + tail.readUInt16LE(offset + 30) + tail.readUInt16LE(offset + 32);
    if (next > end || tail.readUInt32LE(offset + 42) >= directoryOffset) invalid();
    const name = tail.toString("utf8", offset + 46, offset + 46 + length);
    if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..") || /(?:vbaproject|macrosheets|activex|embeddings)\b/i.test(name) || names.has(name)) invalid();
    expanded += tail.readUInt32LE(offset + 24);
    if (expanded > 200 * 1024 * 1024) throw badRequest("file_document_expansion_exceeded");
    names.add(name);
    offset = next;
  }
  const document = mime.includes("wordprocessingml") ? "word/document.xml" : mime.includes("spreadsheetml") ? "xl/workbook.xml" : mime.includes("presentationml") ? "ppt/presentation.xml" : "";
  if (offset !== end || !document || !names.has("[Content_Types].xml") || !names.has("_rels/.rels") || !names.has(document)) invalid();
}

export function fileContentDisposition(fileName: string, download: boolean): string {
  const name = safeFileName(fileName);
  const ascii = name.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${download ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
