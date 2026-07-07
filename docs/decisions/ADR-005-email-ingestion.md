# ADR-005 — Email Ingestion Strategy

## Status

Accepted

> MVP amendment approved on 2026-06-28: email is now part of the MVP scope using SMTP/IMAP and a self-hosted/open-source mail stack. See `docs/product/07-email-mvp-plan.md`.

---

## Context

O Scalyns CRM possuirá:

- mailbox integrada
- campanhas de e-mail
- tracking
- automações baseadas em e-mail
- relacionamento entre e-mails e entidades do CRM

O sistema deverá permitir:

- envio
- recebimento
- sincronização
- threading
- associação com contatos e leads

---

## Decision

A plataforma utilizará arquitetura de ingestão assíncrona para e-mails.

A comunicação será separada em:

- outbound email
- inbound email ingestion
- mailbox synchronization
- campaign tracking

---

## Why

Essa abordagem permite:

- desacoplamento
- escalabilidade
- retries
- sincronização contínua
- suporte multi-provider
- automações baseadas em eventos

---

## Initial Providers

No MVP:

- SMTP
- IMAP

Futuramente:

- Gmail API
- Microsoft Graph
- SES
- SendGrid
- Postmark

---

## MVP Amendment

The original ADR assumed email would be post-MVP. The product decision changed: email is now the final MVP module before deployment.

### Provider Decision

The MVP must support generic SMTP/IMAP because the deployment target is a self-hosted/open-source mail engine, not Gmail or Microsoft managed APIs.

Supported MVP mode:

- SMTP for outbound email
- IMAP for inbound sync
- one account type for personal/operational email
- one account type for dedicated marketing email

Explicitly out of MVP:

- Gmail API
- Microsoft Graph
- provider-specific marketing APIs

### Account Separation

The system must separate account intent:

- `personal`: inbox, thread sync and 1:1 sending
- `marketing`: campaigns, tracking and automation-driven follow-up

Marketing campaigns must not use personal inbox accounts by default.

### Job Strategy

The long-term decision remains asynchronous processing. For MVP, asynchronous behavior can be implemented with a persisted Postgres job table and a simple API/dev runner. A dedicated `apps/worker` process remains the next scaling step.

### Compliance / Opt-Out

Campaign emails must include unsubscribe support in MVP. Opted-out recipients must be skipped automatically.

### Tracking Reliability

Open tracking must be treated as a signal, not a guaranteed fact, because clients and privacy proxies can block, prefetch or alter pixel requests.

---

## Core Entities

### Mailbox

Representa uma conta de e-mail conectada.

---

### Email Thread

Agrupamento lógico de mensagens relacionadas.

---

### Email Message

Mensagem individual enviada ou recebida.

---

### Email Campaign

Campanha de envio em massa.

---

### Email Template

Template reutilizável.

---

## Inbound Strategy

O recebimento utilizará:

- IMAP polling inicial
- processamento assíncrono
- parsing de mensagens
- threading
- associação automática

---

## Outbound Strategy

Envios deverão passar por:

- queue
- worker
- retry strategy
- tracking pipeline

---

## Threading

Mensagens deverão ser agrupadas por:

- Message-ID
- In-Reply-To
- References
- subject normalization

---

## CRM Association

E-mails deverão ser vinculados automaticamente a:

- contacts
- organizations
- leads

baseado em:

- sender
- recipients
- related entities

---

## Tracking

No pós-MVP:

- sent
- delivered
- opened
- clicked
- bounced

---

## Events

Eventos importantes:

```txt
email.sent
email.delivered
email.opened
email.clicked
email.replied
email.failed
