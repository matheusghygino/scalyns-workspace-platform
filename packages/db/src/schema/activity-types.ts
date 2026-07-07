import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const activityTypes = pgTable(
  "activity_types",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull().unique(),
    label: text("label").notNull(),
    color: text("color"),
    icon: text("icon"),
    isSystem: boolean("is_system").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    archivedIndex: index("activity_types_archived_at_index").on(table.archivedAt),
  }),
);
