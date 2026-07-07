import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";

// --- HELPERS ---

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { field += '"'; i++; continue; }
      if (ch === '"') { inQuotes = false; continue; }
      field += ch;
    } else {
      if (ch === '"') { inQuotes = true; continue; }
      if (ch === ",") { row.push(field); field = ""; continue; }
      if (ch === "\r") continue;
      if (ch === "\n") { row.push(field); field = ""; rows.push(row); row = []; continue; }
      field += ch;
    }
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function parseTSV(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    rows.push(line.split("\t"));
  }
  return rows;
}

function rowsToObjects(headers: string[], rows: string[][]): Record<string, string>[] {
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h.trim().toLowerCase()] = (r[i] ?? "").trim(); });
    return obj;
  });
}

function writeCSV(path: string, headers: string[], rows: string[][]) {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [headers.join(","), ...rows.map((r) => r.map(escape).join(","))];
  writeFileSync(path, "\ufeff" + lines.join("\n"), "utf-8");
}

function normalizeEmail(e: string | undefined | null): string {
  if (!e) return "";
  return e.trim().toLowerCase().replace(/\s/g, "");
}

function normalizePhone(p: string | undefined | null): string {
  if (!p) return "";
  // Keep only digits
  return p.trim().replace(/[^\d+]/g, "").replace(/^(\+?55)?/, "");
}

function normalizeName(value: string | undefined | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function pickFirstEmail(emails: string | undefined | null): string {
  if (!emails) return "";
  try {
    const parsed = JSON.parse(emails);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed[0]?.value ?? parsed[0] ?? "";
    if (typeof parsed === "string") return parsed;
    if (parsed?.value) return parsed.value;
  } catch { /* not json, treat as raw */ }
  return emails.trim();
}

function pickFirstPhone(phones: string | undefined | null): string {
  if (!phones) return "";
  try {
    const parsed = JSON.parse(phones);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed[0]?.value ?? parsed[0] ?? "";
    if (typeof parsed === "string") return parsed;
    if (parsed?.value) return parsed.value;
  } catch { /* not json */ }
  return phones.trim();
}

function splitName(full: string): [string, string] {
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return [parts[0], ""];
  return [parts[0], parts.slice(1).join(" ")];
}

// --- TYPES ---

interface ContactRecord {
  source: "krayin" | "jobber";
  externalId: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  organizationName: string;
  title: string;
  description: string;
  value: string;
  currency: string;
  sourceField: string;
  tags: string[];
  status: string;
  leadType: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string;
  lastServiceDate: string;
  jobs: number;
  invoices: number;
  invoicesTotal: number;
}

// --- MAIN ---

interface Config {
  activeClientsFile: string;
  krayinDir: string;
  jobberCsv: string;
  outputDir: string;
  activeDays: number;
}

function parseArgs(): Config {
  const args = process.argv.slice(2);
  const cfg: Config = {
    activeClientsFile: "",
    krayinDir: "",
    jobberCsv: "",
    outputDir: join(process.cwd(), "output"),
    activeDays: 45,
  };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--krayin" && args[i + 1]) cfg.krayinDir = args[i + 1];
    if (args[i] === "--jobber" && args[i + 1]) cfg.jobberCsv = args[i + 1];
    if (args[i] === "--output" && args[i + 1]) cfg.outputDir = args[i + 1];
    if (args[i] === "--active-clients" && args[i + 1]) cfg.activeClientsFile = args[i + 1];
    if (args[i] === "--active-days" && args[i + 1]) cfg.activeDays = Number(args[i + 1]);
    if (args[i] === "--help") { printHelp(); process.exit(0); }
  }
  if (!cfg.krayinDir || !cfg.jobberCsv) {
    console.error("Usage: tsx normalize-and-classify.ts --krayin <dir> --jobber <csv> [--output <dir>] [--active-clients <txt>] [--active-days 45]");
    console.error("  --krayin    path to Krayin CSV export directory");
    console.error("  --jobber    path to Jobber CSV file");
    console.error("  --output    output directory (default: ./output)");
    console.error("  --active-clients newline-delimited active client names for Follow Up classification");
    console.error("  --active-days  days since last service to consider active (default: 45)");
    process.exit(1);
  }
  return cfg;
}

