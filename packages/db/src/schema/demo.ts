import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { users } from "./users.js";
import { workspaces } from "./workspaces.js";

/**
 * Self-service demo sessions. A token authorizes a single browser to enter a
 * throwaway workspace for a limited time; expired rows are cleaned up by the worker.
 */
export const demoSessions = pgTable(
  "demo_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull(),
    visitorName: text("visitor_name"),
    visitorEmail: text("visitor_email"),
    appKey: text("app_key").notNull().default("crm"),
    locale: text("locale").notNull().default("en"),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    sessionExpiresAt: timestamp("session_expires_at", { withTimezone: true }),
  },
  (table) => ({
    tokenUnique: uniqueIndex("demo_sessions_token_hash_unique").on(table.tokenHash),
    sessionExpiresIndex: index("demo_sessions_session_expires_index").on(table.sessionExpiresAt),
    workspaceIndex: index("demo_sessions_workspace_index").on(table.workspaceId),
  }),
);
