# ADR-002 — Tenant Isolation Strategy

## Status

Accepted

---

# Context

O Scalyns Workspace Platform será um sistema multi-tenant.

A plataforma suportará:
- múltiplos workspaces
- múltiplos usuários por workspace
- múltiplos apps
- isolamento organizacional
- permissões granulares
- visibilidade por escopo

O sistema deve garantir:
- separação lógica dos dados
- segurança entre tenants
- simplicidade operacional inicial
- escalabilidade futura
- compatibilidade com analytics e automações

---

# Decision

A plataforma utilizará inicialmente:

- shared PostgreSQL database
- shared schema
- isolamento lógico por `workspace_id`

Todas as entidades tenant-bound deverão possuir:
- `workspace_id`
- auditoria mínima
- ownership claro

A aplicação será responsável por:
- filtrar queries por workspace
- validar permissões
- validar scopes
- impedir vazamento entre tenants

A arquitetura deverá permanecer compatível com:
- Row Level Security (RLS)
- futura separação física
- múltiplos bancos por tenant no futuro

---

# Workspace Model

## Workspace

O workspace representa:
- uma empresa
- organização
- cliente
- tenant lógico

Tudo que pertence ao tenant deverá estar associado ao workspace.

Exemplos:
- contatos
- leads
- pipelines
- atividades
- automações
- dashboards
- campanhas
- tags
- configurações

---

# User Identity vs Membership

Usuários NÃO pertencem diretamente ao workspace.

A identidade global será separada da pertença organizacional.

## Modelo

```txt
User
  └── Workspace Membership
        └── Role
              └── Permissions