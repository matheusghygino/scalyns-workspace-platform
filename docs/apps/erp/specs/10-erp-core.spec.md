# ERP Core Spec

## Overview

ERP Core define app, navegação, permissões, padrões de dados, i18n, responsividade e regras financeiras globais para o Scalyns ERP.

---

## App Definition

| Item | Value |
|---|---|
| App key | `erp` |
| Frontend | `apps/erp-web` |
| API namespace | `/erp/...` |
| Permissions namespace | `erp.*` |
| Default languages | `en`, `pt-BR` |
| Default currency V1 | BRL unless workspace settings define another |

---

## Navigation V1

```txt
ERP
  Dashboard
  Customers
  Vendors
  Products & Services
  Inventory
  Quotes
  Orders
  Invoices
  Payments
  Expenses
  Reports
  Settings
```

Portuguese labels:

```txt
ERP
  Painel
  Clientes
  Fornecedores
  Produtos e Serviços
  Estoque
  Orçamentos
  Pedidos
  Cobranças
  Pagamentos
  Despesas
  Relatórios
  Configurações
```

---

## Global Requirements

- ERP is a separate app, not a CRM sidebar page.
- ERP uses the same session cookie and `x-workspace-id` model.
- Every tenant-bound table must include `workspace_id`.
- Backend enforces permissions; frontend only hides or improves UX.
- All user-facing labels must use i18n.
- UI must support desktop, notebook, tablet and mobile.
- Destructive financial actions must prefer cancel/void over delete after business documents are issued.
- Audit logs are required for issued invoices, payments, inventory movements and settings changes.

---

## Permission Model

Initial permissions:

| Permission | Purpose |
|---|---|
| `erp.view.self` | View own ERP records where ownership applies |
| `erp.view.team` | View team ERP records where ownership applies |
| `erp.view.workspace` | View workspace ERP records |
| `erp.manage_customers` | Create/update customers |
| `erp.manage_vendors` | Create/update vendors |
| `erp.manage_items` | Create/update products and services |
| `erp.manage_inventory` | Manage inventory locations and movements |
| `erp.create_quote` | Create quotes |
| `erp.edit_quote` | Edit draft/sent quotes |
| `erp.approve_quote` | Accept/approve quotes |
| `erp.create_order` | Create orders |
| `erp.edit_order` | Edit orders while mutable |
| `erp.create_invoice` | Create invoices/cobranças |
| `erp.issue_invoice` | Issue invoices/cobranças |
| `erp.void_invoice` | Void issued invoices/cobranças |
| `erp.record_payment` | Record payments |
| `erp.manage_expenses` | Create/update expenses and payables |
| `erp.view_financial_reports` | View financial reports |
| `erp.manage_settings` | Manage ERP settings |

---

## Role Defaults

| Role | ERP Access |
|---|---|
| Owner | All ERP permissions |
| Admin | All ERP permissions except future platform billing if separated |
| Manager | Workspace view, customers, items, quotes, orders, invoices, payments, reports |
| Member | Limited create/update based on assigned workflows |
| Viewer | Read-only based on visibility scope |

---

## Record Numbering

ERP must support configurable sequential numbers for:

- quotes
- orders
- invoices/cobranças
- payments receipts if needed
- inventory movements if needed

Example:

```txt
QUOTE-000001
ORDER-000001
INV-000001
```

Numbers must be unique per workspace and document type.

---

## Audit Requirements

Audit events required:

- customer created/updated/deleted
- vendor created/updated/deleted
- item created/updated/deleted
- inventory movement created/reversed
- quote sent/accepted/rejected/canceled
- order confirmed/canceled/fulfilled
- invoice issued/voided/paid/partially_paid/overdue
- payment recorded/refunded/voided
- expense created/approved/paid/canceled
- ERP settings changed

---

## API Conventions

Expected backend module layout:

```txt
apps/api/src/modules/erp/
  erp-core.validators.ts
  erp-core.routes.ts
  customers.*
  vendors.*
  items.*
  inventory.*
  quotes.*
  orders.*
  invoices.*
  payments.*
  expenses.*
  reports.*
```

Endpoints should use `/erp/...` to avoid collisions with CRM resources.

---

## UI Conventions

- Follow CRM visual pattern initially.
- Use cards for dashboards.
- Use tables on desktop and responsive card/list layouts on mobile.
- Large forms should use centered modals or dedicated create/edit screens.
- Financial totals must be visually clear and not truncated.
- Empty states should explain next action.

---

## Fiscal Boundary V1

ERP V1 supports invoices/cobranças as operational billing documents.

ERP V1 does not issue official tax invoices or perform deep tax compliance.

Fields may be future-ready for tax IDs and tax labels, but fiscal emission is out of scope.
