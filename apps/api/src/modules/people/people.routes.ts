import { requirePermission } from "../../shared/http/middleware.js";
import type { RequestContext } from "../../shared/http/context.js";
import { readJson, type Router } from "../../shared/http/router.js";
import { createEmployee, createEmployeeAttendance, createEmployeeFeedback, createTeamFeedback, deleteEmployee, deleteEmployeeFeedback, deleteTeamFeedback, getPerson, listEmployeeFeedbacks, listPeople, listTeamFeedbacks, updateEmployee, updateEmployeeFeedback, updateTeamFeedback } from "./people.service.js";
import { createAttendanceSchema, createEmployeeFeedbackSchema, createEmployeeSchema, listPeopleQuerySchema, updateEmployeeSchema, updateFeedbackSchema } from "./people.validators.js";

export function registerPeopleRoutes(router: Router): void {
  router.add("GET", "/people", async (context) => {
    await requirePermission(context, "people.read.workspace");
    const filters = listPeopleQuerySchema.parse(Object.fromEntries(context.url.searchParams));
    return { people: await listPeople(context.db, filters, actor(context)) };
  });

  router.add("POST", "/people", async (context) => {
    await requirePermission(context, "people.create");
    const input = createEmployeeSchema.parse(await readJson(context.request));
    return { employee: await createEmployee(context.db, input, actor(context)) };
  });

  router.add("GET", "/people/:id", async (context) => {
    await requirePermission(context, "people.read.workspace");
    return { employee: await getPerson(context.db, context.params.id!, actor(context)) };
  });

  router.add("PATCH", "/people/:id", async (context) => {
    await requirePermission(context, "people.update.workspace");
    const input = updateEmployeeSchema.parse(await readJson(context.request));
    return { employee: await updateEmployee(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/people/:id", async (context) => {
    await requirePermission(context, "people.archive.workspace");
    await deleteEmployee(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/people/:id/feedbacks", async (context) => {
    await requirePermission(context, "people.read.workspace");
    return { feedbacks: await listEmployeeFeedbacks(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/people/:id/feedbacks", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    const input = createEmployeeFeedbackSchema.parse(await readJson(context.request));
    return { feedback: await createEmployeeFeedback(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("POST", "/people/:id/attendance", async (context) => {
    await requirePermission(context, "people.update.workspace");
    const input = createAttendanceSchema.parse(await readJson(context.request));
    return { attendance: await createEmployeeAttendance(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("PATCH", "/people-feedbacks/:id", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    const input = updateFeedbackSchema.parse(await readJson(context.request));
    return { feedback: await updateEmployeeFeedback(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/people-feedbacks/:id", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    await deleteEmployeeFeedback(context.db, context.params.id!, actor(context));
    return { ok: true };
  });

  router.add("GET", "/teams/:id/feedbacks", async (context) => {
    await requirePermission(context, "people.read.workspace");
    return { feedbacks: await listTeamFeedbacks(context.db, context.params.id!, actor(context)) };
  });

  router.add("POST", "/teams/:id/feedbacks", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    const input = createEmployeeFeedbackSchema.parse(await readJson(context.request));
    return { feedback: await createTeamFeedback(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("PATCH", "/team-feedbacks/:id", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    const input = updateFeedbackSchema.parse(await readJson(context.request));
    return { feedback: await updateTeamFeedback(context.db, context.params.id!, input, actor(context)) };
  });

  router.add("DELETE", "/team-feedbacks/:id", async (context) => {
    await requirePermission(context, "people.manage_feedback");
    await deleteTeamFeedback(context.db, context.params.id!, actor(context));
    return { ok: true };
  });
}

function actor(context: RequestContext) {
  return { membershipId: context.workspace!.membership.id, userId: context.auth!.user.id, workspaceId: context.workspace!.id };
}
