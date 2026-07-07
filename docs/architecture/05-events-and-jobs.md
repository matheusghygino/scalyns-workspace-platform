# Events and Jobs Architecture

## Overview

O Scalyns Workspace Platform será preparado para arquitetura orientada a eventos internos. Na etapa atual, `packages/events`, `packages/workflows` e `apps/worker` devem existir apenas como estrutura preparatória, sem implementação funcional.

No pós-MVP, eventos internos poderão suportar:

- automações
- notificações
- analytics
- workflows
- campanhas
- integrações
- processamento assíncrono

---

## Goals

O sistema deve:

- desacoplar operações pesadas
- evitar bloqueios na API
- permitir automações
- facilitar integrações futuras
- melhorar escalabilidade

---

## Worker Architecture

Na etapa atual, o worker é apenas estrutural.

No pós-MVP, o sistema poderá possuir:

- API principal
- worker separado
- filas de processamento
- jobs assíncronos

---

## Future Worker Responsibilities

No pós-MVP, o worker poderá ser responsável por:

- envio de e-mails
- automações
- delays
- retries
- ingestão de mailbox
- sincronização externa
- processamento analítico
- notificações
- cron jobs

---

## Event Strategy

Eventos importantes deverão gerar eventos internos.

Exemplos:

```txt
lead.created
lead.moved
lead.won
lead.lost

contact.created
contact.updated

activity.completed

email.sent
email.opened

automation.triggered
