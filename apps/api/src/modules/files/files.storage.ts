import { constants, createWriteStream } from "node:fs";
import { link, lstat, mkdir, open, opendir, realpath, unlink } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { type Readable, type Writable } from "node:stream";
import { finished } from "node:stream/promises";

import { assertStorageKey } from "./files.validation.js";

export interface StagedPrivateFile {
  writable: Writable;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

/** An S3 adapter can implement this contract; the shipped adapter is local only. */
export interface PrivateFileStorage {
  begin(key: string): Promise<StagedPrivateFile>;
  open(key: string): Promise<{ stream: Readable; sizeBytes: number }>;
  remove(key: string): Promise<void>;
  collectGarbage(before: Date, isReferenced: (key: string) => Promise<boolean>): Promise<number>;
}

export class LocalPrivateFileStorage implements PrivateFileStorage {
  private ready?: Promise<{ staging: string; objects: string }>;
  private readonly root: string;

  constructor(directory: string) {
    if (!isAbsolute(directory)) throw new Error("private_file_dir_must_be_absolute");
    this.root = resolve(directory);
  }

  private directories() {
    this.ready ??= (async () => {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const root = await realpath(this.root);
      const staging = join(root, ".staging");
      const objects = join(root, "objects");
      for (const directory of [staging, objects]) {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const info = await lstat(directory);
        if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("unsafe_private_file_directory");
      }
      return { staging, objects };
    })();
    return this.ready;
  }

  async begin(key: string): Promise<StagedPrivateFile> {
    assertStorageKey(key);
    const directories = await this.directories();
    const temporary = join(directories.staging, `${key}.part`);
    const target = join(directories.objects, key);
    const writable = createWriteStream(temporary, { flags: "wx", mode: 0o600 });
    await new Promise<void>((resolveOpen, reject) => { writable.once("open", () => resolveOpen()); writable.once("error", reject); });
    let promoted = false;
    return {
      writable,
      commit: async () => {
        await finished(writable);
        // Flush file data before publishing the object. The two paths are on the
        // same Docker volume. link() publishes atomically without overwriting.
        const handle = await open(temporary, constants.O_RDWR | (constants.O_NOFOLLOW ?? 0));
        try { await handle.sync(); } finally { await handle.close(); }
        await link(temporary, target);
        promoted = true;
        await unlink(temporary);
        await syncDirectory(directories.objects);
      },
      abort: async () => {
        writable.destroy();
        await finished(writable).catch(() => {});
        await removeIfPresent(temporary);
        if (promoted) await removeIfPresent(target);
      },
    };
  }

  async open(key: string) {
    assertStorageKey(key);
    const { objects } = await this.directories();
    const handle = await open(join(objects, key), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error("private_file_not_regular");
      return { sizeBytes: info.size, stream: handle.createReadStream({ autoClose: true }) };
    } catch (error) { await handle.close(); throw error; }
  }

  async remove(key: string): Promise<void> {
    assertStorageKey(key);
    const { objects } = await this.directories();
    await removeIfPresent(join(objects, key));
  }

  async collectGarbage(before: Date, isReferenced: (key: string) => Promise<boolean>): Promise<number> {
    const { objects, staging } = await this.directories();
    let removed = 0;
    for (const directory of [staging, objects]) {
      const entries = await opendir(directory);
      for await (const entry of entries) {
        if (!entry.isFile()) continue;
        const key = directory === staging && entry.name.endsWith(".part") ? entry.name.slice(0, -5) : entry.name;
        try { assertStorageKey(key); } catch { continue; }
        const path = join(directory, entry.name);
        const info = await lstat(path).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; return null; });
        if (!info || !info.isFile() || info.isSymbolicLink() || info.mtime >= before) continue;
        // A committed object may share a staging inode if a process died during
        // promotion. Only the staging link is disposable in that case.
        if (directory === objects && await isReferenced(key)) continue;
        if (directory === staging && await isReferenced(key)) {
          // A reservation can still be live on another API replica.
          continue;
        }
        await removeIfPresent(path);
        removed++;
      }
    }
    return removed;
  }
}

async function removeIfPresent(path: string) {
  try { await unlink(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

async function syncDirectory(path: string) {
  if (process.platform === "win32") return;
  const handle = await open(path, constants.O_RDONLY);
  try { await handle.sync(); } finally { await handle.close(); }
}
