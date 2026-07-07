import { and, desc, eq, ilike, inArray, isNull, or } from "drizzle-orm";
import { employeeAttendanceRecords, employeeFeedbacks, employeeReviews, employees, teamFeedbacks, teams, type db } from "@scalyns/db";

import { notFound } from "../../shared/http/errors.js";
import { createAuditLog } from "../audit/audit.repository.js";
import type { CreateAttendanceInput, CreateEmployeeFeedbackInput, CreateEmployeeInput, UpdateEmployeeInput, UpdateFeedbackInput } from "./people.validators.js";

type Actor = { membershipId: string; userId: string; workspaceId: string };
type ListFilters = { search?: string; status?: string; teamId?: string };

export async function listPeople(database: typeof db, filters: ListFilters, actor: Actor) {
  const conditions = [eq(employees.workspaceId, actor.workspaceId), isNull(employees.archivedAt)];
  if (filters.search) conditions.push(or(ilike(employees.fullName, `%${filters.search}%`), ilike(employees.primaryEmail, `%${filters.search}%`), ilike(employees.position, `%${filters.search}%`))!);
  if (filters.status) conditions.push(eq(employees.employeeStatus, filters.status));
  if (filters.teamId) conditions.push(eq(employees.primaryTeamId, filters.teamId));

  const rows = await database
    .select({ employee: employees, team: teams })
    .from(employees)
    .leftJoin(teams, eq(employees.primaryTeamId, teams.id))
    .where(and(...conditions))
    .orderBy(desc(employees.updatedAt));

  const employeeIds = rows.map((row) => row.employee.id);
  if (employeeIds.length === 0) return [];
  const [feedbackRows, attendanceRows, reviewRows] = await Promise.all([
    database.select().from(employeeFeedbacks).where(and(eq(employeeFeedbacks.workspaceId, actor.workspaceId), inArray(employeeFeedbacks.employeeId, employeeIds), isNull(employeeFeedbacks.archivedAt))).orderBy(desc(employeeFeedbacks.createdAt)),
    database.select().from(employeeAttendanceRecords).where(and(eq(employeeAttendanceRecords.workspaceId, actor.workspaceId), inArray(employeeAttendanceRecords.employeeId, employeeIds), isNull(employeeAttendanceRecords.archivedAt))).orderBy(desc(employeeAttendanceRecords.recordDate)),
    database.select().from(employeeReviews).where(and(eq(employeeReviews.workspaceId, actor.workspaceId), inArray(employeeReviews.employeeId, employeeIds), isNull(employeeReviews.archivedAt))).orderBy(desc(employeeReviews.createdAt)),
  ]);

  return rows.map((row) => ({
    ...row.employee,
    attendance: attendanceRows.filter((item) => item.employeeId === row.employee.id).slice(0, 12),
    feedbacks: feedbackRows.filter((item) => item.employeeId === row.employee.id).slice(0, 12),
    reviews: reviewRows.filter((item) => item.employeeId === row.employee.id).slice(0, 6),
    team: row.team,
  }));
}

export async function getPerson(database: typeof db, employeeId: string, actor: Actor) {
  const [row] = await database
    .select({ employee: employees, team: teams })
    .from(employees)
    .leftJoin(teams, eq(employees.primaryTeamId, teams.id))
    .where(and(eq(employees.id, employeeId), eq(employees.workspaceId, actor.workspaceId), isNull(employees.archivedAt)))
    .limit(1);
  if (!row) throw notFound("employee_not_found");

  const [feedbacks, reviews, attendance] = await Promise.all([
    listEmployeeFeedbacks(database, employeeId, actor),
    database.select().from(employeeReviews).where(and(eq(employeeReviews.employeeId, employeeId), eq(employeeReviews.workspaceId, actor.workspaceId), isNull(employeeReviews.archivedAt))).orderBy(desc(employeeReviews.createdAt)).limit(10),
    database.select().from(employeeAttendanceRecords).where(and(eq(employeeAttendanceRecords.employeeId, employeeId), eq(employeeAttendanceRecords.workspaceId, actor.workspaceId), isNull(employeeAttendanceRecords.archivedAt))).orderBy(desc(employeeAttendanceRecords.recordDate)).limit(10),
  ]);

  return { ...row.employee, attendance, feedbacks, reviews, team: row.team };
}