function printHelp() {
  console.log("normalize-and-classify.ts - Normalize, deduplicate and classify CRM import data");
  console.log("");
  console.log("Usage:");
  console.log("  tsx normalize-and-classify.ts --krayin <dir> --jobber <csv> [options]");
  console.log("");
  console.log("Options:");
  console.log("  --krayin <dir>      Path to Krayin CSV export directory (required)");
  console.log("  --jobber <csv>      Path to Jobber CSV file (required)");
  console.log("  --output <dir>      Output directory (default: ./output)");
  console.log("  --active-clients <txt> Newline-delimited client names that must go to Follow Up");
  console.log("  --active-days <n>   Days since last service for active status (default: 45)");
  console.log("");
  console.log("Output files:");
  console.log("  follow-up-import.csv       Records for Follow Up pipeline (active clients)");
  console.log("  re-engagement-import.csv   Records for Re-engagement pipeline (cold/lost)");
  console.log("  duplicate-report.csv       Records identified as potential duplicates");
  console.log("  import-report.json         Summary statistics");
}

function loadTSV(dir: string, name: string): Record<string, string>[] {
  const path = join(dir, `${name}.tsv`);
  if (!existsSync(path)) {
    console.warn(`  [warn] Krayin table not found: ${name}.tsv`);
    return [];
  }
  const raw = readFileSync(path, "utf-8");
  const rows = parseTSV(raw);
  if (rows.length < 2) return [];
  return rowsToObjects(rows[0], rows);
}

function loadKrayinData(dir: string): ContactRecord[] {
  const records: ContactRecord[] = [];

  // Load reference tables as object arrays
  const stageRows = loadTSV(dir, "lead_stages");
  const orgRows = loadTSV(dir, "organizations");
  const personRows = loadTSV(dir, "persons");
  const leadRows = loadTSV(dir, "leads");

  if (!leadRows.length) {
    console.warn("  [warn] No leads found in Krayin export");
    return [];
  }

  // Build lookup maps
  const stages = new Map<string, string>();
  stageRows.forEach((r) => stages.set(r.id, r.name || r.code));

  const orgs = new Map<string, string>();
  orgRows.forEach((r) => orgs.set(r.id, r.name));

  // Build persons map
  const persons = new Map<string, { name: string; email: string; phone: string; orgId: string }>();
  personRows.forEach((r) => {
    persons.set(r.id, {
      name: r.name || "",
      email: normalizeEmail(pickFirstEmail(r.emails)),
      phone: normalizePhone(pickFirstPhone(r.contact_numbers)),
      orgId: r.organization_id || "",
    });
  });

  // Process leads
  for (const lead of leadRows) {
    const person = persons.get(lead.person_id);
    const orgName = person?.orgId ? orgs.get(person.orgId) ?? "" : "";

    // Determine classification from Krayin status
    let krayinStatus = "open";
    if (lead.status === "1") krayinStatus = "won";
    else if (lead.status === "2") krayinStatus = "lost";

    records.push({
      source: "krayin",
      externalId: lead.id,
      name: person?.name ?? lead.title,
      firstName: person?.name ? splitName(person.name)[0] : "",
      lastName: person?.name ? splitName(person.name)[1] : "",
      email: person?.email ?? "",
      phone: person?.phone ?? "",
      organizationName: orgName,
      title: lead.title || "",
      description: lead.description || "",
      value: lead.lead_value || "",
      currency: "BRL",
      sourceField: lead.lead_source_id || "",
      tags: [],
      status: krayinStatus,
      leadType: lead.lead_type_id || "",
      createdAt: lead.created_at || "",
      updatedAt: lead.updated_at || "",
      closedAt: lead.closed_at || "",
      lastServiceDate: lead.updated_at || lead.closed_at || lead.created_at || "",
      jobs: 0,
      invoices: 0,
      invoicesTotal: 0,
    });
  }

  console.log(`  Loaded ${records.length} leads from Krayin`);
  return records;
}

