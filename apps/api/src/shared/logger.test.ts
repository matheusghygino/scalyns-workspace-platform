import assert from "node:assert/strict";
import test from "node:test";
import { createLogger } from "./logger.js";

test("logger preserves diagnostic codes but never serializes SDK/SQL error requests or secret metadata", (context) => {
  const output: unknown[][] = [];
  context.mock.method(console, "error", (...values: unknown[]) => { output.push(values); });
  const error = Object.assign(new Error("synthetic-secret-in-provider-message"), { code: "23503", query: "synthetic-sql-secret", params: ["synthetic-token"] });
  createLogger("test").error("Request failed", { requestId: "synthetic-request-id", error, apiKey: "synthetic-api-key", nested: { refreshToken: "synthetic-refresh", webhookKey: "synthetic-webhook-key", payload: { credentials: "synthetic-payload" } } });
  const logged = JSON.stringify(output);
  for (const secret of ["synthetic-secret-in-provider-message", "synthetic-sql-secret", "synthetic-token", "synthetic-api-key", "synthetic-refresh", "synthetic-webhook-key", "synthetic-payload"]) assert.ok(!logged.includes(secret));
  assert.ok(logged.includes("23503")); assert.ok(logged.includes("synthetic-request-id"));
});
