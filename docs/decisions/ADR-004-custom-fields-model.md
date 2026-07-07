# ADR-004 — Custom Fields Model

## Status

Accepted

---

## Context

O Scalyns CRM precisa suportar:

- campos customizados
- pipelines customizáveis
- formulários flexíveis
- futuras automações
- analytics dinâmico
- filtros avançados

Os usuários devem poder adicionar campos sem alterar o schema físico do banco.

---

## Decision

O sistema utilizará:

- metadata-driven fields
- field definitions
- armazenamento flexível com JSONB
- validação baseada em schema
- campos core protegidos

A plataforma NÃO criará colunas físicas automaticamente para novos campos.

---

## Why

Essa abordagem:

- evita migrations constantes
- reduz risco operacional
- melhora escalabilidade
- facilita analytics
- suporta automações
- reduz lock de tabelas
- permite UI dinâmica

---

## Core Fields vs Custom Fields

O sistema terá dois tipos de campos:

### Core Fields

Campos obrigatórios e protegidos.

Exemplos:

- nome
- e-mail
- telefone
- pipeline
- estágio
- valor
- owner

Esses campos:

- não podem ser removidos
- possuem comportamento interno
- podem ser utilizados por automações e analytics

---

### Custom Fields

Campos criados pelo workspace.

Exemplos:

- tipo de obra
- metragem
- prioridade comercial
- segmento
- origem personalizada

Esses campos:

- podem ser criados/editados/removidos
- possuem configuração dinâmica
- podem aparecer em formulários e filtros

---

## Field Definition Model

A entidade `field_definitions` armazenará:

- entity_type
- key
- label
- description
- data_type
- is_required
- is_system
- is_filterable
- is_searchable
- default_value
- options
- validation_rules
- visibility_rules
- created_by

---

## Supported Data Types

Na v1:

- text
- textarea
- number
- currency
- boolean
- date
- datetime
- select
- multi_select
- email
- phone
- url

---

## Field Values

Os valores customizados serão armazenados em:

```json
custom_fields: {}