import { z } from "zod";

export const fieldDataTypes = ["text", "textarea", "number", "currency", "boolean", "date", "datetime", "select", "multi_select", "email", "phone", "url"] as const;

export const fieldEntitySchema = z.enum(["contact", "organization", "lead", "customer", "vendor"]);
export type FieldEntityType = z.infer<typeof fieldEntitySchema>;

export const createFieldSchema = z.object({
  entityType: fieldEntitySchema,
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  description: z.string().optional(),
  dataType: z.enum(fieldDataTypes),
  isRequired: z.boolean().default(false),
  isFilterable: z.boolean().default(false),
  isSearchable: z.boolean().default(false),
  defaultValue: z.unknown().optional(),
  options: z.unknown().optional(),
  validationRules: z.record(z.unknown()).default({}),
  visibilityRules: z.record(z.unknown()).default({}),
  order: z.number().int().default(0),
});

export const updateFieldSchema = createFieldSchema.omit({ entityType: true, key: true }).partial();

export const listFieldsQuerySchema = z.object({ entity: fieldEntitySchema });
