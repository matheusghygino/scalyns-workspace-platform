import { z } from "zod";

const dbEnvSchema = z.object({
  DATABASE_URL: z.string().url().startsWith("postgresql://"),
});

export type DbEnv = z.infer<typeof dbEnvSchema>;

export function getDbEnv(env: NodeJS.ProcessEnv = process.env): DbEnv {
  return dbEnvSchema.parse(env);
}
