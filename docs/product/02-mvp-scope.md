# MVP Scope

> **Status:** In implementation
> **Last updated:** 2026-05-21
> **Owner:** [TBD]

---

## 1. Escopo Oficial da Etapa Atual

A etapa atual é **Core + CRM operacional inicial**.

Já implementado nesta etapa:

- Auth/Core com sessão server-side e cookies HTTP-only.
- Workspaces, memberships, roles, teams e app launcher.
- CRM App independente em `apps/crm-web`.
- Contacts e Organizations com dados reais.
- Pipeline/Leads com múltiplos pipelines, Kanban, lista e cards abertos.
- Custom fields para contacts, organizations e leads.
- Docker/dev flow para API, Platform Portal, CRM e PostgreSQL.

Ainda fora desta etapa:

- Dashboard real.
- Activities.
- Email funcional.
- Automations funcionais.
- Analytics avançado.

---

## 2. V1 Inicial do Produto

A V1 inicial do produto inclui:

| Área | Incluído na V1 |
|---|---|
| **Auth/Core** | Login, logout, sessões server-side, cookies HTTP-only, password reset, guards |
| **Workspaces** | Criação, seleção, memberships e contexto atual |
| **Users** | Usuários globais e status |
| **Teams** | Times por workspace |
| **Roles/Permissions** | RBAC, scopes self/team/workspace e matriz inicial |
| **Contacts** | Contatos, organizações, tags e custom fields |
| **Pipeline** | Leads, pipelines, stages, Kanban e lista |
| **Activities** | Implementado e em evolução |
| **Dashboard básico** | Implementado como BI Hub inicial |
| **Settings básico** | Parcial via telas operacionais; settings dedicado ainda planejado |

---

## 3. Fora da V1 Inicial

Fica explicitamente fora da V1 inicial:

- Email funcional completo
- Campaigns
- Automations completas
- Analytics avançado completo
- Integrações externas completas
- Check-in/check-out
- Field teams avançado
- Geolocalização operacional
- ERP embutido no CRM; ERP agora é App 2 planejado separado
- Project Management App
- Personal Management App
- Document Management App
- Marketplace
- IA/copilot
- Mobile nativo
- Billing/subscription management
- SSO/MFA/SCIM

---

## 4. Packages Preparatórios no Monorepo

Mesmo fora da implementação funcional inicial, alguns packages devem existir como estrutura vazia/preparatória.

| Package | Status nesta etapa | Finalidade futura |
|---|---|---|
| `packages/email` | Estrutura vazia | Email, mailbox, templates, campaigns |
| `packages/workflows` | Estrutura vazia | Motor de automações |
| `packages/events` | Estrutura vazia | Eventos internos, outbox, jobs |
| `packages/api-contracts` | Estrutura base | OpenAPI e DTOs futuros |
| `packages/sdk` | Estrutura vazia | SDK futuro para API pública |

Esses packages não devem conter lógica funcional agora.

---

## 5. Fluxo Principal da V1

```txt
Register Owner
  → criar workspace
    → convidar usuários
      → configurar times e roles
        → criar contatos e organizações
          → criar lead
            → mover lead no pipeline
              → registrar atividades
                → visualizar dashboard básico
```

---

## 6. Critério de Sucesso da Etapa Atual

O estado atual é considerado saudável quando:

- `pnpm install` funcionar
- `pnpm --filter @scalyns/sdk build` funcionar
- `pnpm --filter @scalyns/api build` funcionar
- `pnpm --filter @scalyns/crm-web build` funcionar
- `pnpm --filter @scalyns/crm-web typecheck` funcionar
- Docker subir API, CRM e Platform Portal
- usuário conseguir logar, abrir workspace, acessar CRM, criar contatos, criar pipeline, criar lead e mover card

---

## 7. Documentos Relacionados

- [Monorepo Architecture](../architecture/00-monorepo.md)
- [System Overview](../architecture/01-system-overview.md)
- [Auth Strategy ADR](../decisions/ADR-003-auth-strategy.md)
- [Auth Users Teams Spec](../specs/00-auth-users-teams.spec.md)
