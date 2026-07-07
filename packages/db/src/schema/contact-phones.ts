import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";

export const contactPhones = pgTable(
  "contact_phones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    label: text("label"),
    isPrimary: boolean("is_primary").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    contactIndex: index("contact_phones_contact_id_index").on(table.contactId),
    phoneIndex: index("contact_phones_phone_index").on(table.phone),
  }),
);
