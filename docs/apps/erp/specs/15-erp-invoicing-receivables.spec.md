# ERP Invoicing And Receivables Spec

## Overview

Invoices are operational billing documents. In Portuguese UI, use `Cobranças`.

ERP V1 does not perform official fiscal invoice issuance.

---

## Naming

| English | Portuguese |
|---|---|
| Invoices | Cobranças |
| Invoice | Cobrança |
| Receivables | Contas a receber |

---

## Invoice Statuses

- `draft`
- `issued`
- `partially_paid`
- `paid`
- `overdue`
- `void`

Rules:

- draft invoices are editable
- issued invoices should not be hard deleted
- issued invoices can be voided with reason
- partially paid invoices track remaining balance
- paid invoices are closed
- overdue is derived from due date and open balance

---

## Invoice Fields

Required fields:

- `workspace_id`
- `customer_id`
- `status`
- `issue_date`
- `due_date`
- `currency`

Optional fields:

- `order_id`
- `quote_id`
- `source_lead_id`
- `billing_name`
- `billing_email`
- `billing_address`
- `notes`
- `terms`
- `void_reason`

Amounts:

- `subtotal`
- `discount_total`
- `tax_total` future-ready, optional V1
- `total`
- `amount_paid`
- `balance_due`

---

## Payments

Payment statuses:

- `recorded`
- `void`
- `refunded`

Payment methods:

- `cash`
- `bank_transfer`
- `credit_card`
- `debit_card`
- `check`
- `pix`
- `other`

V1 records payments manually. Payment gateway integration is future scope.

---

## Endpoints

```txt
GET    /erp/invoices
POST   /erp/invoices
GET    /erp/invoices/:id
PATCH  /erp/invoices/:id
DELETE /erp/invoices/:id
POST   /erp/invoices/:id/issue
POST   /erp/invoices/:id/void
POST   /erp/invoices/:id/payments

GET    /erp/payments
GET    /erp/payments/:id
POST   /erp/payments/:id/void
```

---

## UI Requirements

- invoice/cobrança list with status, due date and customer filters
- document detail with totals and payment history
- record payment modal
- void modal with required reason
- overdue badges
- mobile-friendly invoice cards

---

## Audit Requirements

Audit required for:

- invoice created
- invoice issued
- invoice updated after issue
- invoice voided
- payment recorded
- payment voided/refunded

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.invoices` | Invoices | Cobranças |
| `erp.invoice` | Invoice | Cobrança |
| `erp.receivables` | Receivables | Contas a receber |
| `erp.issue_invoice` | Issue invoice | Emitir cobrança |
| `erp.void_invoice` | Void invoice | Anular cobrança |
