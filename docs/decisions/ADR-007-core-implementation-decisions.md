# ADR-007 — Core Implementation Decisions

## Status

Accepted

---

## Context

O Core Foundation será a primeira implementação funcional após o setup do monorepo. Ele deve entregar a base de autenticação, sessões, workspaces, memberships, times, roles e permissões antes de qualquer funcionalidade de CRM.

As decisões deste ADR refinam `ADR-003-auth-strategy.md`, `docs/specs/00-auth-users-teams.spec.md`, `docs/platform/02-tenant-model.md` e `docs/architecture/03-database-model.md`.

---

## Decisions

### 1. ORM

Usaremos **Drizzle ORM** para modelagem, queries e migrations do PostgreSQL.

### 2. Session Store

Sessões serão armazenadas inicialmente no **PostgreSQL**.

### 3. Password Hashing

Senhas serão armazenadas usando **Argon2id**.

### 4. Current Workspace Resolution

Requests autenticadas devem enviar o workspace atual via header:

```txt
x-workspace-id: <workspace_uuid>
```

O backend sempre validará o workspace informado contra:

- sessão ativa
- usuário autenticado
- membership ativa no workspace
- permissões e visibility scope

O último workspace ativo pode ser salvo na sessão para melhorar UX e fallback controlado.

### 5. Invitations and Password Reset Delivery

Convites e reset de senha serão implementados na V1 com **stub/local log**, sem provider transacional real de e-mail.

Deve existir uma abstração preparada para provider futuro, mas nenhum envio real via SMTP/IMAP/API de e-mail deve ser implementado agora.

---

## Rationale

### Drizzle ORM

Drizzle mantém o schema próximo do TypeScript, fornece controle explícito sobre migrations e combina bem com PostgreSQL, multi-tenancy e futura evolução para RLS.

### PostgreSQL Session Store

PostgreSQL evita introduzir Redis antes de necessidade concreta. A decisão mantém a arquitetura simples na V1 e ainda permite revogação, auditoria e controle de sessões por usuário.

### Argon2id

Argon2id é recomendado para hashing de senhas por equilibrar resistência contra ataques de GPU e proteção contra side-channel quando configurado corretamente.

### `x-workspace-id`

Usar header explícito evita acoplar o contexto de workspace exclusivamente à URL ou à sessão. Isso facilita múltiplos apps, clientes futuros, SDKs e chamadas API-first, mantendo validação centralizada no backend.

### Stub/local log para e-mail

Email funcional é pós-MVP. O stub permite implementar os fluxos de convite e reset sem introduzir provider, fila, templates ou deliverability agora.

---

## Consequences

### Positive

- Migrations e schema Core ficam versionados desde o início.
- Sessões podem ser revogadas imediatamente.
- Menos infraestrutura obrigatória na V1.
- O header de workspace torna o contexto explícito nas requests autenticadas.
- Fluxos de convite/reset podem ser testados sem dependência externa de e-mail.
- A abstração de envio permite adicionar provider transacional futuramente sem reescrever os flows.

### Negative

- PostgreSQL como session store pode exigir otimização futura em alto volume.
- Todas as requests autenticadas precisam validar `x-workspace-id` cuidadosamente.
- Stub/local log não entrega e-mails reais para usuários finais.
- Drizzle exige disciplina para manter migrations e schema sincronizados.

---

## Risks

- Vazamento cross-tenant se alguma rota ignorar `x-workspace-id` ou membership ativa.
- Sessões antigas podem crescer no banco se não houver job de limpeza.
- Configuração fraca de Argon2id pode reduzir segurança.
- Logs locais de convite/reset podem vazar tokens em ambientes compartilhados se não forem tratados com cuidado.
- Introdução futura de provider de e-mail pode exigir mudanças operacionais em templates, filas e retries.

---

## Mitigations

- Criar middleware obrigatório `requireWorkspace` para toda rota tenant-bound.
- Testar explicitamente bloqueio de acesso entre workspaces.
- Armazenar apenas hashes de session tokens, invitation tokens e reset tokens.
- Criar rotina futura de limpeza de sessões/tokens expirados.
- Definir parâmetros Argon2id em configuração central.
- Manter a abstração de delivery (`NotificationDelivery` ou equivalente) sem provider real na V1.

---

## Alternatives Considered

### Prisma

Descartado neste momento para manter maior controle explícito de schema, SQL e migrations em um modelo multi-tenant PostgreSQL-first.

### Redis Session Store

Descartado na V1 para evitar infraestrutura adicional. Pode ser adotado futuramente se houver necessidade de performance ou escala.

### bcrypt

Descartado em favor de Argon2id por recomendação moderna para password hashing.

### Workspace Current via URL Only

Descartado porque o header `x-workspace-id` é mais adequado para API-first, SDKs e múltiplos apps.

### Provider Real de E-mail na V1

Descartado porque e-mail funcional é pós-MVP. A V1 precisa apenas viabilizar os fluxos Core com stub/local log.

---

## Related Documents

- [ADR-003 — Auth Strategy](./ADR-003-auth-strategy.md)
- [ADR-002 — Tenant Isolation Strategy](./ADR-002-tenant-isolation.md)
- [Auth, Users, Teams and Permissions Spec](../specs/00-auth-users-teams.spec.md)
- [Database Model](../architecture/03-database-model.md)
- [Auth and Session Architecture](../architecture/04-auth-and-session.md)
- [Tenant Model](../platform/02-tenant-model.md)
