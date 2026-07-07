import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const analyticsDatasets = pgTable(
  "analytics_datasets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    sourceType: text("source_type").default("internal").notNull(),
    connectorKey: text("connector_key"),
    status: text("status").default("available").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    isSystem: boolean("is_system").default(true).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    keyUnique: uniqueIndex("analytics_datasets_key_unique").on(table.key),
    sourceTypeIndex: index("analytics_datasets_source_type_index").on(table.sourceType, table.status),
  }),
);

export const analyticsMetrics = pgTable(
  "analytics_metrics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    datasetKey: text("dataset_key").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    valueType: text("value_type").default("number").notNull(),
    aggregation: text("aggregation").default("count").notNull(),
    defaultFormat: text("default_format").default("number").notNull(),
    isSystem: boolean("is_system").default(true).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    datasetMetricUnique: uniqueIndex("analytics_metrics_dataset_key_unique").on(table.datasetKey, table.key),
    datasetIndex: index("analytics_metrics_dataset_index").on(table.datasetKey, table.isActive),
  }),
);

export const analyticsDimensions = pgTable(
  "analytics_dimensions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    datasetKey: text("dataset_key").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    dataType: text("data_type").default("text").notNull(),
    isFilterable: boolean("is_filterable").default(true).notNull(),
    isGroupable: boolean("is_groupable").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => ({
    datasetDimensionUnique: uniqueIndex("analytics_dimensions_dataset_key_unique").on(table.datasetKey, table.key),
    datasetIndex: index("analytics_dimensions_dataset_index").on(table.datasetKey),
  }),
);

export const analyticsQueryLogs = pgTable(
  "analytics_query_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id"),
    datasetKey: text("dataset_key").notNull(),
    metrics: jsonb("metrics").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    dimensions: jsonb("dimensions").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    durationMs: text("duration_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    workspaceDatasetIndex: index("analytics_query_logs_workspace_dataset_index").on(table.workspaceId, table.datasetKey, table.createdAt),
  }),
);