function loadJobberData(csvPath: string): ContactRecord[] {
  if (!existsSync(csvPath)) {
    console.error(`  [error] Jobber CSV not found: ${csvPath}`);
    return [];
  }
  const raw = readFileSync(csvPath, "utf-8");
  const rows = parseCSV(raw);
  if (rows.length < 2) {
    console.warn("  [warn] Jobber CSV has no data rows");
    return [];
  }
  const headers = rows[0].map((h) => h.trim());
  const data = rows.slice(1).filter((r) => r.some((c) => c.trim()));

  function col(name: string): number {
    const idx = headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());
    if (idx === -1) console.warn(`  [warn] Jobber column not found: "${name}"`);
    return idx;
  }

  const idxName = col("Client name");
  const idxStatus = col("Status");
  const idxSource = col("Lead source");
  const idxPhone = col("Phone");
  const idxEmail = col("Email");
  const idxCreated = col("Created date");
  const idxJobs = col("Jobs");
  const idxInvoices = col("Invoices ($)");
  const idxTags = col("Tags");
  const idxLead = col("Lead");

  const records: ContactRecord[] = [];
  for (const r of data) {
    const name = idxName >= 0 ? r[idxName] ?? "" : "";
    const status = idxStatus >= 0 ? (r[idxStatus] ?? "").trim() : "";
    const phone = idxPhone >= 0 ? normalizePhone(r[idxPhone]) : "";
    const email = idxEmail >= 0 ? normalizeEmail(r[idxEmail]) : "";
    const createdDate = idxCreated >= 0 ? (r[idxCreated] ?? "").trim() : "";
    const jobs = idxJobs >= 0 ? Number(r[idxJobs] ?? 0) : 0;
    const invoicesTotal = idxInvoices >= 0 ? parseFloat((r[idxInvoices] ?? "0").replace(",", ".")) : 0;
    const tagsRaw = idxTags >= 0 ? (r[idxTags] ?? "").trim() : "";
    const lead = idxLead >= 0 ? (r[idxLead] ?? "").trim() : "";
    const source = idxSource >= 0 ? (r[idxSource] ?? "").trim() : "";

    records.push({
      source: "jobber",
      externalId: phone || email || name,
      name: name,
      firstName: splitName(name)[0],
      lastName: splitName(name)[1],
      email: email,
      phone: phone,
      organizationName: "",
      title: name,
      description: "",
      value: "",
      currency: "BRL",
      sourceField: source,
      tags: tagsRaw ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean) : [],
      status: status,
      leadType: lead,
      createdAt: createdDate,
      updatedAt: "",
      closedAt: "",
      lastServiceDate: createdDate,
      jobs: jobs,
      invoices: 0,
      invoicesTotal,
    });
  }

  console.log(`  Loaded ${records.length} records from Jobber CSV`);
  return records;
}

function normalizeRecords(records: ContactRecord[]): ContactRecord[] {
  return records.map((r) => ({
    ...r,
    email: normalizeEmail(r.email),
    phone: normalizePhone(r.phone),
  }));
}

