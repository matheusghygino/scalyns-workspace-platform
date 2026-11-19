/* global console, process */
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtime = process.argv.includes("--runtime");
const ai = process.argv.includes("--ai");
const workflows = process.argv.includes("--workflows");
const jobber = process.argv.includes("--jobber");
const communications = process.argv.includes("--communications");
const marketing = process.argv.includes("--marketing");
const acquisition = process.argv.includes("--acquisition");
const lifecycle = process.argv.includes("--lifecycle");
const databaseName = communications ? "scalyns_communications_test" : marketing ? "scalyns_marketing_test" : jobber ? "scalyns_jobber_test" : acquisition ? "scalyns_acquisition_test" : lifecycle ? "scalyns_lifecycle_test" : workflows ? "scalyns_workflows_test" : ai ? "scalyns_communication_ai_test" : runtime ? "scalyns_integrations_runtime_test" : "scalyns_integrations_test";
const testFile = marketing ? "apps/api/src/modules/marketing-sequences/marketing-sequence.integration.test.ts" : communications ? "apps/api/src/modules/communications/communication.integration.test.ts" : jobber ? "apps/api/src/modules/connectors/jobber-reconciliation.integration.test.ts" : acquisition ? "apps/api/src/modules/acquisition/acquisition.integration.test.ts" : lifecycle ? "apps/api/src/modules/lifecycle/lifecycle.integration.test.ts" : workflows ? "apps/api/src/modules/automations/automation.engine.integration.test.ts" : ai ? "apps/api/src/modules/ai/ai.integration.test.ts" : runtime ? "apps/api/src/modules/integrations/integration.runtime.integration.test.ts" : "apps/api/src/modules/integrations/integration.integration.test.ts";
const container = `scalyns-integrations-test-${randomUUID().slice(0, 8)}`;
let started = false;
let child;
async function cleanup() { if (started) { started = false; await exec("docker", ["rm", "--force", container]).catch(() => {}); } }
const interrupt = () => { child?.kill(); void cleanup(); };
process.once("SIGINT", interrupt); process.once("SIGTERM", interrupt);
try {
  await exec("docker", ["run", "--detach", "--rm", "--name", container, "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD=integration-test-only", "-e", `POSTGRES_DB=${databaseName}`, "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
  started = true;
  const address = (await exec("docker", ["port", container, "5432/tcp"])).stdout.trim();
  const port = address.split(":").at(-1);
  const url = `postgresql://postgres:integration-test-only@127.0.0.1:${port}/${databaseName}`;
  console.log("Running Integration Hub coverage against disposable PostgreSQL; providers are synthetic.");
  child = spawn(process.execPath, ["--import", "tsx/esm", "--test", testFile], { cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url, COMMUNICATIONS_TEST_DATABASE_URL: communications ? url : "", JOBBER_RECONCILIATION_TEST_DATABASE_URL: jobber ? url : "", MARKETING_TEST_DATABASE_URL: marketing ? url : "", ACQUISITION_TEST_DATABASE_URL: acquisition ? url : "", LIFECYCLE_TEST_DATABASE_URL: lifecycle ? url : "", INTEGRATIONS_TEST_DATABASE_URL: runtime || ai || workflows || jobber || communications || acquisition || lifecycle || marketing ? "" : url, INTEGRATIONS_RUNTIME_TEST_DATABASE_URL: runtime && !ai && !workflows && !jobber && !communications && !acquisition && !lifecycle ? url : "", COMMUNICATION_AI_TEST_DATABASE_URL: ai ? url : "", WORKFLOWS_TEST_DATABASE_URL: workflows ? url : "", NODE_ENV: "test", INTEGRATIONS_BROWSER_TEST: process.argv.includes("--browser") ? "true" : "false" } });
  process.exitCode = await new Promise((done, reject) => { child.once("error", reject); child.once("exit", (code) => done(code ?? 1)); });
} finally { await cleanup(); process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt); }
