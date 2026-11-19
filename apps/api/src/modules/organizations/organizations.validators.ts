import { z } from "zod";

const domainSchema = z.string().transform((value) => value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "")).pipe(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i));

const organizationEmailSchema = z.object({ email: z.string().email().transform((value) => value.toLowerCase()), label: z.string().optional(), isPrimary: z.boolean().default(false) });
const organizationPhoneSchema = z.object({ phone: z.string().min(1), label: z.string().optional(), isPrimary: z.boolean().default(false) });

function hasLocation(value: { customFields?: Record<string, unknown> }) {
  return Boolean(value.customFields?.address || value.customFields?.city);
}

const organizationBaseSchema = z.object({
  name: z.string().min(1),
  sector: z.string().trim().min(1).optional().or(z.literal("")),
  domain: domainSchema.optional(),
  emails: z.array(organizationEmailSchema).default([]),
  phones: z.array(organizationPhoneSchema).default([]),
  primaryEmail: z.string().email().transform((value) => value.toLowerCase()).optional(),
  primaryPhone: z.string().optional(),
  ownerMembershipId: z.string().uuid().optional(),
  customFields: z.record(z.unknown()).default({}),
  forced: z.boolean().default(false),
});

export const createOrganizationSchema = organizationBaseSchema.refine((value) => Boolean(value.domain || value.primaryEmail || value.emails.length > 0 || value.primaryPhone || value.phones.length > 0 || hasLocation(value)), "organization_requires_identifier");

export const updateOrganizationSchema = organizationBaseSchema.partial().extend({ customFields: z.record(z.unknown()).optional() });

export const listOrganizationsQuerySchema = z.object({ search: z.string().optional(), page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(25) });
