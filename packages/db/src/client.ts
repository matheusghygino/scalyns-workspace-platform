import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

import { getDbEnv } from "./env.js";
import * as schema from "./schema/index.js";

const { Pool } = pg;

const env = getDbEnv();

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
});

export const db = drizzle(pool, { schema });

export type DbClient = typeof db;
