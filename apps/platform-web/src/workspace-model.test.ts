import assert from "node:assert/strict";
import test from "node:test";
import { buildProductUrl, canManageWorkspace, resolveWorkspaceSelection, type WorkspaceAccess } from "./workspace-model";

const workspaces = ["company-a", "company-b"].map((id) => ({ workspace: { id, name: id, slug: id } }));

test("a company in an explicit link takes precedence over stored and session preferences", () => {
  assert.deepEqual(resolveWorkspaceSelection({ workspaces, requestedId: "company-a", storedId: "company-b", currentId: "company-b" }), { id: "company-a", denied: false });
});

test("a denied explicit link never falls back to another company's data", () => {
  assert.deepEqual(resolveWorkspaceSelection({ workspaces, requestedId: "other-company", storedId: "company-b", currentId: "company-a" }), { id: "", denied: true });
});

test("archived or removed preferences are discarded in favor of an available company", () => {
  assert.deepEqual(resolveWorkspaceSelection({ workspaces, storedId: "archived", currentId: "company-b" }), { id: "company-b", denied: false });
  assert.deepEqual(resolveWorkspaceSelection({ workspaces, storedId: "archived", currentId: "removed" }), { id: "company-a", denied: false });
  assert.deepEqual(resolveWorkspaceSelection({ workspaces: [], storedId: "archived" }), { id: "", denied: false });
});

test("product links preserve deployment paths, query parameters and hashes while replacing company context", () => {
  const href = buildProductUrl({ configuredUrl: "https://crm.example.com/sales/?page=pipeline&workspaceId=old#board", appKey: "crm", workspaceId: "company-a", origin: "https://workspace.example.com" });
  const url = new URL(href!);
  assert.equal(url.pathname, "/sales/");
  assert.equal(url.searchParams.get("page"), "pipeline");
  assert.deepEqual(url.searchParams.getAll("workspaceId"), ["company-a"]);
  assert.equal(url.hash, "#board");
});

test("missing production configuration cannot generate localhost links or a portal loop", () => {
  const input = { appKey: "erp" as const, workspaceId: "company-a", origin: "https://workspace.example.com" };
  assert.equal(buildProductUrl(input), null);
  assert.equal(buildProductUrl({ ...input, configuredUrl: "   " }), null);
  assert.equal(buildProductUrl({ ...input, configuredUrl: "/" }), null);
  assert.equal(buildProductUrl({ ...input, configuredUrl: "https://workspace.example.com" }), null);
  assert.equal(buildProductUrl({ ...input, configuredUrl: "/erp/?page=orders" }), "https://workspace.example.com/erp/?page=orders&workspaceId=company-a");
});

test("launcher rejects executable URLs, embedded credentials and missing company context", () => {
  const input = { appKey: "crm" as const, workspaceId: "company-a", origin: "https://workspace.example.com" };
  for (const configuredUrl of ["javascript:alert(1)", "data:text/html,hello", "https://user:password@crm.example.com"]) {
    assert.equal(buildProductUrl({ ...input, configuredUrl }), null);
  }
  assert.equal(buildProductUrl({ ...input, configuredUrl: "https://crm.example.com", workspaceId: "" }), null);
});

test("development links use the existing CRM and ERP ports", () => {
  for (const appKey of ["crm", "erp"] as const) {
    const result = buildProductUrl({ appKey, development: true, origin: "http://localhost:3000", workspaceId: "company-a" });
    assert.equal(new URL(result!).port, appKey === "crm" ? "3001" : "3002");
  }
});

test("administrative grants alone cannot promote a custom role, and archiving requires an owner", () => {
  const permissions = ["workspace.update.workspace", "workspace.delete.workspace"];
  const custom: WorkspaceAccess = { workspaceId: "company-a", permissions, isAdmin: false, roleKey: "custom" };
  assert.equal(canManageWorkspace(custom, "rename"), false);
  assert.equal(canManageWorkspace(custom, "archive"), false);
  assert.equal(canManageWorkspace({ ...custom, isAdmin: true, roleKey: "admin" }, "rename"), true);
  assert.equal(canManageWorkspace({ ...custom, isAdmin: true, roleKey: "admin" }, "archive"), false);
  assert.equal(canManageWorkspace({ ...custom, isAdmin: true, roleKey: "owner" }, "archive"), true);
  assert.equal(canManageWorkspace({ ...custom, isAdmin: true, roleKey: "owner", permissions: [] }, "archive"), false);
  assert.equal(canManageWorkspace(null, "rename"), false);
});
