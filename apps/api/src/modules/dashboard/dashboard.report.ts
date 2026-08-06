import ExcelJS from "exceljs";

import { escapeCsv } from "../../shared/csv.js";
import { findDataset, findMetric } from "../analytics/analytics.catalog.js";

type DashboardReportPayload = {
  filters: {
    owners?: Array<{ email?: string; id: string; name?: string }>;
    pipelines?: Array<{ id: string; name: string }>;
  };
  lastRefreshedAt?: string;
  widgets: DashboardReportWidget[];
};

type DashboardReportWidget = {
  data?: { meta?: Record<string, unknown>; rows?: Array<Record<string, unknown>> };
  datasetKey: string;
  metricKey: string;
  title: string;
};

type ReportModel = {
  generatedAt: string;
  metadata: Array<[string, string]>;
  sections: ReportSection[];
  title: string;
};

type ReportSection = {
  comparisonRows: Array<Record<string, unknown>>;
  dataset: string;
  metric: string;
  rows: Array<Record<string, unknown>>;
  title: string;
};

export function buildDashboardReportModel(
  payload: DashboardReportPayload,
  filters: Record<string, unknown>,
): ReportModel {
  const generatedAt = payload.lastRefreshedAt ?? new Date().toISOString();
  return {
    generatedAt,
    metadata: [
      ["Generated at", generatedAt],
      ["From", periodValue(filters, "from")],
      ["To", periodValue(filters, "to")],
      ["Pipeline", filterLabel(payload, "pipelines", stringFilter(filters.pipelineId))],
      ["Owner", filterLabel(payload, "owners", stringFilter(filters.ownerMembershipId))],
      ["Source", stringFilter(filters.source) || "All"],
      ["Tag", stringFilter(filters.tag) || "All"],
      ["Compare period", filters.comparePeriod === true ? "Yes" : "No"],
    ],
    sections: payload.widgets.map((widget) => ({
      comparisonRows: comparisonRowsFor(widget),
      dataset: datasetLabel(widget.datasetKey),
      metric: metricLabel(widget),
      rows: widget.data?.rows ?? [],
      title: widget.title,
    })),
    title: "Dashboard report",
  };
}

export function buildDashboardReportCsv(payload: DashboardReportPayload, filters: Record<string, unknown>) {
  const model = buildDashboardReportModel(payload, filters);
  const lines = toCsv([["Report", model.title], ...model.metadata, []]).split("\n");

  for (const section of model.sections) {
    lines.push(toCsv([["Widget", section.title]]));
    lines.push(toCsv([["Dataset", section.dataset, "Metric", section.metric]]));
    lines.push(tableCsv(section.rows));
    if (section.comparisonRows.length > 0) {
      lines.push(toCsv([["Previous period"]]));
      lines.push(tableCsv(section.comparisonRows));
    }
    lines.push("");
  }

  return `\uFEFF${lines.join("\n")}`;
}