export async function createEmployee(database: typeof db, input: CreateEmployeeInput, actor: Actor) {
  const fullName = formatFullName(input.firstName, input.lastName);
  const [employee] = await database.insert(employees).values({
    avatarUrl: emptyToNull(input.avatarUrl),
    customFields: input.customFields,
    department: emptyToNull(input.department),
    employeeStatus: input.employeeStatus,
    employeeType: input.employeeType,
    firstName: input.firstName,
    fullName,
    hireDate: input.hireDate ? new Date(input.hireDate) : undefined,
    lastName: input.lastName,
    linkedContactId: emptyToNull(input.linkedContactId),
    linkedUserId: emptyToNull(input.linkedUserId),
    performanceScore: String(input.performanceScore ?? 0),
    position: emptyToNull(input.position),
    primaryEmail: emptyToNull(input.primaryEmail),
    primaryPhone: emptyToNull(input.primaryPhone),
    primaryTeamId: emptyToNull(input.primaryTeamId),
    supervisorEmployeeId: emptyToNull(input.supervisorEmployeeId),
    createdByMembershipId: actor.membershipId,
    updatedByMembershipId: actor.membershipId,
    workspaceId: actor.workspaceId,
  }).returning();
  if (!employee) throw new Error("employee_create_failed");
  await createAuditLog(database, { action: "employee.created", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: employee.id, resourceType: "employee", workspaceId: actor.workspaceId });
  return employee;
}

export async function updateEmployee(database: typeof db, employeeId: string, input: UpdateEmployeeInput, actor: Actor) {
  await getPerson(database, employeeId, actor);
  const payload = cleanEmployeeInput(input);
  const firstName = input.firstName ?? payload.firstName;
  const lastName = input.lastName ?? payload.lastName;
  const fullName = firstName && lastName ? formatFullName(firstName, lastName) : undefined;
  const [employee] = await database.update(employees).set({
    ...payload,
    fullName,
    performanceScore: input.performanceScore === undefined ? undefined : String(input.performanceScore),
    updatedAt: new Date(),
    updatedByMembershipId: actor.membershipId,
  }).where(and(eq(employees.id, employeeId), eq(employees.workspaceId, actor.workspaceId), isNull(employees.archivedAt))).returning();
  if (!employee) throw notFound("employee_not_found");
  await createAuditLog(database, { action: "employee.updated", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: employee.id, resourceType: "employee", workspaceId: actor.workspaceId });
  return employee;
}

export async function deleteEmployee(database: typeof db, employeeId: string, actor: Actor) {
  const [employee] = await database.update(employees).set({ archivedAt: new Date(), updatedAt: new Date(), updatedByMembershipId: actor.membershipId }).where(and(eq(employees.id, employeeId), eq(employees.workspaceId, actor.workspaceId), isNull(employees.archivedAt))).returning();
  if (!employee) throw notFound("employee_not_found");
  await createAuditLog(database, { action: "employee.deleted", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: employee.id, resourceType: "employee", workspaceId: actor.workspaceId });
}

export async function listEmployeeFeedbacks(database: typeof db, employeeId: string, actor: Actor) {
  return database.select().from(employeeFeedbacks).where(and(eq(employeeFeedbacks.employeeId, employeeId), eq(employeeFeedbacks.workspaceId, actor.workspaceId), isNull(employeeFeedbacks.archivedAt))).orderBy(desc(employeeFeedbacks.createdAt)).limit(25);
}

export async function createEmployeeFeedback(database: typeof db, employeeId: string, input: CreateEmployeeFeedbackInput, actor: Actor) {
  await getPerson(database, employeeId, actor);
  const [feedback] = await database.insert(employeeFeedbacks).values({
    authorMembershipId: actor.membershipId,
    comment: input.comment,
    employeeId,
    feedbackDate: input.feedbackDate ? new Date(input.feedbackDate) : new Date(),
    type: input.type,
    visibility: input.visibility,
    workspaceId: actor.workspaceId,
  }).returning();
  if (!feedback) throw new Error("employee_feedback_create_failed");
  await createAuditLog(database, { action: input.type === "warning" ? "employee.warning_created" : "employee.feedback_created", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { type: input.type, visibility: input.visibility }, resourceId: employeeId, resourceType: "employee", workspaceId: actor.workspaceId });
  return feedback;
}

export async function updateEmployeeFeedback(database: typeof db, feedbackId: string, input: UpdateFeedbackInput, actor: Actor) {
  const [feedback] = await database.update(employeeFeedbacks).set({
    comment: input.comment,
    feedbackDate: input.feedbackDate ? new Date(input.feedbackDate) : undefined,
    type: input.type,
    visibility: input.visibility,
  }).where(and(eq(employeeFeedbacks.id, feedbackId), eq(employeeFeedbacks.workspaceId, actor.workspaceId), isNull(employeeFeedbacks.archivedAt))).returning();
  if (!feedback) throw notFound("employee_feedback_not_found");
  await createAuditLog(database, { action: "employee.feedback_updated", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: feedback.employeeId, resourceType: "employee", workspaceId: actor.workspaceId });
  return feedback;
}

export async function deleteEmployeeFeedback(database: typeof db, feedbackId: string, actor: Actor) {
  const [feedback] = await database.update(employeeFeedbacks).set({ archivedAt: new Date() }).where(and(eq(employeeFeedbacks.id, feedbackId), eq(employeeFeedbacks.workspaceId, actor.workspaceId), isNull(employeeFeedbacks.archivedAt))).returning();
  if (!feedback) throw notFound("employee_feedback_not_found");
  await createAuditLog(database, { action: "employee.feedback_deleted", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: feedback.employeeId, resourceType: "employee", workspaceId: actor.workspaceId });
}

