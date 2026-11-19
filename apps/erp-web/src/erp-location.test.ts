import assert from "node:assert/strict";
import test from "node:test";
import { canOpenErpPage, platformReturnUrl, readErpLocation, resolveErpWorkspace } from "./erp-location";

test("ERP links preserve the requested page and company", () => {
  assert.deepEqual(readErpLocation("https://erp.example.com/?page=customers&workspaceId=company-a"), { page: "customers", workspaceId: "company-a" });
  assert.equal(readErpLocation("https://erp.example.com/?page=unknown").page, "dashboard");
  assert.equal(readErpLocation("https://erp.example.com/?page=payments").page, "invoices");
});

test("launcher company takes precedence over a different session and browser preference", () => {
  assert.equal(resolveErpWorkspace({ availableIds: ["a", "b"], requestedId: "a", storedId: "b", currentId: "b" }), "a");
});

test("denied explicit company links never fall back to another company's ERP", () => {
  assert.equal(resolveErpWorkspace({ availableIds: ["a", "b"], requestedId: "other", storedId: "a", currentId: "b" }), null);
});

test("removed companies are not restored from session or browser storage", () => {
  assert.equal(resolveErpWorkspace({ availableIds: ["a"], requestedId: "", storedId: "removed", currentId: "removed" }), "a");
  assert.equal(resolveErpWorkspace({ availableIds: [], requestedId: "", storedId: "removed" }), null);
});

test("ERP routes reflect the actual API permissions instead of inferring scope elevation", () => {
  assert.equal(canOpenErpPage("customers", ["erp.view.self"]), false);
  assert.equal(canOpenErpPage("customers", ["erp.view.workspace"]), true);
  assert.equal(canOpenErpPage("reports", ["erp.view.workspace"]), false);
  assert.equal(canOpenErpPage("reports", ["erp.view_financial_reports"]), true);
  assert.equal(canOpenErpPage("settings", ["erp.view.workspace"]), false);
  assert.equal(canOpenErpPage("settings", ["erp.manage_settings"]), true);
});

test("Workspace return links preserve deployment path and company, without a same-app loop", () => {
  assert.equal(platformReturnUrl(undefined, "https://erp.example.com", false), null);
  assert.equal(platformReturnUrl("/", "https://erp.example.com", false), null);
  assert.equal(platformReturnUrl("javascript:alert(1)", "https://erp.example.com", false), null);
  assert.equal(platformReturnUrl("https://workspace.example.com/portal/?page=apps", "https://erp.example.com", false, "a"), "https://workspace.example.com/portal/?page=apps&workspaceId=a");
  assert.equal(platformReturnUrl("/workspace/", "https://erp.example.com", false, "a"), "https://erp.example.com/workspace/?workspaceId=a");
  assert.equal(platformReturnUrl(undefined, "http://localhost:3002", true), "http://localhost:3000/");
});
