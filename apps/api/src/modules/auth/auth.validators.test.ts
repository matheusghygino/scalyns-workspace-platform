import test from "node:test";
import assert from "node:assert/strict";

import { loginSchema, registerOwnerSchema } from "./auth.validators.js";

test("register owner validates required core fields", () => {
  const parsed = registerOwnerSchema.parse({
    email: "OWNER@EXAMPLE.COM",
    name: "Owner",
    password: "password123",
    workspaceName: "Acme",
  });

  assert.equal(parsed.email, "owner@example.com");
  assert.equal(parsed.workspaceName, "Acme");
});

test("login rejects invalid email", () => {
  assert.throws(() => loginSchema.parse({ email: "invalid", password: "password123" }));
});
