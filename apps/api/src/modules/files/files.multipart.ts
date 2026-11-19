import type { IncomingMessage } from "node:http";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import Busboy from "busboy";

import { badRequest, payloadTooLarge } from "../../shared/http/errors.js";
import type { PrivateFileStorage, StagedPrivateFile } from "./files.storage.js";
import { UPLOAD_DEADLINE_MS, type PrivateFileMetadata } from "./files.types.js";
import { PrivateFileValidator } from "./files.validation.js";

const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export async function receivePrivateFile(request: IncomingMessage, input: { storage: PrivateFileStorage; key: string; maxBytes: number; limitMessage?: string; signal?: AbortSignal; deadlineMs?: number }): Promise<{ metadata: PrivateFileMetadata; staged: StagedPrivateFile }> {
  const contentType = request.headers["content-type"] ?? "";
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw badRequest("file_multipart_required");
  const envelopeLimit = input.maxBytes + MULTIPART_OVERHEAD_BYTES;
  const length = request.headers["content-length"];
  if (length && (!/^\d+$/.test(length) || Number(length) > envelopeLimit)) throw payloadTooLarge(input.limitMessage ?? "file_too_large");
  let parser: ReturnType<typeof Busboy>;
  try {
    // Busboy emits partsLimit when the part count REACHES the limit, so one extra
    // slot is required; the file handler still rejects a second part immediately.
    parser = Busboy({ headers: request.headers, preservePath: true, limits: { files: 1, fileSize: input.maxBytes + 1, fields: 0, parts: 2, fieldNameSize: 100, headerPairs: 32 } });
  } catch { throw badRequest("file_invalid_multipart"); }

  const controller = new AbortController();
  let staged: StagedPrivateFile | undefined;
  let fileTask: Promise<PrivateFileMetadata> | undefined;
  let failure: Error | undefined;
  let complete = false;
  let totalBytes = 0;
  const envelope = new Transform({ transform(chunk: Buffer, _encoding, callback) {
    totalBytes += chunk.length;
    callback(totalBytes > envelopeLimit ? payloadTooLarge(input.limitMessage ?? "file_too_large") : null, chunk);
  } });
  let rejectParsed: (error: Error) => void = () => {};
  const stop = (error: Error) => {
    failure ??= error;
    request.unpipe(envelope);
    request.pause();
    envelope.unpipe(parser);
    controller.abort(failure);
    parser.destroy();
    envelope.destroy();
    rejectParsed(failure);
  };
  const aborted = () => stop(badRequest("file_upload_interrupted"));
  const timeout = setTimeout(() => stop(badRequest("file_upload_timeout")), input.deadlineMs ?? UPLOAD_DEADLINE_MS);
  timeout.unref();
  input.signal?.addEventListener("abort", aborted, { once: true });
  request.once("aborted", aborted);
  request.once("error", aborted);

  const parsed = new Promise<void>((resolveParsed, reject) => {
    rejectParsed = reject;
    parser.once("finish", () => { complete = true; resolveParsed(); });
    parser.once("close", () => { if (!complete && !failure) stop(badRequest("file_invalid_multipart")); });
    parser.once("error", () => stop(badRequest("file_invalid_multipart")));
    parser.once("filesLimit", () => stop(badRequest("file_one_per_request")));
    parser.once("fieldsLimit", () => stop(badRequest("file_unexpected_field")));
    parser.once("partsLimit", () => stop(badRequest("file_one_per_request")));
    envelope.once("error", (error) => stop(error));
    parser.on("file", (name, stream, info) => {
      if (name !== "file" || fileTask) { stream.resume(); stop(badRequest("file_one_per_request")); return; }
      stream.once("limit", () => stop(payloadTooLarge(input.limitMessage ?? "file_too_large")));
      fileTask = (async () => {
        const validator = new PrivateFileValidator(info.filename ?? "file", info.mimeType, input.maxBytes, input.limitMessage);
        staged = await input.storage.begin(input.key);
        if (controller.signal.aborted) throw failure ?? badRequest("file_upload_interrupted");
        await pipeline(stream, validator, staged.writable, { signal: controller.signal });
        if (stream.truncated) throw payloadTooLarge(input.limitMessage ?? "file_too_large");
        return validator.result();
      })();
      // Attach immediately: stream/validation failures must also terminate Busboy,
      // rather than waiting forever for a parser whose file was never drained.
      void fileTask.catch((error: unknown) => { stream.destroy(); stop(error instanceof Error ? error : badRequest("file_invalid_content")); });
    });
  });

  try {
    if (input.signal?.aborted || request.aborted) stop(badRequest("file_upload_interrupted"));
    else request.pipe(envelope).pipe(parser);
    await parsed;
    if (!fileTask) throw badRequest("file_required");
    const metadata = await fileTask;
    if (failure) throw failure;
    if (!staged) throw badRequest("file_required");
    return { metadata, staged };
  } catch (error) {
    stop(error instanceof Error ? error : badRequest("file_invalid_multipart"));
    await fileTask?.catch(() => {});
    await staged?.abort();
    throw failure;
  } finally {
    clearTimeout(timeout);
    request.unpipe(envelope);
    input.signal?.removeEventListener("abort", aborted);
    request.removeListener("aborted", aborted);
    request.removeListener("error", aborted);
  }
}
