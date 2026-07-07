import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";

import { contacts } from "./contacts.js";
import { workspaces } from "./workspaces.js";

export const contactTags = pgTable(
  "contact_tags",
  {
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.contactId, table.tag] }),
    tagWorkspaceIndex: index("contact_tags_tag_workspace_id_index").on(table.tag, table.workspaceId),
  }),
);