export function buildDashboardReportHtml(payload: DashboardReportPayload, filters: Record<string, unknown>) {
  const model = buildDashboardReportModel(payload, filters);
  const sections = model.sections.map((section) => {
    return `<section><h2>${htmlEscape(section.title)}</h2><p class="muted">${htmlEscape(section.dataset)} · ${htmlEscape(section.metric)}</p>${tableHtml(section.rows)}${section.comparisonRows.length ? `<h3>Previous period</h3>${tableHtml(section.comparisonRows)}` : ""}</section>`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${htmlEscape(model.title)}</title><style>body{font-family:Inter,Arial,sans-serif;margin:32px;color:#0f172a}header{border-bottom:1px solid #e2e8f0;margin-bottom:24px;padding-bottom:16px}h1{margin:0 0 8px;font-size:28px}h2{font-size:18px;margin:0 0 4px}h3{font-size:14px;margin:16px 0 8px}section{break-inside:avoid;margin:0 0 28px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #e2e8f0;padding:8px;text-align:left}th{background:#f8fafc}.muted{color:#64748b;font-size:13px}.meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 24px;font-size:13px}@media print{body{margin:18mm}}</style></head><body><header><h1>${htmlEscape(model.title)}</h1><p class="muted">Scalyns CRM Analytics</p><div class="meta">${model.metadata.map(([label, value]) => `<div><strong>${htmlEscape(label)}</strong>: ${htmlEscape(value)}</div>`).join("")}</div></header>${sections.join("\n")}</body></html>`;
}

export async function buildDashboardReportXlsx(
  payload: DashboardReportPayload,
  filters: Record<string, unknown>,
): Promise<Buffer> {
  const model = buildDashboardReportModel(payload, filters);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Scalyns";
  workbook.created = new Date(model.generatedAt);

  const summary = workbook.addWorksheet("Summary");
  summary.addRow([model.title]);
  summary.getCell("A1").font = { bold: true, size: 16 };
  summary.addRow([]);
  for (const [label, value] of model.metadata) summary.addRow([label, value]);
  summary.getColumn(1).width = 22;
  summary.getColumn(2).width = 36;
  summary.eachRow((row, rowNumber) => {
    if (rowNumber >= 3) row.getCell(1).font = { bold: true };
  });

  const usedNames = new Set<string>(["Summary"]);
  for (const section of model.sections) {
    const worksheet = workbook.addWorksheet(uniqueSheetName(section.title, usedNames));
    worksheet.addRow([section.title]);
    worksheet.getCell("A1").font = { bold: true, size: 14 };
    worksheet.addRow(["Dataset", section.dataset]);
    worksheet.addRow(["Metric", section.metric]);
    worksheet.addRow([]);
    addTable(worksheet, section.rows);
    if (section.comparisonRows.length > 0) {
      worksheet.addRow([]);
      const titleRow = worksheet.addRow(["Previous period"]);
      titleRow.getCell(1).font = { bold: true };
      addTable(worksheet, section.comparisonRows);
    }
    autoFitColumns(worksheet);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function addTable(worksheet: ExcelJS.Worksheet, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) {
    worksheet.addRow(["No data for this widget and filter set."]);
    return;
  }
  const headers = Object.keys(rows[0]!);
  const headerRow = worksheet.addRow(headers);
  headerRow.font = { bold: true };
  for (const row of rows) worksheet.addRow(headers.map((header) => excelValue(row[header])));
}

function autoFitColumns(worksheet: ExcelJS.Worksheet) {
  worksheet.columns.forEach((column) => {
    let maxLength = 10;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const value = cell.value;
      const text = typeof value === "object" && value && "text" in value ? String(value.text) : String(value ?? "");
      maxLength = Math.max(maxLength, Math.min(text.length + 2, 48));
    });
    column.width = maxLength;
  });
}

function tableCsv(rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return escapeCsv("No data for this widget and filter set.");
  const headers = Object.keys(rows[0]!);
  return toCsv([headers, ...rows.map((row) => headers.map((header) => row[header]))]);
}

function tableHtml(rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return `<p class="muted">No data for this widget and filter set.</p>`;
  const headers = Object.keys(rows[0]!);
  return `<table><thead><tr>${headers.map((header) => `<th>${htmlEscape(header)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${headers.map((header) => `<td>${htmlEscape(row[header])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function comparisonRowsFor(widget: DashboardReportWidget) {
  const comparison = widget.data?.meta?.comparison;
  if (!comparison || typeof comparison !== "object" || !("rows" in comparison)) return [];
  const rows = (comparison as { rows?: unknown }).rows;
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function toCsv(rows: unknown[][]) {
  return rows.map((row) => row.map(escapeCsv).join(",")).join("\n");
}

function metricLabel(widget: DashboardReportWidget) {
  return findMetric(widget.datasetKey, widget.metricKey)?.label ?? widget.metricKey;
}

function datasetLabel(datasetKey: string) {
  return findDataset(datasetKey)?.label ?? datasetKey;
}

function filterLabel(payload: DashboardReportPayload, key: "owners" | "pipelines", value: string) {
  if (!value) return "All";
  if (key === "pipelines") return payload.filters.pipelines?.find((item) => item.id === value)?.name ?? value;
  const owner = payload.filters.owners?.find((item) => item.id === value);
  return owner?.name || owner?.email || value;
}

function periodValue(filters: Record<string, unknown>, key: "from" | "to") {
  const period = filters.period;
  if (!period || typeof period !== "object" || !(key in period)) return "";
  return stringFilter((period as Record<string, unknown>)[key]);
}

function stringFilter(value: unknown) {
  return typeof value === "string" ? value : "";
}

function excelValue(value: unknown) {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "string") return value;
  return JSON.stringify(value);
}

function uniqueSheetName(value: string, usedNames: Set<string>) {
  const base = sanitizeSheetName(value) || "Widget";
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    const suffixText = ` ${suffix}`;
    candidate = `${base.slice(0, 31 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

function sanitizeSheetName(value: string) {
  return value.replace(/[\\/*?:[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31);
}

function htmlEscape(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
