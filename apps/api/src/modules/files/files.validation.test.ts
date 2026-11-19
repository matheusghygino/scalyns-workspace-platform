import test from "node:test";
import assert from "node:assert/strict";

import { assertStorageKey, fileParentSchema, safeFileName } from "./files.validation.js";

test("sanitizes path traversal attempts instead of trusting separators", () => {
  assert.equal(safeFileName("../../etc/passwd.pdf"), "passwd.pdf");
  assert.equal(safeFileName("..\\windows\\system32\\report.pdf"), "report.pdf");
  assert.throws(() => safeFileName("report\u0000.pdf"), /invalid_file_name/);
});

test("normalizes valid document names and keeps the extension", () => {
  const name = safeFileName("Site Photos (1).pdf");
  assert.equal(name, "Site Photos (1).pdf");
});

test("rejects unsupported extensions", () => {
  assert.throws(() => safeFileName("payload.exe"), /file_type_not_supported/);
  assert.throws(() => safeFileName("active.svg"), /file_type_not_supported/);
  assert.throws(() => safeFileName("page.html"), /file_type_not_supported/);
});

test("rejects reserved windows device names", () => {
  assert.throws(() => safeFileName("con.pdf"), /invalid_file_name/);
  assert.throws(() => safeFileName("LPT1.docx"), /invalid_file_name/);
});

test("storage keys must be uuids", () => {
  assert.doesNotThrow(() => assertStorageKey("6ff3f5b0-428d-4f6f-9be6-3f3a1a9f7f3a"));
  assert.throws(() => assertStorageKey("../../secret"), /invalid_file_storage_key/);
});

test("file parent schema accepts only known entities with uuid ids", () => {
  const id = "6ff3f5b0-428d-4f6f-9be6-3f3a1a9f7f3a";
  assert.equal(fileParentSchema.safeParse({ entityId: id, entityType: "lead" }).success, true);
  assert.equal(fileParentSchema.safeParse({ entityId: id, entityType: "organization" }).success, false);
  assert.equal(fileParentSchema.safeParse({ entityId: "123", entityType: "lead" }).success, false);
});
