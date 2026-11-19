import { requirePermission } from "../../shared/http/middleware.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { addTeamMember, createTeam, deleteTeam, listTeamMembers, listTeams, removeTeamMember, updateTeam } from "./team.service.js";
import { createTeamSchema, teamMemberSchema, updateTeamSchema } from "./team.validators.js";

export function registerTeamRoutes(router: Router): void {
  router.add("GET", "/teams", async (context) => {
    await requirePermission(context, "teams.read.workspace");
    return { teams: await listTeams(context.db, context.workspace!.id) };
  });

  router.add("POST", "/teams", async (context) => {
    await requirePermission(context, "teams.create.workspace");
    const input = createTeamSchema.parse(await readJson(context.request));
    return { team: await createTeam(context.db, context.workspace!.id, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("PATCH", "/teams/:id", async (context) => {
    await requirePermission(context, "teams.update.workspace");
    const input = updateTeamSchema.parse(await readJson(context.request));
    return { team: await updateTeam(context.db, context.workspace!.id, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("DELETE", "/teams/:id", async (context) => {
    await requirePermission(context, "teams.delete.workspace");
    await deleteTeam(context.db, context.workspace!.id, context.params.id!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
    return { ok: true };
  });

  router.add("POST", "/teams/:id/members", async (context) => {
    await requirePermission(context, "teams.manage_members.workspace");
    const input = teamMemberSchema.parse(await readJson(context.request));
    return { teamMember: await addTeamMember(context.db, context.workspace!.id, context.params.id!, input, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id }) };
  });

  router.add("GET", "/teams/:id/members", async (context) => {
    await requirePermission(context, "teams.read.workspace");
    return { teamMembers: await listTeamMembers(context.db, context.workspace!.id, context.params.id!) };
  });

  router.add("DELETE", "/teams/:id/members/:membershipId", async (context) => {
    await requirePermission(context, "teams.manage_members.workspace");
    await removeTeamMember(context.db, context.workspace!.id, context.params.id!, context.params.membershipId!, { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id });
    return { ok: true };
  });
}
