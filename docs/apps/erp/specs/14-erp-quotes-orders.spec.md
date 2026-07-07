# ERP Quotes And Orders Spec

## Overview

Quotes and orders connect sales intent to operational fulfillment and billing.

Quotes represent commercial proposals.

Orders represent confirmed work/sales to fulfill.

---

## Quote Statuses

- `draft`
- `sent`
- `accepted`
- `rejected`
- `expired`
- `canceled`

Rules:

- draft quotes are editable
- sent quotes are editable with audit trail
- accepted quotes can be converted to order
- rejected, expired and canceled quotes are closed
- hard delete only allowed for draft quotes without dependencies

---

## Order Statuses

- `draft`
- `confirmed`
- `in_progress`
- `fulfilled`
- `partially_invoiced`
- `invoiced`
- `canceled`

Rules:

- confirmed orders can affect inventory depending on settings
- fulfilled orders can be invoiced
- canceled orders should not be hard deleted
- line item snapshots are immutable after invoice generation unless reopened by permission

---

## Line Items

Common fields:

- `item_id` optional
- `type` product/service/custom
- `name`
- `description`
- `quantity`
- `unit_price`
- `discount_amount`
- `discount_percent`
- `subtotal`
- `total`

Line items must store snapshots of item name, SKU and pricing.

---

## CRM Source

Quotes and orders may include:

- `source_lead_id`
- `source_pipeline_id`
- `source_contact_id`
- `source_organization_id`

These fields are optional and used for CRM handoff.

---

## Endpoints

```txt
GET    /erp/quotes
POST   /erp/quotes
GET    /erp/quotes/:id
PATCH  /erp/quotes/:id
DELETE /erp/quotes/:id
POST   /erp/quotes/:id/send
POST   /erp/quotes/:id/accept
POST   /erp/quotes/:id/reject
POST   /erp/quotes/:id/cancel
POST   /erp/quotes/:id/convert-to-order

GET    /erp/orders
POST   /erp/orders
GET    /erp/orders/:id
PATCH  /erp/orders/:id
DELETE /erp/orders/:id
POST   /erp/orders/:id/confirm
POST   /erp/orders/:id/fulfill
POST   /erp/orders/:id/cancel
POST   /erp/orders/:id/create-invoice
```

---

## UI Requirements

- quote and order lists with status filters
- document detail with line item editor
- totals panel
- customer selector
- item selector
- convert actions
- responsive document editor

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.quotes` | Quotes | Orçamentos |
| `erp.orders` | Orders | Pedidos |
| `erp.line_items` | Line items | Itens |
| `erp.accept_quote` | Accept quote | Aprovar orçamento |
| `erp.convert_to_order` | Convert to order | Converter em pedido |
