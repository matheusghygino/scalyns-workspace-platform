import test from "node:test";
import assert from "node:assert/strict";

import { hasPermission } from "./permission-checks.js";

test("permission guard allows explicit permission", () => {
  assert.equal(hasPermission(["roles.read.workspace"], "roles.read.workspace"), true);
});

test("permission guard blocks missing permission", () => {
  assert.equal(hasPermission(["roles.read.workspace"], "roles.update.workspace"), false);
});

test("permission guard supports contacts permissions", () => {
  assert.equal(hasPermission(["contacts.read.workspace"], "contacts.read.workspace"), true);
});
