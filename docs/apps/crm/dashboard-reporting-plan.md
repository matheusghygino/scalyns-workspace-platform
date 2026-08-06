# Dashboard Reporting Plan

## Phase 1 - In-app exports - implemented

Implemented first because it reused the data already loaded by `GET /dashboard` and did not add backend load.

- Export a complete dashboard CSV with metadata and one section per widget.
- Export a complete HTML report with printable tables for every widget.
- Respect the filters currently applied in the dashboard UI.
- Keep individual widget CSV export available.

## Phase 2 - Backend report endpoints - implemented

Added reproducible server-side exports for larger tenants and automation.

- `GET /dashboard/report.csv` using the same filters accepted by `GET /dashboard`.
- `GET /dashboard/report.html` for server-rendered printable reports.
- Reuse `getDashboard(...)` to keep widget data consistent with the UI.
- Include generated time, filters, widget data, and previous-period comparison rows when enabled.
- The dashboard UI now downloads the complete CSV and HTML report from these backend endpoints.

## Phase 3 - Native XLSX - implemented / PDF pending

Add richer downloadable formats on top of the server report generator.

- `GET /dashboard/report.xlsx` returns an Excel workbook generated server-side.
- XLSX includes a `Summary` sheet with metadata and one sheet per widget.
- Widget sheets include the main rows and previous-period rows when comparison is enabled.
- PDF generated from the HTML report template remains pending.
- Optional chart snapshots once chart rendering can be made deterministic server-side.

## Phase 4 - Scheduled reports

Automate report delivery for SaaS customers.

- Saved report definitions per workspace.
- Weekly/monthly schedules.
- Email delivery with attachments or signed download links.
- Audit trail for generated reports.

## Notes

- CSV remains the safest baseline for interoperability with Excel, Google Sheets, and BI tools.
- HTML gives a practical advanced report immediately because users can open it in the browser and print or save as PDF.
- XLSX/PDF should be server-side before customer-facing scheduling to avoid browser-only behavior and inconsistent generated files.
