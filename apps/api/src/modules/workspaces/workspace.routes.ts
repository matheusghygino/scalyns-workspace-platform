import { requireAuth, requirePermission, requireWorkspace } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { assertRouteWorkspaceMatchesCurrent } from "./workspace-isolation.js";
import { createInvitationSchema, createWorkspaceSchema, switchWorkspaceSchema, updateWorkspaceSchema } from "./workspace.validators.js";
import { archiveWorkspace, createInvitation, createWorkspace, listPendingInvitations, listWorkspaceApps, listWorkspaces, resendInvitation, revokeInvitation, switchWorkspace, updateWorkspace } from "./workspace.service.js";
import { demoInfoForWorkspace } from "../demo/demo.service.js";
import { forbidden } from "../../shared/http/errors.js";
import type { InvitationSourceApp } from "../../shared/rbac/app-keys.js";

export function registerWorkspaceRoutes(router: Router): void {
  router.add("GET", "/workspaces", async (context) => {
    await requireAuth(context);
    return { workspaces: await listWorkspaces(context.db, context.auth!.user.id) };
  });

  router.add("GET", "/workspaces/:id/apps", async (context) => {
    await requireWorkspace(context);
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    return {
      apps: await listWorkspaceApps(context.db, context.params.id!),
      context: {
        workspaceId: context.workspace!.id,
        membershipId: context.workspace!.membership.id,
        appKeys: context.workspace!.appKeys,
        isAdmin: context.workspace!.isAdmin === true,
        roleKey: context.workspace!.membership.roleKey,
        permissions: context.workspace!.permissions,
        features: { integrationHub: context.env.integrationHubEnabled },
        demo: await demoInfoForWorkspace(context.db, context.workspace!.id),
      },
    };
  });

  router.add("POST", "/workspaces", async (context) => {
    await requireAuth(context);
    const input = createWorkspaceSchema.parse(await readJson(context.request));
    return { workspace: await createWorkspace(context.db, input, { sessionId: context.auth!.sessionId, userId: context.auth!.user.id }) };
  });

  router.add("POST", "/workspaces/switch", async (context) => {
    await requireAuth(context);
    const input = switchWorkspaceSchema.parse(await readJson(context.request));
    if (context.auth!.demo && input.workspaceId !== context.auth!.demo.workspaceId) throw forbidden("demo_restricted");
    return switchWorkspace(context.db, { sessionId: context.auth!.sessionId, userId: context.auth!.user.id, workspaceId: input.workspaceId });
  });

  router.add("PATCH", "/workspaces/:id", async (context) => {
    await requirePermission(context, "workspace.update.workspace");
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    const input = updateWorkspaceSchema.parse(await readJson(context.request));
    return { workspace: await updateWorkspace(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("DELETE", "/workspaces/:id", async (context) => {
    await requirePermission(context, "workspace.delete.workspace");
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    return archiveWorkspace(context.db, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
  });

  router.add("POST", "/workspaces/:id/invitations", async (context) => {
    await requirePermission(context, "users.invite.workspace");
    await requireWorkspace(context);
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    const input = createInvitationSchema.parse(await readJson(context.request));
    return { invitation: await createInvitation(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, context.env, "workspace") };
  });

  for (const sourceApp of ["crm", "erp"] as const) {
    router.add("POST", `/${sourceApp}/workspaces/:id/invitations`, async (context) => {
      await requirePermission(context, "users.invite.workspace");
      assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
      const input = createInvitationSchema.parse(await readJson(context.request));
      return { invitation: await createInvitation(context.db, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, context.env, sourceApp satisfies InvitationSourceApp) };
    });
  }

  router.add("GET", "/workspaces/:id/invitations", async (context) => {
    await requirePermission(context, "users.invite.workspace");
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    return { invitations: await listPendingInvitations(context.db, context.workspace!.id) };
  });

  router.add("DELETE", "/workspaces/:id/invitations/:invitationId", async (context) => {
    await requirePermission(context, "users.invite.workspace");
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    await revokeInvitation(context.db, context.workspace!.id, context.params.invitationId!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
    return { ok: true };
  });

  router.add("POST", "/workspaces/:id/invitations/:invitationId/resend", async (context) => {
    await requirePermission(context, "users.invite.workspace");
    assertRouteWorkspaceMatchesCurrent(context.params.id!, context.workspace!.id);
    return { invitation: await resendInvitation(context.db, context.workspace!.id, context.params.invitationId!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }, context.env) };
  });
}
