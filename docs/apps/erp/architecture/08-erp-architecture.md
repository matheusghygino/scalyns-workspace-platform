# ERP Architecture

## Overview

The ERP is the second independent app in Scalyns Workspace Platform.

It shares Workspace Core with CRM but owns its operational, inventory and financial domains.

---

## Application Layers

```txt
Platform Portal (apps/platform-web)
  -> app launcher
  -> opens ERP

ERP App (apps/erp-web)
  -> ERP layout
  -> ERP pages
  -> responsive and bilingual UI

API (apps/api)
  -> /erp/... routes
  -> validators/services/repositories
  -> RBAC and workspace isolation

Database (packages/db)
  -> erp_* tables with workspace_id
```

---

## Frontend

Expected app:

```txt
apps/erp-web
  src/app.tsx
  src/main.tsx
  src/pages/dashboard-page.tsx
  src/pages/customers-page.tsx
  src/pages/vendors-page.tsx
  src/pages/items-page.tsx
  src/pages/inventory-page.tsx
  src/pages/quotes-page.tsx
  src/pages/orders-page.tsx
  src/pages/invoices-page.tsx
  src/pages/payments-page.tsx
  src/pages/expenses-page.tsx
  src/pages/reports-page.tsx
  src/pages/settings-page.tsx
```

The ERP app should initially follow the CRM layout pattern:

- app-specific sidebar
- app topbar
- content area with responsive pages
- query-string or simple router pattern consistent with current CRM until router abstraction exists
- shared `@scalyns/sdk` for API, workspace and i18n helpers

---

## Backend

Recommended module structure:

```txt
apps/api/src/modules/erp/
  customers.routes.ts
  customers.service.ts
  customers.repository.ts
  customers.validators.ts
  vendors.*
  items.*
  inventory.*
  quotes.*
  orders.*
  invoices.*
  payments.*
  expenses.*
  reports.*
  settings.*
```

Routes must be registered in `apps/api/src/server.ts`.

All mutations require CSRF and permissions.

---

## Database

ERP tables should use prefix `erp_`.

Suggested groups:

- `erp_customers`
- `erp_vendors`
- `erp_items`
- `erp_item_categories`
- `erp_units`
- `erp_inventory_locations`
- `erp_inventory_movements`
- `erp_quotes`
- `erp_quote_lines`
- `erp_orders`
- `erp_order_lines`
- `erp_invoices`
- `erp_invoice_lines`
- `erp_payments`
- `erp_expenses`
- `erp_expense_categories`
- `erp_settings`
- `erp_number_sequences`

Every tenant-bound table must include `workspace_id`.

---

## Cross-App References

ERP may reference CRM entities by nullable IDs:

- `crm_contact_id`
- `crm_organization_id`
- `source_lead_id`
- `source_pipeline_id`

These are links, not ownership transfer.

CRM remains source of truth for leads and pipeline.

ERP remains source of truth for customers, vendors, items, inventory and financial documents.

---

## Financial Integrity

ERP documents have stronger integrity rules than CRM records.

Rules:

- draft records can be edited freely
- issued/confirmed records require audit
- invoices/cobranças should be voided, not deleted
- payments should be voided/refunded, not deleted
- inventory corrections should use reversal or adjustment movements
- line items should store snapshots of item/customer data

---

## Analytics Integration

ERP should integrate with the semantic analytics layer through ERP datasets.

Initial datasets:

- `erp_revenue_overview`
- `erp_receivables`
- `erp_payables`
- `erp_inventory`
- `erp_sales_documents`

The dashboard should not query raw tables from the frontend.

---

## Localization

ERP must use `@scalyns/sdk/src/i18n.ts` or an equivalent shared i18n mechanism.

Required locales:

- `en`
- `pt-BR`

Portuguese naming decision:

- `Invoices` -> `Cobranças`

---

## Responsiveness

ERP must support:

- mobile-first daily operations
- desktop-first configuration
- notebook widths around 1366px to 1600px without cards cutting information
- large modals around 90% of screen when needed

---

## Related Documents

- [ERP Product Vision](../product/08-erp-product-vision.md)
- [ERP MVP Scope](../product/09-erp-mvp-scope.md)
- [ERP Core Spec](../specs/10-erp-core.spec.md)
- [Cross-App Data Sharing](../../../architecture/09-cross-app-data-sharing.md)