function loadActiveClientNames(path: string): string[] {
  if (!path) return [];
  if (!existsSync(path)) {
    console.error(`  [error] Active clients file not found: ${path}`);
    process.exit(1);
  }
  const names = readFileSync(path, "utf-8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  console.log(`  Loaded ${names.length} active client name rows from ${path}`);
  return names;
}

function uniqueNormalizedNames(names: string[]): string[] {
  return Array.from(new Set(names.map(normalizeName).filter(Boolean)));
}

function isActiveClientName(record: ContactRecord, activeNames: string[]): boolean {
  return Boolean(activeClientNameMatch(record, activeNames));
}

function activeClientNameMatch(record: ContactRecord, activeNames: string[]): string {
  if (activeNames.length === 0) return "";
  const recordName = normalizeName(record.name || record.title || record.organizationName);
  if (!recordName) return "";
  return activeNames.find((activeName) => recordName === activeName || recordName.startsWith(`${activeName} `)) ?? "";
}

interface DedupKey {
  email: string;
  phone: string;
  nameOrg: string; // firstName + lastName + organizationName normalized
}

function dedupKey(record: ContactRecord): DedupKey {
  return {
    email: record.email,
    phone: record.phone,
    nameOrg: `${record.firstName.toLowerCase().trim()}|${record.lastName.toLowerCase().trim()}|${record.organizationName.toLowerCase().trim()}`,
  };
}

interface DedupResult {
  records: ContactRecord[];
  duplicates: ContactRecord[];
}

function deduplicate(records: ContactRecord[], activeNames: string[] = []): DedupResult {
  const seenByEmail = new Map<string, ContactRecord>();
  const seenByPhone = new Map<string, ContactRecord>();
  const seenByNameOrg = new Map<string, ContactRecord>();
  const seenByActiveName = new Map<string, ContactRecord>();
  const kept: ContactRecord[] = [];
  const duplicates: ContactRecord[] = [];
  const sortedRecords = [...records].sort((a, b) => {
    const activeCompare = Number(isActiveClientName(b, activeNames)) - Number(isActiveClientName(a, activeNames));
    if (activeCompare) return activeCompare;
    return Number(b.source === "jobber") - Number(a.source === "jobber");
  });

  for (const record of sortedRecords) {
    const key = dedupKey(record);
    const activeName = activeClientNameMatch(record, activeNames);
    let isDuplicate = false;

    // Priority: email > phone > name+org
    if (activeName && seenByActiveName.has(activeName)) {
      duplicates.push(record);
      isDuplicate = true;
    } else if (key.email && seenByEmail.has(key.email)) {
      duplicates.push(record);
      isDuplicate = true;
    } else if (key.phone && seenByPhone.has(key.phone)) {
      duplicates.push(record);
      isDuplicate = true;
    } else if (key.nameOrg && key.nameOrg !== "||" && seenByNameOrg.has(key.nameOrg)) {
      duplicates.push(record);
      isDuplicate = true;
    }

    if (!isDuplicate) {
      kept.push(record);
      if (key.email) seenByEmail.set(key.email, record);
      if (key.phone) seenByPhone.set(key.phone, record);
      if (key.nameOrg && key.nameOrg !== "||") seenByNameOrg.set(key.nameOrg, record);
      if (activeName) seenByActiveName.set(activeName, record);
    }
  }

  console.log(`  ${kept.length} unique records after dedup, ${duplicates.length} duplicates removed`);
  return { records: kept, duplicates };
}

function classify(
  records: ContactRecord[],
  activeDays: number,
  activeNames: string[] = [],
): { followUp: ContactRecord[]; reEngagement: ContactRecord[] } {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - activeDays);
  const cutoffStr = cutoff.toISOString().split("T")[0];

  const followUp: ContactRecord[] = [];
  const reEngagement: ContactRecord[] = [];

  for (const record of records) {
    const isExplicitActiveClient = isActiveClientName(record, activeNames);
    if (activeNames.length > 0) {
      if (isExplicitActiveClient) followUp.push(record);
      else reEngagement.push(record);
      continue;
    }

    const isActiveClient =
      // Jobber: Status "Active" and has had jobs/invoices
      (record.source === "jobber" && record.status.toLowerCase() === "active" && (record.jobs > 0 || record.invoicesTotal > 0))
      ||
      // Krayin: won lead with recent activity
      (record.source === "krayin" && (record.status === "won" || (record.status === "open" && record.jobs > 0)));

    const hasRecentService =
      record.lastServiceDate && record.lastServiceDate >= cutoffStr;

    if (isActiveClient && hasRecentService) {
      followUp.push(record);
    } else {
      reEngagement.push(record);
    }
  }

  console.log(`  ${followUp.length} → Follow Up pipeline (active clients)`);
  console.log(`  ${reEngagement.length} → Re-engagement pipeline`);
  return { followUp, reEngagement };
}

