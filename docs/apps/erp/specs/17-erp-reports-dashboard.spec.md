# ERP Reports And Dashboard Spec

## Overview

ERP Dashboard and Reports provide operational and financial visibility.

ERP analytics should integrate with the existing semantic analytics layer where possible.

---

## Dashboard Widgets V1

Required widgets:

- total revenue
- open receivables
- overdue receivables
- open payables
- overdue payables
- expenses this period
- inventory value
- low stock count
- quotes by status
- orders by status

---

## Reports V1

Reports:

- revenue by period
- receivables aging
- payables aging
- expenses by category
- sales by customer
- sales by product/service
- inventory balance
- inventory movements
- quote acceptance rate

---

## Filters

Common filters:

- period from/to
- customer
- vendor
- status
- owner
- product/service
- category
- location

---

## Datasets

Suggested semantic datasets:

- `erp_revenue_overview`
- `erp_receivables`
- `erp_payables`
- `erp_expenses`
- `erp_inventory`
- `erp_sales_documents`
- `erp_customer_performance`
- `erp_product_performance`

---

## Metrics

Suggested metrics:

- `erp_total_revenue`
- `erp_open_receivables`
- `erp_overdue_receivables`
- `erp_open_payables`
- `erp_overdue_payables`
- `erp_total_expenses`
- `erp_net_cash_position`
- `erp_inventory_value`
- `erp_low_stock_items`
- `erp_quote_acceptance_rate`
- `erp_average_invoice_value`

---

## UI Requirements

- responsive dashboard grid
- no card content overflow on 1366px to 1600px notebooks
- mobile cards stack vertically
- reports support CSV export
- drilldown navigates to existing ERP lists when possible
- labels translated in `en` and `pt-BR`

---

## Permissions

- `erp.view_financial_reports` required for financial metrics
- inventory reports require `erp.manage_inventory` or workspace ERP view permission based on role
- sensitive financial values should not be visible to users without permission
