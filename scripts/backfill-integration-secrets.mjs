/* global console, process */
// Load environment explicitly, e.g. node --env-file=.env scripts/backfill-integration-secrets.mjs --dry-run
const args = process.argv.slice(2);
if (args.some((arg) => !["--apply", "--dry-run"].includes(arg)) || args.includes("--apply") && args.includes("--dry-run")) throw new Error("Use --dry-run (default) or --apply; credentials are read only from environment variables.");
const { db, pool } = await import("../packages/db/dist/index.js");
try {
  const { backfillIntegrationSecrets } = await import("../apps/api/dist/modules/integrations/integration.backfill.js");
  const result = await backfillIntegrationSecrets(db, { apply: args.includes("--apply"), key: process.env.SECRETS_ENCRYPTION_KEY });
  console.log(JSON.stringify(result));
} catch {
  console.error("Integration secret backfill failed. Check migrations, database access and the encryption key; no credential values were logged.");
  process.exitCode = 1;
} finally { await pool.end(); }
