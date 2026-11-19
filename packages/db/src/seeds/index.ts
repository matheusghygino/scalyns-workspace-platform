import { db, pool } from "../client.js";
import { seedActivityTypes } from "./activity-types.js";
import { seedAnalyticsCatalog } from "./analytics-catalog.js";
import { seedCorePermissions } from "./core-permissions.js";
import { seedCoreRoles } from "./core-roles.js";
import { seedDefaultPipelines } from "./default-pipeline.js";
import { seedRolePermissions, seedWorkspaceRolePermissions } from "./role-permissions.js";

export async function seedCore(): Promise<void> {
  await seedCorePermissions(db);
  await seedCoreRoles(db);
  await seedRolePermissions(db);
  await seedWorkspaceRolePermissions(db);
  await seedDefaultPipelines(db);
  await seedActivityTypes(db);
  await seedAnalyticsCatalog(db);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seedCore()
    .then(async () => {
      await pool.end();
    })
    .catch(async (error: unknown) => {
      console.error(error);
      await pool.end();
      process.exitCode = 1;
    });
}
