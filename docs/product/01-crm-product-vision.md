# Scalyns CRM App — Product Vision

> **Status:** Draft
> **Last updated:** 2026-05-19
> **Owner:** [TBD]

---

## 1. Visão Geral

O Scalyns CRM App é o **primeiro app de negócio** do Scalyns Workspace Platform. Ele pode ser lançado sozinho, mesmo antes dos outros apps existirem.

O CRM roda dentro de um workspace multi-tenant e compartilha com o Workspace Core: autenticação, sessões, usuários, memberships, times, roles, permissões, app shell, branding e settings globais.

---

## 2. Relação Com o Platform Portal

O **Platform Portal** (`apps/platform-web`) é o shell de entrada:

- login / register owner
- seleção de workspace
- app launcher
- account menu
- settings globais futuras

O **CRM App** (`apps/crm-web`) é o primeiro app habilitado dentro do workspace:

- possui layout próprio (CRMLayout)
- possui sidebar própria (CRM sidebar)
- possui rotas próprias (`/contacts`, `/pipeline`, `/activities`, etc.)
- funciona como produto independente dentro da plataforma
- NÃO é uma seção do portal — é um app separado

---

## 3. Objetivo do Produto

O CRM deve permitir que uma empresa organize sua operação comercial inicial:

- cadastrar e consultar contatos e organizações
- criar leads/oportunidades
- acompanhar leads em pipelines configuráveis
- registrar atividades, reuniões, visitas e follow-ups
- visualizar KPIs básicos em dashboard
- administrar campos customizados e configurações básicas

---

## 4. V1 Inicial

A V1 inicial inclui apenas funcionalidades essenciais para operação comercial.

| Área | Status | Responsabilidade |
|---|---|---|
| **Auth/Core** | V1 | Sessões server-side, cookie HTTP-only, workspaces, users, teams, roles, permissions |
| **Contacts** | V1 | Pessoas, organizações, tags, campos customizados |
| **Pipeline** | V1 | Leads, estágios, múltiplos pipelines, Kanban e lista |
| **Activities** | V1 | Tarefas, reuniões, ligações, visitas e calendário básico |
| **Dashboard básico** | V1 | KPIs e widgets iniciais, sem builder avançado |
| **Settings básico** | V1 | Workspace, usuários, times, pipelines e custom fields |

---

## 5. Capacidades Além Do CRM Inicial

As capacidades abaixo evoluem fora do escopo original do CRM inicial. Algumas já começaram a ser implementadas no CRM ou como capacidades transversais.

| Área | Status | Observação |
|---|---|---|
| **Email funcional** | Em evolução | Mailbox, SMTP/IMAP, templates, threads e tracking |
| **Campaigns** | Pós-MVP | Campanhas simples e métricas de entrega |
| **Automations funcionais** | Em evolução | Motor de workflows, triggers, conditions e actions |
| **Analytics avançado** | Em evolução | Builder, datasets customizados, fórmulas e BI interativo |
| **Integrações externas** | Em evolução | Google, Meta, CSV avançado, APIs externas |
| **Field operations** | Pós-MVP | Check-in/out, field teams, geolocalização e offline |
| **ERP App** | App 2 planejado | Customers, vendors, inventory, invoices/cobranças e financeiro operacional |
| **Outros Apps** | Futuro | Projects, Personal e Document Management |

---

## 6. Limites do CRM

O CRM não é ERP. Ele não deve implementar:

- contas a pagar
- contas a receber
- notas fiscais
- gestão financeira profunda
- controle de estoque
- compras
- folha de pagamento

Esses domínios pertencem a apps separados conectados ao Workspace Core.

---

## 7. Princípios de Produto

| Princípio | Descrição |
|---|---|
| **Operação simples** | Ações frequentes devem exigir poucos cliques |
| **Dados conectados** | Contatos, organizações, leads e atividades devem formar uma timeline coerente |
| **Configuração sem código** | Pipelines e campos customizados devem ser administráveis por usuários autorizados |
| **Multi-tenant por padrão** | Tudo deve respeitar workspace, membership e visibility scope |
| **Preparado para futuro** | Events, email, workflows e analytics podem existir como packages preparatórios sem funcionalidade ativa |
| **Lançável sozinho** | O CRM pode ser o único app ativo no workspace e ainda entregar valor |

---

## 8. Experiência Esperada da V1

```txt
Acessar platform-web
  → login/register owner
    → selecionar workspace
      → abrir CRM App (crm-web)
        → criar contatos/organizações
          → criar lead
            → mover no pipeline
              → registrar atividades
                → acompanhar KPIs básicos
```

---

## 9. Documentos Relacionados

- [Platform Vision](./00-platform-vision.md)
- [MVP Scope](./02-mvp-scope.md)
- [User Roles & Permissions](./03-user-roles-permissions.md)
- [Navigation Map](./04-navigation-map.md)
- [Frontend App Architecture](../architecture/07-frontend-app-architecture.md)
- [Contacts Spec](../specs/01-contacts.spec.md)
- [Pipeline Spec](../specs/02-pipeline.spec.md)
- [Activities Spec](../specs/03-activities.spec.md)

---

## 10. Decisões Pendentes

- [ ] Lead e Deal serão nomes distintos ou uma entidade única chamada `lead` na V1?
- [ ] Dashboard básico terá customização mínima por usuário ou será fixo na V1?
- [ ] Importação CSV simples entra na V1 ou fica pós-MVP?
