import test from "node:test";
import assert from "node:assert/strict";

import { canActOnResource, canManageContainer, canManageResource, canReadResource, leadPatchActions, workRequestPatchActions, type ResourceAccess, type ResourceAudience } from "./resource-policy.js";

function access(overrides: Partial<ResourceAccess> = {}): ResourceAccess {
  return { isAdmin: false, managedTeamIds: [], membershipId: "me", permissions: [], teamIds: [], workspaceId: "ws", ...overrides };
}

const workspaceAudience: ResourceAudience = { ownerMembershipId: null, teamId: null, visibility: "workspace", workspaceId: "ws" };
const personalMine: ResourceAudience = { ownerMembershipId: "me", teamId: null, visibility: "personal", workspaceId: "ws" };
const personalOther: ResourceAudience = { ownerMembershipId: "other", teamId: null, visibility: "personal", workspaceId: "ws" };
const teamA: ResourceAudience = { ownerMembershipId: "other", teamId: "team-a", visibility: "team", workspaceId: "ws" };
const teamB: ResourceAudience = { ownerMembershipId: "other", teamId: "team-b", visibility: "team", workspaceId: "ws" };

test("personal resources are private to the owner (admins included by decision)", () => {
  assert.equal(canReadResource(access(), personalMine), true);
  assert.equal(canReadResource(access(), personalOther), false);
  assert.equal(canReadResource(access({ isAdmin: true }), personalOther), true);
});

test("team resources require an active membership of that team", () => {
  assert.equal(canReadResource(access({ teamIds: ["team-a"] }), teamA), true);
  assert.equal(canReadResource(access({ teamIds: ["team-b"] }), teamA), false);
});

test("workspace resources are readable by any active member", () => {
  assert.equal(canReadResource(access(), workspaceAudience), true);
});

test("cross-workspace resources are never readable", () => {
  assert.equal(canReadResource(access({ isAdmin: true }), { ...workspaceAudience, workspaceId: "other-ws" }), false);
});

test("manage requires ownership: personal by owner, team by manager, workspace by admin", () => {
  assert.equal(canManageResource(access(), personalMine), true);
  assert.equal(canManageResource(access({ teamIds: ["team-a"] }), teamA), false);
  assert.equal(canManageResource(access({ teamIds: ["team-a"], managedTeamIds: ["team-a"] }), teamA), true);
  assert.equal(canManageResource(access(), workspaceAudience), false);
  assert.equal(canManageResource(access({ isAdmin: true }), workspaceAudience), true);
});

test("legacy containers are never manageable by non-admins until classified", () => {
  const legacy = { ...workspaceAudience, legacyAccess: true };
  assert.equal(canManageContainer(access({ permissions: ["pipelines.update.workspace"] }), "pipelines", "update", legacy), false);
  // Capacity is still required: even admins need the capability granted by the role.
  assert.equal(canManageContainer(access({ isAdmin: true, permissions: [] }), "pipelines", "update", legacy), false);
  assert.equal(canManageContainer(access({ isAdmin: true, permissions: ["pipelines.update.workspace"] }), "pipelines", "update", legacy), true);
});

test("self capability acts only on resources assigned to the actor", () => {
  const permissions = ["work_requests.update.self"];
  assert.equal(canActOnResource(access({ permissions }), "work_requests", "update", workspaceAudience, "me"), true);
  assert.equal(canActOnResource(access({ permissions }), "work_requests", "update", workspaceAudience, "other"), false);
});

test("creating inside your own personal container is a self capability", () => {
  const permissions = ["work_requests.create.self"];
  assert.equal(canActOnResource(access({ permissions }), "work_requests", "create", personalMine, null), true);
  assert.equal(canActOnResource(access({ permissions }), "work_requests", "create", personalOther, null), false);
});

test("team capability never grants access to another team's restricted container", () => {
  const permissions = ["work_requests.update.team"];
  assert.equal(canActOnResource(access({ permissions, teamIds: ["team-a"] }), "work_requests", "update", teamA, null), true);
  assert.equal(canActOnResource(access({ permissions, teamIds: ["team-a"] }), "work_requests", "update", teamB, null), false);
});

test("lead PATCH detects move and assign escalations", () => {
  const existing = { ownerMembershipId: "a", pipelineId: "p1", stageId: "s1" };
  assert.deepEqual(leadPatchActions({}, existing), ["update"]);
  assert.deepEqual(leadPatchActions({ stageId: "s2" }, existing), ["update", "move"]);
  assert.deepEqual(leadPatchActions({ pipelineId: "p2" }, existing), ["update", "move"]);
  assert.deepEqual(leadPatchActions({ ownerMembershipId: "b" }, existing), ["update", "assign"]);
  assert.deepEqual(leadPatchActions({ ownerMembershipId: "a" }, existing), ["update"]);
});

test("work request PATCH detects board, assign, complete and archive transitions", () => {
  const existing = { boardId: "b1", ownerMembershipId: "a", status: "new" };
  assert.deepEqual(workRequestPatchActions({}, existing), ["update"]);
  assert.deepEqual(workRequestPatchActions({ boardId: "b2" }, existing), ["update", "assign"]);
  assert.deepEqual(workRequestPatchActions({ ownerMembershipId: "b" }, existing), ["update", "assign"]);
  assert.deepEqual(workRequestPatchActions({ status: "done" }, existing), ["update", "complete"]);
  assert.deepEqual(workRequestPatchActions({ status: "archived" }, existing), ["update", "archive"]);
  assert.deepEqual(workRequestPatchActions({ status: "canceled" }, existing), ["update", "complete"]);
  assert.deepEqual(workRequestPatchActions({ status: "todo", }, { ...existing, status: "done" }), ["update", "complete"]);
});
