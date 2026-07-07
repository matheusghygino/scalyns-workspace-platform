# ERP Product Vision

## Overview

O Scalyns ERP será o segundo app independente do Scalyns Workspace Platform.

O CRM cuida do relacionamento comercial: leads, contatos, pipeline, atividades, comunicação e automações comerciais. O ERP cuida da operação pós-venda e back-office: clientes, fornecedores, produtos, serviços, estoque, orçamentos, pedidos, cobranças, pagamentos, despesas e relatórios operacionais/financeiros.

O ERP deve atender tanto empresas de serviços quanto comércio, mantendo escopo maduro para V1 sem entrar em fiscalidade profunda, contabilidade completa ou folha de pagamento.

---

## Product Thesis

Pequenas e médias empresas não precisam apenas vender melhor. Elas precisam conectar venda, entrega, estoque, cobrança e visibilidade financeira em um único workspace.

O ERP do Scalyns deve fechar o ciclo:

```txt
Lead no CRM
  -> cliente no ERP
  -> orçamento/proposta
  -> pedido ou ordem
  -> estoque e entrega
  -> cobrança/invoice
  -> pagamento
  -> relatório
```

---

## Target Audience

Inicialmente:

- empresas de serviços
- empresas de limpeza e facilities
- construção civil e serviços de campo
- pequenos comércios
- distribuidores leves
- agências e prestadores recorrentes
- operações com vendas consultivas e cobrança manual

---

## App Identity

| Item | Value |
|---|---|
| App name | Scalyns ERP |
| App key | `erp` |
| Frontend | `apps/erp-web` |
| Backend | `apps/api` módulos ERP |
| Tenancy | `workspace_id` em todos os dados tenant-bound |
| Languages | English and Portuguese (`en`, `pt-BR`) |
| Responsiveness | Desktop, notebook, tablet and mobile |

---

## Core Modules

ERP V1 deve incluir:

- Dashboard
- Customers
- Vendors
- Products & Services
- Inventory
- Quotes
- Orders
- Invoices / Cobranças
- Payments / Receivables
- Expenses / Payables
- Reports
- Settings

---

## CRM Relationship

O CRM permanece responsável por leads e pipeline.

O ERP deve consumir ou vincular dados do CRM quando fizer sentido:

- organização do CRM pode virar customer ou vendor no ERP
- contato do CRM pode virar contato financeiro de customer/vendor
- lead ganho pode iniciar handoff para customer, quote, order ou invoice
- ERP pode exibir links para origem CRM sem duplicar o pipeline

O ERP não deve substituir pipeline, atividades comerciais ou gestão de leads.

---

## Design Direction

Na V1, o ERP deve seguir o padrão visual moderno do CRM:

- layout próprio com sidebar
- páginas responsivas
- modais grandes centralizados quando necessário
- tabelas com ações claras
- cards de resumo
- estados vazios úteis
- labels em `en` e `pt-BR`
- seletor de idioma consistente com o workspace

O visual poderá evoluir depois junto com uma revisão de todos os apps.

---

## What ERP V1 Is

ERP V1 é:

- operacional
- financeiro básico
- orientado a cobrança e estoque
- conectado ao CRM
- auditável
- multi-tenant
- bilíngue
- responsivo
- preparado para automações e analytics

---

## What ERP V1 Is Not

ERP V1 não é:

- sistema contábil completo
- emissor fiscal avançado
- NF-e/NFS-e completo
- folha de pagamento
- MRP avançado
- WMS avançado
- e-commerce
- POS/caixa de loja
- sistema bancário completo

Essas áreas podem evoluir depois, mas não devem bloquear a V1.

---

## Success Criteria

ERP V1 será bem-sucedido se um workspace conseguir:

- importar ou criar clientes e fornecedores
- cadastrar produtos e serviços
- controlar estoque básico
- criar orçamento
- transformar orçamento em pedido
- criar cobrança/invoice
- registrar pagamento total ou parcial
- registrar despesas
- acompanhar contas a receber, contas a pagar e estoque
- navegar entre CRM e ERP sem perder contexto

---

## Related Documents

- [ERP MVP Scope](./09-erp-mvp-scope.md)
- [ERP CRM Integration](./10-erp-crm-integration.md)
- [ERP Roadmap](./11-erp-roadmap.md)
- [ERP Architecture](../architecture/08-erp-architecture.md)
- [CRM Product Vision](../../../product/01-crm-product-vision.md)
