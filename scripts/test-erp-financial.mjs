/* global console, process */
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testPath = process.argv[2] ?? "apps/api/src/modules/erp/erp.financial.integration.test.ts";
if (!["apps/api/src/modules/erp/erp.financial.integration.test.ts", "apps/api/src/modules/erp/erp.dashboard.integration.test.ts", "apps/api/src/modules/demo/demo.integration.test.ts"].includes(testPath)) throw new Error("unknown_postgres_integration_suite");
const container = `scalyns-erp-financial-test-${randomUUID().slice(0, 8)}`;
let started = false;
let child;
const cleanup = async () => {
  if (!started) return;
  started = false;
  await exec("docker", ["rm", "--force", container]).catch(() => {});
};
const interrupt = () => { child?.kill(); void cleanup(); };
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

try {
  await exec("docker", ["run", "--detach", "--rm", "--name", container, "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD=financial-test-only", "-e", "POSTGRES_DB=scalyns_erp_financial_test", "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
  started = true;
  const address = (await exec("docker", ["port", container, "5432/tcp"])).stdout.trim();
  const port = address.split(":").at(-1);
  const url = `postgresql://postgres:financial-test-only@127.0.0.1:${port}/scalyns_erp_financial_test`;
  console.log(`Running ${testPath} against disposable PostgreSQL.`);
  child = spawn(process.execPath, ["--import", "tsx/esm", "--test", testPath], {
    cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url, ERP_FINANCIAL_TEST_DATABASE_URL: url, DEMO_TEST_DATABASE_URL: testPath.includes("/demo/") ? url : "", NODE_ENV: "test" },
  });
  process.exitCode = await new Promise((resolveExit, reject) => { child.once("error", reject); child.once("exit", (code) => resolveExit(code ?? 1)); });
} finally {
  await cleanup();
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}
