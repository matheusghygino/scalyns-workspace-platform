import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";

export const contactAddresses = pgTable(
  "contact_addresses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    label: text("label"),
    street: text("street"),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    postalCode: text("postal_code"),
    isPrimary: boolean("is_primary").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    contactIndex: index("contact_addresses_contact_id_index").on(table.contactId),
  }),
);
