import test from "node:test";
import assert from "node:assert/strict";

import { assertRouteWorkspaceMatchesCurrent } from "./workspace-isolation.js";

test("workspace isolation allows matching route and current workspace", () => {
  assert.doesNotThrow(() => assertRouteWorkspaceMatchesCurrent("workspace-a", "workspace-a"));
});

test("workspace isolation blocks mismatched route workspace", () => {
  assert.throws(() => assertRouteWorkspaceMatchesCurrent("workspace-a", "workspace-b"), /workspace_route_mismatch/);
});
