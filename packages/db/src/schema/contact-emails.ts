import { index, pgTable, text, timestamp, uuid, boolean } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";

export const contactEmails = pgTable(
  "contact_emails",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    label: text("label"),
    isPrimary: boolean("is_primary").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    contactIndex: index("contact_emails_contact_id_index").on(table.contactId),
    emailIndex: index("contact_emails_email_index").on(table.email),
  }),
);
