# Dashboard Reporting Plan

## Phase 1 - In-app exports - implemented (legacy)

The original implementation exported the widgets already loaded by `GET /dashboard` as CSV/HTML/XLSX.

- Complete dashboard CSV/HTML and server-side XLSX with metadata and one section per widget.
- Individual widget CSV exports from the dashboard UI. These were removed in the current redesign
  (a number-only widget does not justify a CSV); CSV now remains a detailed-data option where it makes sense.

## Phase 2 - Backend report endpoints - implemented (legacy)

`GET /dashboard/report.csv|.html|.xlsx` remain available for compatibility and use the dashboard payload.

## Phase 3 - Structured reports - implemented

Structured report models are generated server-side from the analytics engine with a single snapshot:

- Templates: executive summary, sales and conversion, origins and acquisition, team performance,
  operations and productivity, marketing.
- `GET /dashboard/reports/:template/preview` returns the report model for the UI preview.
- `GET /dashboard/reports/:template/pdf` renders a presentation-ready PDF (KPIs, charts, tables,
  metric definitions, page numbers).
- `GET /dashboard/reports/:template/xlsx` renders a workbook with Summary, one sheet per section and a
  Definitions sheet, keeping numbers as numbers.
- Reports use the same filters and access scope as the dashboard; marketing sections require marketing
  permissions.

## Phase 4 - Personalization - implemented

- Multiple dashboards per workspace: shared (workspace) and personal, with their own widgets.
- Dashboard templates (sales, operations, minimal) seed widgets on creation.
- Edit mode with widget add/edit/remove, resize and drag-to-reorder; layout and filters are persisted.
- Default workspace dashboard can be changed by users with `analytics.edit_dashboard`.
- Insights endpoint (`GET /dashboard/insights`) surfaces verifiable attention points (stale leads, overdue
  activities, win-rate changes, top lost reason, low-conversion source).

## Phase 5 - Scheduled reports

Automate report delivery for SaaS customers.

- Saved report definitions per workspace.
- Weekly/monthly schedules.
- Email delivery with attachments or signed download links.
- Audit trail for generated reports.

## Metric semantics

- Created metrics (new leads, activities completed) use creation/completion dates.
- Won/lost and win rate use the closing date.
- Open pipeline and overdue activities are current stock, not period-scoped.
- Monetary values are grouped by currency and never summed across currencies.
- Revenue means commercial value of won deals, not invoiced or received money.

## Notes

- PDF is generated with pdfkit on the server; Excel uses the existing ExcelJS dependency.
- CSV remains the safest baseline for interoperability with Excel, Google Sheets and BI tools.
- HTML remains available for quick printing from the legacy endpoint.
