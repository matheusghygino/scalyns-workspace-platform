# ERP Settings Spec

## Overview

ERP Settings control financial, inventory and document behavior for each workspace.

---

## Settings Areas

- Company profile
- Currency
- Number sequences
- Payment terms
- Units
- Item categories
- Expense categories
- Inventory behavior
- Invoice/cobrança defaults
- Document footer/notes

---

## Company Profile

Fields:

- legal name
- display name
- tax ID optional V1
- billing email
- phone
- address
- logo future

---

## Currency

V1 default:

- BRL

Settings should allow future multi-currency but V1 can operate with a workspace default currency.

---

## Number Sequences

Configurable prefixes and counters:

- quote prefix
- order prefix
- invoice prefix
- next numbers

Rules:

- sequence uniqueness per workspace and document type
- changing prefix does not mutate existing document numbers
- changing next number requires `erp.manage_settings`

---

## Payment Terms

Examples:

- Due on receipt
- Net 7
- Net 15
- Net 30
- Custom

---

## Inventory Behavior

Settings:

- default inventory location
- allow negative stock
- automatic stock movement trigger

Automatic movement options:

- `manual_only`
- `on_order_fulfilled`
- `on_invoice_issued`

---

## Invoice Defaults

Settings:

- default payment terms
- default invoice notes
- default footer
- default due days

Portuguese UI should call invoices `Cobranças`.

---

## Endpoints

```txt
GET   /erp/settings
PATCH /erp/settings
```

Category and units endpoints are defined in item/expense specs.

---

## Audit Requirements

All ERP settings changes should write audit logs.

---

## UI Requirements

- settings sections with clear grouping
- validation errors inline
- responsive forms
- warning before changing numbering or inventory behavior
