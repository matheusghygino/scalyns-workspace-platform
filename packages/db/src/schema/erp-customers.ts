import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspaces.js";
import { workspaceMemberships } from "./workspace-memberships.js";

export const erpCustomers = pgTable("erp_customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  sector: text("sector"),
  customerType: text("customer_type").notNull().default("company"),
  status: text("status").notNull().default("active"),
  crmOrganizationId: uuid("crm_organization_id"),
  crmContactId: uuid("crm_contact_id"),
  billingName: text("billing_name"),
  taxId: text("tax_id"),
  primaryEmail: text("primary_email"),
  primaryPhone: text("primary_phone"),
  billingAddress: text("billing_address"),
  shippingAddress: text("shipping_address"),
  ownerMembershipId: uuid("owner_membership_id").references(() => workspaceMemberships.id, { onDelete: "set null" }),
  notes: text("notes"),
  customFields: jsonb("custom_fields").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
