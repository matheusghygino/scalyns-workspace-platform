/* global console, process */
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const suites = { security: "assistant/assistant.security.integration.test.ts", oauth: "assistant/assistant.oauth.integration.test.ts", queries: "assistant/assistant.queries.integration.test.ts", chat: "assistant/assistant.chat.integration.test.ts", actions: "assistant/assistant.actions.integration.test.ts", access: "access/app-access.integration.test.ts", reconciliation: "reconciliation/reconciliation.integration.test.ts" };
const requested = process.argv.slice(2);
if (requested.some((name) => !(name in suites))) throw new Error("Use only: security oauth queries chat actions access reconciliation");
for (const name of requested.length ? requested : Object.keys(suites)) {
  const container = `scalyns-assistant-test-${randomUUID().slice(0, 8)}`;
  let started = false;
  let child;
  const cleanup = async () => { if (started) { started = false; await exec("docker", ["rm", "--force", container]).catch(() => {}); } };
  const interrupt = () => { child?.kill(); void cleanup(); };
  process.once("SIGINT", interrupt); process.once("SIGTERM", interrupt);
  try {
    await exec("docker", ["run", "--detach", "--rm", "--name", container, "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD=assistant-test-only", "-e", "POSTGRES_DB=scalyns_assistant_test", "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
    started = true;
    const port = (await exec("docker", ["port", container, "5432/tcp"])).stdout.trim().split(":").at(-1);
    const url = `postgresql://postgres:assistant-test-only@127.0.0.1:${port}/scalyns_assistant_test`;
    console.log(`Assistant ${name}: disposable local PostgreSQL; no live provider credentials.`);
    child = spawn(process.execPath, ["--import", "tsx/esm", "--test", `apps/api/src/modules/${suites[name]}`], { cwd: root, stdio: "inherit", env: { ...process.env, DATABASE_URL: url, ASSISTANT_TEST_DATABASE_URL: url, NODE_ENV: "test" } });
    const code = await new Promise((done, reject) => { child.once("error", reject); child.once("exit", (value) => done(value ?? 1)); });
    if (code !== 0) { process.exitCode = code; break; }
  } finally { await cleanup(); process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt); }
}
