# ERP CRM Integration

## Overview

CRM e ERP são apps independentes que compartilham Workspace Core e podem vincular dados por APIs controladas.

O CRM não vira ERP. O ERP não vira CRM.

---

## Domain Ownership

| Domain | Owner App |
|---|---|
| Leads | CRM |
| Pipeline | CRM |
| Sales activities | CRM |
| Contacts and organizations | CRM / shared customer context |
| Customers | ERP |
| Vendors | ERP |
| Products and services | ERP |
| Inventory | ERP |
| Quotes | ERP |
| Orders | ERP |
| Invoices / Cobranças | ERP |
| Payments | ERP |
| Expenses | ERP |

---

## CRM To ERP Handoff

Leads continuam sendo trabalhados no CRM.

Quando um lead chega a um estágio avançado ou é ganho, o usuário pode iniciar uma ação de ERP.

Possíveis ações:

- create ERP customer from contact/organization
- create quote for customer
- create order for customer
- create invoice/cobrança for customer

Na V1, o usuário deve escolher a ação explicitamente. Não converter automaticamente todo lead ganho em cobrança.

---

## Why Explicit Action

Nem todo lead ganho deve virar invoice imediatamente.

Exemplos:

- serviço precisa de orçamento antes
- venda precisa de pedido antes
- cliente já existe no ERP
- fechamento pode exigir contrato manual
- produto pode depender de estoque

Por isso, o fluxo recomendado é:

```txt
Lead won
  -> show ERP handoff actions
  -> user chooses customer / quote / order / invoice
```

---

## Customer Boundary

ERP customers devem ser entidades próprias.

Eles podem vincular:

- `crm_organization_id`
- `crm_contact_id`

Mas não devem depender exclusivamente da estrutura flexível do CRM.

Motivos:

- dados financeiros precisam ser mais rígidos
- billing name pode diferir de organization name
- tax ID e billing address podem ser obrigatórios futuramente
- uma mesma organization pode ser customer e vendor
- ERP precisa de histórico e auditoria mais forte

---

## Shared Context

ERP deve exibir links de volta ao CRM:

- customer -> CRM organization/contact
- invoice -> originating lead/quote/order quando existir
- quote/order -> CRM lead quando foi criado por handoff

CRM deve exibir contexto ERP básico:

- customer exists
- open quotes
- open invoices/cobranças
- overdue invoices/cobranças
- last payment date

---

## Permissions

Usuários precisam ter permissão no app correspondente.

Exemplos:

- usuário com CRM mas sem ERP pode ver lead, mas não criar invoice
- usuário com ERP mas sem CRM pode gerenciar cobranças, mas não acessar pipeline
- cross-app links devem validar permissões no backend

---

## Analytics

O BI Hub deve futuramente combinar dados CRM e ERP:

- lead source -> revenue
- quote acceptance rate
- sales cycle -> payment time
- pipeline value -> invoiced value
- won revenue -> collected revenue
- overdue receivables by owner/source/customer

---

## V1 Integration Checklist

- ERP can search CRM organizations/contacts for customer creation
- CRM lead detail can show ERP handoff action when ERP is enabled
- ERP customer can link to CRM organization/contact
- ERP quote/order/invoice can store source lead ID when created from CRM
- API validates workspace and permissions for all cross-app actions
- UI uses deep links between apps when possible
