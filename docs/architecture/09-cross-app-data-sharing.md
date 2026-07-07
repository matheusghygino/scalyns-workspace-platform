# Cross-App Data Sharing

## Overview

Scalyns Workspace apps are independent products that share Workspace Core and can link to each other through controlled APIs.

This document defines how CRM and ERP should share context without collapsing domain boundaries.

---

## Principles

- Apps own their domains.
- Shared IDs are links, not ownership transfer.
- Backend validates workspace, membership and permissions on every cross-app access.
- Frontend deep links are convenience only, not security.
- Cross-app summaries should be explicit and permission-aware.

---

## CRM And ERP Boundary

| Data | Owner | Can Be Referenced By |
|---|---|---|
| Contacts | CRM / shared relationship layer | ERP customers/vendors |
| Organizations | CRM / shared relationship layer | ERP customers/vendors |
| Leads | CRM | ERP source fields |
| Pipelines | CRM | ERP source fields |
| Customers | ERP | CRM summaries |
| Vendors | ERP | CRM summaries if linked |
| Items | ERP | Quotes/orders/invoices |
| Inventory | ERP | Reports/alerts |
| Quotes | ERP | CRM lead context |
| Orders | ERP | CRM lead/customer context |
| Invoices / Cobranças | ERP | CRM customer summary |
| Payments | ERP | CRM customer summary |

---

## Deep Linking

Apps should support links such as:

```txt
crm-web/?page=pipeline&leadId=...
erp-web/?page=customers&customerId=...
erp-web/?page=invoices&invoiceId=...
```

Exact routing can evolve, but links should carry enough context to open records directly when possible.

---

## Cross-App Summaries

CRM can show ERP summaries when user has ERP permission:

- customer exists
- open quotes
- open orders
- open invoices/cobranças
- overdue amount
- last payment

ERP can show CRM summaries when user has CRM permission:

- linked organization/contact
- source lead
- source pipeline
- owner
- lead source

---

## API Pattern

Cross-app endpoints should be explicit.

Examples:

```txt
GET  /erp/customers/search-crm-organizations
POST /erp/customers/from-crm-organization/:organizationId
POST /erp/customers/from-crm-contact/:contactId
GET  /crm/leads/:id/erp-summary
POST /crm/leads/:id/create-erp-handoff
```

Avoid having frontend join data from multiple domains manually.

---

## Analytics

Cross-app analytics should happen in the semantic analytics layer.

Examples:

- revenue by lead source
- invoices by CRM owner
- quote acceptance by pipeline
- overdue receivables by customer segment

---

## Security

Cross-app data sharing must enforce:

- active session
- active workspace membership
- target app enabled in `workspace_apps`
- required permission in source app
- required permission in target app when mutating target data

---

## V1 Scope

Required in V1:

- ERP customer can link CRM organization/contact
- ERP quote/order/invoice can store source lead
- CRM can launch ERP handoff actions when ERP is enabled

Future:

- unified customer timeline
- cross-app activity feed
- shared search across apps
- app-level webhooks and events
