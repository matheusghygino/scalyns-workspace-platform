/* global console, process */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
let exportOnly = false;
let archiveArg = null;
let appFilter = null;
for (let index = 0; index < argv.length; index++) {
  const arg = argv[index];
  if (arg === "--export-only") exportOnly = true;
  else if (arg === "--archive") archiveArg = argv[++index] ?? null;
  else if (arg === "--app") appFilter = argv[++index] ?? null;
  else throw new Error(`Unknown argument: ${arg}`);
}
const usage = "Usage: node scripts/build-integration-images.mjs [--app crm-web|api|platform-web|erp-web|mcp-server] [--export-only] [--archive existing-directory/bundle.tar]";
if (argv.includes("--archive") && !archiveArg) throw new Error(usage);
const archive = archiveArg ? resolve(archiveArg) : null;
if (exportOnly && !archive) throw new Error("--export-only requires --archive");
if (archive && (!existsSync(dirname(archive)) || !archive.endsWith(".tar"))) throw new Error("Archive parent must exist; use a .tar filename.");
if (archive && existsSync(archive)) throw new Error("Archive already exists; choose a new filename to preserve the previous artifact.");
const allDefinitions = [
  ["crm-web", "scalyns-crm-web", "Dockerfile.crm-web.prod", true],
  ["api", "scalyns-api", "Dockerfile.api.prod", true],
  ["platform-web", "scalyns-platform-web", "Dockerfile.platform-web.prod", true],
  ["erp-web", "scalyns-erp-web", "Dockerfile.erp-web.prod", false],
  ["mcp-server", "scalyns-mcp-server", "Dockerfile.mcp.prod", false],
  ["mcp-gateway", "scalyns-mcp-gateway", "Dockerfile.mcp-gateway.prod", false],
];
const appFilters = appFilter ? appFilter.split(",").map((value) => value.trim()).filter(Boolean) : null;
const definitions = appFilters ? allDefinitions.filter(([app]) => appFilters.includes(app)) : allDefinitions;
if (!definitions.length) throw new Error(`${usage}\nUnknown app: ${appFilter}`);
const created = new Date().toISOString();
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const dirty = Boolean(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim());
const images = [];
for (const [app, name, dockerfile, requireRc] of definitions) {
  const { version } = JSON.parse(readFileSync(resolve(root, `apps/${app}/package.json`), "utf8"));
  if (requireRc && !/^[0-9]+\.[0-9]+\.[0-9]+-rc\.[0-9]+$/.test(version)) throw new Error("Integration candidate builds require an explicit rc package version.");
  if (!requireRc && !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("Image builds require an explicit package version.");
  const tag = `matheushygino/${name}:v${version}`;
  console.log(`${exportOnly ? "Exporting existing" : "Building"} ${tag} for linux/amd64`);
  if (!exportOnly) execFileSync("docker", ["build", "--platform", "linux/amd64", "--file", dockerfile, "--tag", tag,
    "--build-arg", `APP_VERSION=${version}`, "--build-arg", `GIT_SHA=${revision}`, "--build-arg", `BUILD_TIME=${created}`,
    "--label", `org.opencontainers.image.version=${version}`, "--label", `org.opencontainers.image.created=${created}`,
    "--label", `org.opencontainers.image.revision=${revision}`, "--label", `io.scalyns.source-state=${dirty ? "working-tree" : "clean"}`,
    "--label", "io.scalyns.integration-increment=workspace-assistant-actions-0.2", "."], { cwd: root, stdio: "inherit" });
  const id = execFileSync("docker", ["image", "inspect", "--format", "{{.Id}}", tag], { encoding: "utf8" }).trim();
  const label = execFileSync("docker", ["image", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.version"}}', tag], { encoding: "utf8" }).trim();
  if (label !== version) throw new Error("Image version label does not match the candidate package version.");
  images.push({ app, tag, id });
}
const journal = JSON.parse(readFileSync(resolve(root, "packages/db/migrations/meta/_journal.json"), "utf8"));
const manifest = { created, platform: "linux/amd64", revision, sourceState: dirty ? "working-tree" : "clean", migration: journal.entries.at(-1).tag, images, archive: null };
if (archive) {
  execFileSync("docker", ["image", "save", "--output", archive, ...images.map((image) => image.tag)], { stdio: "inherit" });
  const hash = createHash("sha256"); for await (const chunk of createReadStream(archive)) hash.update(chunk);
  manifest.archive = { path: archive, sha256: hash.digest("hex") };
  writeFileSync(`${archive}.json`, `${JSON.stringify(manifest, null, 2)}\n`);
}
console.log(JSON.stringify(manifest, null, 2));