export async function createEmployeeAttendance(database: typeof db, employeeId: string, input: CreateAttendanceInput, actor: Actor) {
  await getPerson(database, employeeId, actor);
  const [record] = await database.insert(employeeAttendanceRecords).values({
    employeeId,
    note: input.note,
    recordDate: new Date(input.recordDate),
    recordedByMembershipId: actor.membershipId,
    status: input.status,
    workspaceId: actor.workspaceId,
  }).returning();
  if (!record) throw new Error("employee_attendance_create_failed");
  await createAuditLog(database, { action: "employee.attendance_recorded", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { status: input.status }, resourceId: employeeId, resourceType: "employee", workspaceId: actor.workspaceId });
  return record;
}

export async function listTeamFeedbacks(database: typeof db, teamId: string, actor: Actor) {
  return database.select().from(teamFeedbacks).where(and(eq(teamFeedbacks.teamId, teamId), eq(teamFeedbacks.workspaceId, actor.workspaceId), isNull(teamFeedbacks.archivedAt))).orderBy(desc(teamFeedbacks.createdAt)).limit(25);
}

export async function createTeamFeedback(database: typeof db, teamId: string, input: CreateEmployeeFeedbackInput, actor: Actor) {
  const [team] = await database.select().from(teams).where(and(eq(teams.id, teamId), eq(teams.workspaceId, actor.workspaceId), isNull(teams.archivedAt))).limit(1);
  if (!team) throw notFound("team_not_found");
  const [feedback] = await database.insert(teamFeedbacks).values({
    authorMembershipId: actor.membershipId,
    comment: input.comment,
    feedbackDate: input.feedbackDate ? new Date(input.feedbackDate) : new Date(),
    teamId,
    type: input.type,
    visibility: input.visibility,
    workspaceId: actor.workspaceId,
  }).returning();
  if (!feedback) throw new Error("team_feedback_create_failed");
  await createAuditLog(database, { action: "team.feedback_created", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: { type: input.type, visibility: input.visibility }, resourceId: teamId, resourceType: "team", workspaceId: actor.workspaceId });
  return feedback;
}

export async function updateTeamFeedback(database: typeof db, feedbackId: string, input: UpdateFeedbackInput, actor: Actor) {
  const [feedback] = await database.update(teamFeedbacks).set({
    comment: input.comment,
    feedbackDate: input.feedbackDate ? new Date(input.feedbackDate) : undefined,
    type: input.type,
    visibility: input.visibility,
  }).where(and(eq(teamFeedbacks.id, feedbackId), eq(teamFeedbacks.workspaceId, actor.workspaceId), isNull(teamFeedbacks.archivedAt))).returning();
  if (!feedback) throw notFound("team_feedback_not_found");
  await createAuditLog(database, { action: "team.feedback_updated", actorMembershipId: actor.membershipId, actorUserId: actor.userId, metadata: input, resourceId: feedback.teamId, resourceType: "team", workspaceId: actor.workspaceId });
  return feedback;
}

export async function deleteTeamFeedback(database: typeof db, feedbackId: string, actor: Actor) {
  const [feedback] = await database.update(teamFeedbacks).set({ archivedAt: new Date() }).where(and(eq(teamFeedbacks.id, feedbackId), eq(teamFeedbacks.workspaceId, actor.workspaceId), isNull(teamFeedbacks.archivedAt))).returning();
  if (!feedback) throw notFound("team_feedback_not_found");
  await createAuditLog(database, { action: "team.feedback_deleted", actorMembershipId: actor.membershipId, actorUserId: actor.userId, resourceId: feedback.teamId, resourceType: "team", workspaceId: actor.workspaceId });
}

function cleanEmployeeInput(input: Partial<CreateEmployeeInput>) {
  return {
    avatarUrl: emptyToNull(input.avatarUrl),
    customFields: input.customFields,
    department: emptyToNull(input.department),
    employeeStatus: input.employeeStatus,
    employeeType: input.employeeType,
    firstName: input.firstName,
    hireDate: input.hireDate ? new Date(input.hireDate) : undefined,
    lastName: input.lastName,
    linkedContactId: emptyToNull(input.linkedContactId),
    linkedUserId: emptyToNull(input.linkedUserId),
    position: emptyToNull(input.position),
    primaryEmail: emptyToNull(input.primaryEmail),
    primaryPhone: emptyToNull(input.primaryPhone),
    primaryTeamId: emptyToNull(input.primaryTeamId),
    supervisorEmployeeId: emptyToNull(input.supervisorEmployeeId),
  };
}

function formatFullName(firstName: string, lastName: string) {
  return `${firstName.trim()} ${lastName.trim()}`.trim();
}

function emptyToNull(value?: string | null) {
  return value && value.trim() ? value : null;
}
