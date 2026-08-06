import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";

import { buildDashboardReportCsv, buildDashboardReportHtml, buildDashboardReportModel, buildDashboardReportXlsx } from "./dashboard.report.js";

const payload = {
  filters: {
    owners: [{ email: "owner@example.com", id: "owner-1", name: "Owner One" }],
    pipelines: [{ id: "pipeline-1", name: "Sales Pipeline" }],
  },
  lastRefreshedAt: "2026-07-13T12:00:00.000Z",
  widgets: [
    {
      data: {
        meta: { comparison: { rows: [{ label: "Previous", value: 5 }] } },
        rows: [{ label: "Won, quoted", value: 10 }],
      },
      datasetKey: "sales_overview",
      metricKey: "won_leads",
      title: "Won leads <script>",
    },
  ],
};

const filters = {
  comparePeriod: true,
  ownerMembershipId: "owner-1",
  period: { from: "2026-07-01T00:00:00.000Z", to: "2026-07-13T23:59:59.999Z" },
  pipelineId: "pipeline-1",
};

describe("dashboard reports", () => {
  it("builds a reusable report model", () => {
    const model = buildDashboardReportModel(payload, filters);

    assert.equal(model.title, "Dashboard report");
    assert.deepEqual(model.metadata.find(([label]) => label === "Pipeline"), ["Pipeline", "Sales Pipeline"]);
    assert.equal(model.sections[0]?.title, "Won leads <script>");
    assert.equal(model.sections[0]?.dataset, "Sales overview");
    assert.equal(model.sections[0]?.metric, "Won leads");
    assert.equal(model.sections[0]?.comparisonRows.length, 1);
  });

  it("builds a complete CSV report with filters and comparison rows", () => {
    const csv = buildDashboardReportCsv(payload, filters);

    assert.ok(csv.startsWith("\uFEFF"));
    assert.match(csv, /"Pipeline","Sales Pipeline"/);
    assert.match(csv, /"Owner","Owner One"/);
    assert.match(csv, /"Compare period","Yes"/);
    assert.match(csv, /"Widget","Won leads <script>"/);
    assert.match(csv, /"Won, quoted","10"/);
    assert.match(csv, /"Previous period"/);
    assert.match(csv, /"Previous","5"/);
  });

  it("builds escaped printable HTML", () => {
    const html = buildDashboardReportHtml(payload, filters);

    assert.match(html, /<title>Dashboard report<\/title>/);
    assert.match(html, /Sales Pipeline/);
    assert.match(html, /Owner One/);
    assert.match(html, /Won leads &lt;script&gt;/);
    assert.doesNotMatch(html, /<h2>Won leads <script><\/h2>/);
    assert.match(html, /Previous period/);
  });

  it("builds a valid XLSX workbook with summary and widget sheets", async () => {
    const buffer = await buildDashboardReportXlsx(payload, filters);
    const workbook = new ExcelJS.Workbook();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    await workbook.xlsx.load(arrayBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

    assert.ok(buffer.byteLength > 0);
    assert.ok(workbook.getWorksheet("Summary"));
    const widgetSheet = workbook.worksheets.find((sheet) => sheet.name.startsWith("Won leads"));
    assert.ok(widgetSheet);
    assert.equal(workbook.getWorksheet("Summary")?.getCell("A1").value, "Dashboard report");
    assert.equal(widgetSheet.getCell("A1").value, "Won leads <script>");
    assert.equal(widgetSheet.getCell("A2").value, "Dataset");
    assert.equal(widgetSheet.getCell("B2").value, "Sales overview");
    assert.equal(widgetSheet.getCell("A5").value, "label");
    assert.equal(widgetSheet.getCell("A6").value, "Won, quoted");
    assert.equal(widgetSheet.getCell("B6").value, 10);
    assert.equal(widgetSheet.getCell("A8").value, "Previous period");
  });
});