function activeClientMatchReport(activeNames: string[], followUp: ContactRecord[]) {
  const matched = new Set<string>();
  for (const record of followUp) {
    const recordName = normalizeName(record.name || record.title || record.organizationName);
    for (const activeName of activeNames) {
      if (recordName === activeName || recordName.startsWith(`${activeName} `)) {
        matched.add(activeName);
      }
    }
  }
  return {
    matched: activeNames.filter((name) => matched.has(name)),
    unmatched: activeNames.filter((name) => !matched.has(name)),
  };
}

function generateActiveClientReport(activeClientRows: string[], followUp: ContactRecord[]): string[][] {
  const uniqueRows = Array.from(new Set(activeClientRows.map((name) => name.trim()).filter(Boolean)));
  return uniqueRows.map((name) => {
    const normalized = normalizeName(name);
    const matches = followUp.filter((record) => {
      const recordName = normalizeName(record.name || record.title || record.organizationName);
      return recordName === normalized || recordName.startsWith(`${normalized} `);
    });
    return [name, normalized, String(matches.length), matches.map((record) => record.name || record.title).join("; ")];
  });
}

function generateOutput(
  records: ContactRecord[],
  pipelineName: string,
  stageName: string,
): string[][] {
  const rows: string[][] = [];
  for (const r of records) {
    rows.push([
      r.title,                                  // title
      stageName,                                // stage
      r.status,                                 // status
      r.value,                                  // value
      r.currency,                               // currency
      r.sourceField,                            // source
      r.description,                            // description
      "",                                       // owner
      r.name,                                   // contact_name
      r.firstName,                              // contact_first_name
      r.lastName,                               // contact_last_name
      r.email,                                  // contact_email
      r.phone,                                  // contact_phone
      r.organizationName,                       // organization_name
      r.tags.join("; "),                        // tags
      r.externalId,                             // custom:external_id
      r.source,                                 // custom:source_system
      r.lastServiceDate,                        // custom:last_service_date
    ]);
  }
  return rows;
}

