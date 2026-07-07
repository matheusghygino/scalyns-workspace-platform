# Database Model

## Overview

O banco principal da plataforma será PostgreSQL.

O modelo será:

- multi-tenant
- modular
- relational-first
- metadata-driven
- preparado para analytics
- preparado para automações

---

## Tenant Strategy

Toda entidade tenant-bound deverá possuir:

- workspace_id
- created_at
- updated_at

Entidades críticas também possuirão:

- created_by
- updated_by
- archived_at

---

## Main Entity Groups

### Core

- users
- workspaces
- memberships
- teams
- roles
- permissions
- sessions

---

### CRM

- contacts
- organizations
- leads
- pipelines
- pipeline_stages
- tags
- activities

---

### Communication

- mailboxes
- email_threads
- email_messages
- campaigns
- templates

---

### Automation

- automation_flows
- automation_runs
- triggers
- actions

---

### Analytics

- dashboards
- widgets
- datasets
- metrics

---

## Relationships

### Workspace

Workspace é o tenant principal.

Quase todas as entidades devem pertencer a um workspace.

---

### Membership

Membership conecta:

- user
- workspace
- role
- permissions
- visibility scope

---

### Contacts & Organizations

- organizations possuem múltiplos contacts
- contacts podem participar de múltiplos leads
- contacts possuem activities

---

### Leads

Leads pertencem a:

- pipeline
- stage
- workspace
- owner

Leads podem possuir:

- contacts
- organization
- activities
- tags
- automations

---

### Activities

Activities podem se relacionar com:

- contacts
- organizations
- leads

---

## Custom Fields

Campos customizados utilizarão:

- field_definitions
- JSONB
- metadata-driven rendering

---

## Soft Delete Strategy

Entidades críticas utilizarão:

```txt
archived_at