# ERP MVP Scope

## Overview

ERP V1 deve ser maduro o suficiente para atender empresas de serviços e comércio, mas focado o suficiente para ser construído com segurança.

O escopo V1 cobre operação comercial pós-venda, estoque básico e financeiro operacional. Fiscalidade profunda e contabilidade completa ficam fora do escopo inicial.

---

## Personas

### Owner / Admin

Quer acompanhar receita, despesas, estoque, cobranças vencidas e operação geral.

### Sales / Account Manager

Quer transformar relacionamento do CRM em orçamento, pedido ou cobrança.

### Operations Manager

Quer acompanhar pedidos, produtos, serviços e disponibilidade de estoque.

### Finance User

Quer criar cobranças, registrar pagamentos, controlar despesas e contas a pagar.

### Inventory User

Quer controlar entradas, saídas, ajustes e disponibilidade de produtos.

---

## V1 Modules

| Module | Included in V1 |
|---|---|
| Dashboard | Yes |
| Customers | Yes |
| Vendors | Yes |
| Products & Services | Yes |
| Inventory | Yes |
| Quotes | Yes |
| Orders | Yes |
| Invoices / Cobranças | Yes |
| Payments | Yes |
| Expenses / Payables | Yes |
| Reports | Yes |
| Settings | Yes |

---

## Core Flows

### Customer Flow

```txt
CRM organization/contact
  -> ERP customer
  -> quote/order/invoice
  -> payment history
```

### Commerce Flow

```txt
Product
  -> inventory quantity
  -> quote/order line
  -> stock reservation or stock movement
  -> invoice/cobrança
  -> payment
```

### Service Flow

```txt
Service item
  -> quote/order line
  -> invoice/cobrança
  -> payment
```

### Expense Flow

```txt
Vendor
  -> expense or bill
  -> due date
  -> payment status
  -> reports
```

---

## In Scope

- app independente `apps/erp-web`
- app key `erp`
- app launcher support
- permissões `erp.*`
- customers and vendors
- products and services
- inventory locations and movements
- quotes with line items
- orders with line items
- invoices/cobranças with line items
- payment records
- partial payments
- expenses and payables
- CSV import/export for core records
- dashboard and reports
- audit logs for financial and inventory changes
- English and Portuguese labels
- responsive desktop/mobile UX

---

## Out Of Scope For V1

- NF-e/NFS-e emissão fiscal completa
- cálculo fiscal avançado por município/estado/país
- SPED, contabilidade formal e livros fiscais
- folha de pagamento
- conciliação bancária automática
- boletos/pix/cartão com gateway real
- assinatura recorrente avançada
- MRP avançado
- multi-warehouse avançado
- picking/packing/shipping avançado
- e-commerce storefront
- POS/caixa

---

## Localization

ERP V1 deve suportar:

- `en`
- `pt-BR`

Naming específico:

| English | Portuguese |
|---|---|
| Invoices | Cobranças |
| Customers | Clientes |
| Vendors | Fornecedores |
| Products & Services | Produtos e Serviços |
| Inventory | Estoque |
| Quotes | Orçamentos |
| Orders | Pedidos |
| Payments | Pagamentos |
| Expenses | Despesas |

---

## Responsiveness

ERP V1 deve funcionar em:

- desktop grande
- notebooks com largura comum de 1366px a 1600px
- tablets
- mobile

Regras:

- tabelas grandes devem virar cards ou ter overflow controlado no mobile
- filtros devem quebrar em múltiplas linhas
- cards não podem cortar conteúdo essencial
- ações principais devem ser acessíveis em telas pequenas
- modais grandes devem usar até 90% da tela e scroll interno

---

## MVP Success Checklist

- criar customer manualmente
- criar customer a partir de CRM organization/contact
- criar vendor
- criar product and service
- registrar estoque inicial
- criar quote com produto e serviço
- converter quote em order
- criar invoice/cobrança a partir de order
- registrar pagamento parcial e total
- registrar expense/bill
- visualizar dashboard com revenue, receivables, payables and stock alerts
- exportar dados principais em CSV
- acessar tudo em `en` e `pt-BR`
