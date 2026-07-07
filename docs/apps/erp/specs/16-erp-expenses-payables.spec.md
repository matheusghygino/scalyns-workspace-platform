# ERP Expenses And Payables Spec

## Overview

Expenses and payables track money the workspace owes or has paid.

---

## Expense Types

- `expense`
- `bill`

An expense can be immediate.

A bill has due date and payable status.

---

## Statuses

- `draft`
- `open`
- `partially_paid`
- `paid`
- `overdue`
- `canceled`

Rules:

- paid expenses should not be hard deleted
- canceled records require reason when already open
- overdue is derived from due date and open balance

---

## Fields

Required fields:

- `workspace_id`
- `type`
- `status`
- `description`
- `amount`
- `currency`

Optional fields:

- `vendor_id`
- `category_id`
- `issue_date`
- `due_date`
- `paid_at`
- `payment_method`
- `reference_number`
- `notes`
- `attachments` future

---

## Categories

Seed examples:

- Rent
- Utilities
- Payroll
- Materials
- Software
- Marketing
- Travel
- Taxes
- Other

Portuguese labels should be translated.

---

## Endpoints

```txt
GET    /erp/expenses
POST   /erp/expenses
GET    /erp/expenses/:id
PATCH  /erp/expenses/:id
DELETE /erp/expenses/:id
POST   /erp/expenses/:id/pay
POST   /erp/expenses/:id/cancel

GET    /erp/expense-categories
POST   /erp/expense-categories
PATCH  /erp/expense-categories/:id
DELETE /erp/expense-categories/:id
```

---

## UI Requirements

- expense list with status, vendor, due date and category filters
- create expense/bill modal
- payment status badges
- overdue alerts
- payable summary cards
- responsive mobile cards

---

## i18n Labels

| Key | en | pt-BR |
|---|---|---|
| `erp.expenses` | Expenses | Despesas |
| `erp.payables` | Payables | Contas a pagar |
| `erp.vendor` | Vendor | Fornecedor |
| `erp.due_date` | Due date | Vencimento |
| `erp.mark_as_paid` | Mark as paid | Marcar como pago |
