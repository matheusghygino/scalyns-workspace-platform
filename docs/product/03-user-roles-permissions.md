# User Roles and Permissions

## Overview

O Scalyns Workspace Platform utilizará um modelo de permissões baseado em:

- usuários
- workspaces
- memberships
- roles
- permissions
- visibility scopes
- teams

O objetivo é garantir que cada usuário veja e execute apenas o que tem permissão dentro de cada workspace.

---

## Core Principle

Usuários não possuem permissões globais diretas sobre dados de negócio.

As permissões são definidas pela membership do usuário dentro de um workspace.

---

## Authorization Model

```txt
User
  └── Workspace Membership
        └── Role
              └── Permissions