function run() {
  const cfg = parseArgs();

  console.log("=== Scalyns CRM Import Normalizer ===");
  console.log(`Active cutoff: ${cfg.activeDays} days`);
  console.log(`Krayin data:  ${cfg.krayinDir}`);
  console.log(`Jobber CSV:   ${cfg.jobberCsv}`);
  console.log(`Output dir:   ${cfg.outputDir}`);
  if (cfg.activeClientsFile) console.log(`Active list:  ${cfg.activeClientsFile}`);
  console.log("");

  // Step 1: Load
  console.log("[1/5] Loading data...");
  const krayinRecords = loadKrayinData(cfg.krayinDir);
  const jobberRecords = loadJobberData(cfg.jobberCsv);
  const activeClientRows = loadActiveClientNames(cfg.activeClientsFile);
  const activeNames = uniqueNormalizedNames(activeClientRows);
  if (activeNames.length) console.log(`  Active client unique names: ${activeNames.length}`);
  const allRaw = [...krayinRecords, ...jobberRecords];
  console.log(`  Total raw records: ${allRaw.length}`);
  console.log("");

  // Step 2: Normalize
  console.log("[2/5] Normalizing records...");
  const normalized = normalizeRecords(allRaw);
  console.log("");

  // Step 3: Deduplicate
  console.log("[3/5] Deduplicating...");
  const { records: unique, duplicates } = deduplicate(normalized, activeNames);
  console.log("");

  // Step 4: Classify
  console.log("[4/5] Classifying into pipelines...");
  const { followUp, reEngagement } = classify(unique, cfg.activeDays, activeNames);
  const activeMatches = activeClientMatchReport(activeNames, followUp);
  if (activeNames.length) {
    console.log(`  Active list matched: ${activeMatches.matched.length}/${activeNames.length}`);
    if (activeMatches.unmatched.length) console.log(`  Active list unmatched: ${activeMatches.unmatched.join(", ")}`);
  }
  console.log("");

  // Step 5: Generate output
  console.log("[5/5] Generating output files...");
  mkdirSync(cfg.outputDir, { recursive: true });

  const headers = [
    "title", "stage", "status", "value", "currency", "source", "description",
    "owner", "contact_name", "contact_first_name", "contact_last_name",
    "contact_email", "contact_phone", "organization_name", "tags",
    "custom:external_id", "custom:source_system", "custom:last_service_date",
  ];

  const fuRows = generateOutput(followUp, "Follow Up", "New");
  writeCSV(join(cfg.outputDir, "follow-up-import.csv"), headers, fuRows);
  console.log(`  → follow-up-import.csv (${fuRows.length} rows)`);

  const reRows = generateOutput(reEngagement, "Re-engagement", "New");
  writeCSV(join(cfg.outputDir, "re-engagement-import.csv"), headers, reRows);
  console.log(`  → re-engagement-import.csv (${reRows.length} rows)`);

  // Duplicate report
  const dupHeaders = ["external_id", "source", "name", "email", "phone", "organization", "reason"];
  const dupRows = duplicates.map((d) => [
    d.externalId, d.source, d.name, d.email, d.phone, d.organizationName, "matched existing record",
  ]);
  writeCSV(join(cfg.outputDir, "duplicate-report.csv"), dupHeaders, dupRows);
  console.log(`  → duplicate-report.csv (${dupRows.length} rows)`);

  if (activeClientRows.length) {
    const activeReportRows = generateActiveClientReport(activeClientRows, followUp);
    writeCSV(join(cfg.outputDir, "active-client-match-report.csv"), ["active_client_name", "normalized_name", "matched_records", "matched_names"], activeReportRows);
    console.log(`  → active-client-match-report.csv (${activeReportRows.length} rows)`);
  }

  // JSON report
  const report = {
    timestamp: new Date().toISOString(),
    activeDays: cfg.activeDays,
    activeClients: {
      file: cfg.activeClientsFile || null,
      rows: activeClientRows.length,
      uniqueNames: activeNames.length,
      matched: activeMatches.matched.length,
      unmatched: activeMatches.unmatched,
    },
    sources: {
      krayin: krayinRecords.length,
      jobber: jobberRecords.length,
    },
    totalRaw: allRaw.length,
    uniqueAfterDedup: unique.length,
    duplicatesRemoved: duplicates.length,
    classified: {
      followUp: followUp.length,
      reEngagement: reEngagement.length,
    },
    output: {
      followUpCsv: "follow-up-import.csv",
      reEngagementCsv: "re-engagement-import.csv",
      duplicateReportCsv: "duplicate-report.csv",
      activeClientMatchReportCsv: activeClientRows.length ? "active-client-match-report.csv" : null,
    },
  };
  writeFileSync(join(cfg.outputDir, "import-report.json"), JSON.stringify(report, null, 2));
  console.log(`  → import-report.json`);
  console.log("");

  console.log("=== Done ===");
  console.log(`Unique records to import: ${unique.length}`);
  console.log(`  Follow Up pipeline:      ${followUp.length}`);
  console.log(`  Re-engagement pipeline:  ${reEngagement.length}`);
  console.log(`Duplicates removed:        ${duplicates.length}`);
}

run();
