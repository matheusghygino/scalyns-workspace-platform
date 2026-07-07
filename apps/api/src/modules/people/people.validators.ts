import { z } from "zod";

const employeeTypes = ["full_time", "part_time", "contractor", "temporary", "intern", "seasonal", "other"] as const;
const employeeStatuses = ["active", "inactive", "vacation", "leave", "terminated"] as const;
const feedbackTypes = ["positive", "constructive", "warning", "note"] as const;
const feedbackVisibility = ["private", "manager_only", "directors", "employee_visible"] as const;
const attendanceStatuses = ["present", "absent", "late", "vacation", "sick_leave", "day_off", "holiday"] as const;

export const listPeopleQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(employeeStatuses).optional(),
  teamId: z.string().uuid().optional(),
}).partial();

export const createEmployeeSchema = z.object({
  avatarUrl: z.string().url().optional().or(z.literal("")),
  customFields: z.record(z.string(), z.unknown()).default({}),
  department: z.string().optional(),
  employeeStatus: z.enum(employeeStatuses).default("active"),
  employeeType: z.enum(employeeTypes).default("full_time"),
  firstName: z.string().min(1),
  hireDate: z.string().optional(),
  lastName: z.string().min(1),
  linkedContactId: z.string().uuid().optional().or(z.literal("")),
  linkedUserId: z.string().uuid().optional().or(z.literal("")),
  performanceScore: z.coerce.number().min(0).max(100).default(0),
  position: z.string().optional(),
  primaryEmail: z.string().email().optional().or(z.literal("")),
  primaryPhone: z.string().optional(),
  primaryTeamId: z.string().uuid().optional().or(z.literal("")),
  supervisorEmployeeId: z.string().uuid().optional().or(z.literal("")),
});

export const updateEmployeeSchema = createEmployeeSchema.partial();

export const createEmployeeFeedbackSchema = z.object({
  comment: z.string().min(1),
  feedbackDate: z.string().optional(),
  type: z.enum(feedbackTypes).default("note"),
  visibility: z.enum(feedbackVisibility).default("manager_only"),
});

export const updateFeedbackSchema = createEmployeeFeedbackSchema.partial();

export const createAttendanceSchema = z.object({
  note: z.string().optional(),
  recordDate: z.string().min(1),
  status: z.enum(attendanceStatuses).default("present"),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
export type CreateEmployeeFeedbackInput = z.infer<typeof createEmployeeFeedbackSchema>;
export type UpdateFeedbackInput = z.infer<typeof updateFeedbackSchema>;
export type CreateAttendanceInput = z.infer<typeof createAttendanceSchema>;
