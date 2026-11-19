import assert from "node:assert/strict";
import test from "node:test";
import { demoPermissions, demoRouteAllowed } from "./demo.policy.js";

test("demo surfaces exclude administration, account creation, invitations and real delivery", () => {
  for (const app of ["crm", "erp"] as const) {
    for (const [method, path] of [["POST", "/auth/register-owner"], ["POST", "/auth/login"], ["POST", "/auth/reset-password"], ["POST", "/workspaces"], ["PATCH", "/workspaces/id"], ["POST", "/workspaces/id/invitations"], ["POST", "/invitations/token/accept"], ["GET", "/roles"], ["GET", "/memberships"], ["GET", "/teams"], ["GET", "/users"], ["GET", "/connectors"], ["POST", "/calendar/oauth/start"], ["POST", "/email/accounts"], ["POST", "/email/messages/send"], ["POST", "/email/campaigns/id/test"], ["POST", "/sms/campaigns/id/send"], ["POST", "/internal/jobs/email-queue"], ["GET", "/erp/settings"]]) {
      assert.equal(demoRouteAllowed(method!, path!, app), false, `${app}: ${method} ${path}`);
    }
    assert.equal(demoRouteAllowed("GET", "/workspaces/id/apps", app), true);
    assert.equal(demoRouteAllowed("POST", "/internal/jobs/demo-cleanup", app), true);
  }
  assert.equal(demoRouteAllowed("POST", "/erp/quotes", "erp"), true);
  assert.equal(demoRouteAllowed("POST", "/contacts", "crm"), true);
  assert.equal(demoRouteAllowed("POST", "/erp/quotes", "crm"), false);
  assert.equal(demoRouteAllowed("GET", "/contacts", "erp"), false);
});

test("legacy owner demo grants are filtered independently of the stored role", () => {
  const keys = ["workspace.read.workspace", "workspace.update.workspace", "users.invite.workspace", "roles.create.workspace", "memberships.read.workspace", "settings.read.workspace", "audit_logs.read.workspace", "app.access.erp.workspace", "app.access.crm.workspace", "erp.view.workspace", "erp.manage_settings", "contacts.read.workspace", "email.messages.send.self", "sms.campaigns.send.workspace"];
  assert.deepEqual(demoPermissions(keys, "erp"), ["workspace.read.workspace", "app.access.erp.workspace", "erp.view.workspace"]);
  assert.deepEqual(demoPermissions(keys, "crm"), ["workspace.read.workspace", "app.access.crm.workspace", "contacts.read.workspace"]);
});
