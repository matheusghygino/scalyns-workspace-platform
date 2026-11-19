import { z } from "zod";

const optionalString = z.preprocess((value) => value === null ? undefined : value, z.string().optional());

export const contactEmailSchema = z.object({ email: z.string().email().transform((value) => value.toLowerCase()), label: optionalString, isPrimary: z.boolean().default(false) });
export const contactPhoneSchema = z.object({ phone: z.string().min(1), label: optionalString, isPrimary: z.boolean().default(false) });
export const contactAddressSchema = z.object({ label: optionalString, street: optionalString, city: optionalString, state: optionalString, country: optionalString, postalCode: optionalString, isPrimary: z.boolean().default(false) });

function hasLocation(value: { addresses?: Array<{ city?: string; street?: string }> }) {
  return value.addresses?.some((address) => Boolean(address.street || address.city)) ?? false;
}

const contactBaseSchema = z.object({
    type: z.enum(["person", "organization"]).default("person"),
    fullName: z.string().optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    primaryEmail: z.string().email().transform((value) => value.toLowerCase()).optional(),
    primaryPhone: z.string().optional(),
    organizationId: z.string().uuid().optional(),
    ownerMembershipId: z.string().uuid().optional(),
    customFields: z.record(z.unknown()).default({}),
    emails: z.array(contactEmailSchema).default([]),
    phones: z.array(contactPhoneSchema).default([]),
    addresses: z.array(contactAddressSchema).default([]),
    tags: z.array(z.string().min(1)).default([]),
    forced: z.boolean().default(false),
  });

export const createContactSchema = contactBaseSchema
  .refine((value) => value.type === "organization" || Boolean(value.fullName ?? value.firstName ?? value.lastName), "person_contact_requires_name")
  .refine((value) => value.type === "organization" || Boolean(value.primaryEmail || value.emails.length > 0 || value.primaryPhone || value.phones.length > 0 || value.organizationId || hasLocation(value)), "person_contact_requires_identifier");

export const updateContactSchema = contactBaseSchema.partial().extend({ customFields: z.record(z.unknown()).optional() });

export const listContactsQuerySchema = z.object({
  type: z.enum(["person", "organization"]).optional(),
  owner: z.string().uuid().optional(),
  tag: z.string().optional(),
  organizationId: z.string().uuid().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25),
});

export const searchContactsQuerySchema = z.object({ q: z.string().min(1), limit: z.coerce.number().int().positive().max(25).default(10) });
