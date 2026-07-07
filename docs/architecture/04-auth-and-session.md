# Auth and Session Architecture

## Overview

O sistema utilizará:

- autenticação baseada em sessão
- cookies HTTP-only
- RBAC
- membership-based authorization
- workspace-aware authorization

---

## Authentication

Responsável por:

- login
- logout
- password reset
- invitation acceptance
- session validation

---

## Authorization

Baseada em:

- membership
- role
- permissions
- visibility scope
- ownership

---

## Session Strategy

Sessões serão persistidas no backend.

Cada sessão deverá possuir:

- user_id
- workspace_id atual
- expiration
- revocation state
- device metadata

---

## Session Security

Cookies deverão ser:

- HTTP-only
- Secure
- SameSite protected

---

## Workspace Context

Toda request autenticada deverá possuir:

- usuário autenticado
- membership válido
- workspace atual

---

## Visibility Model

Scopes suportados:

- self
- team
- workspace

---

## Permission Model

Formato padrão:

```txt
resource.action.scope
