# Contacts Spec

## Objective

Implementar o módulo central de contatos do Scalyns CRM.

O módulo deve permitir gerenciar pessoas e organizações, mantendo relacionamento direto com leads, atividades, e-mails e automações.

---

## Scope

Inclui:

- criar contato pessoa
- criar organização
- editar contato
- excluir contato da lista operacional via `DELETE /contacts/:id`
- listar contatos
- buscar contatos
- filtrar contatos
- associar contato a leads
- associar contato a atividades
- evitar duplicidade básica
- suportar campos customizados

---

## Users and Permissions

Permissões principais:

- contacts.create
- contacts.read.self
- contacts.read.team
- contacts.read.workspace
- contacts.update.self
- contacts.update.team
- contacts.update.workspace
- contacts.archive.self *(mantido como permissão técnica legada para delete/soft delete)*
- contacts.archive.team *(mantido como permissão técnica legada para delete/soft delete)*
- contacts.archive.workspace *(mantido como permissão técnica legada para delete/soft delete)*
- contacts.export
- settings.manage_custom_fields

---

## Entities

- contacts
- organizations
- contact_emails
- contact_phones
- contact_addresses
- contact_tags
- lead_contact_links
- activities
- field_definitions
- audit_logs

---

## Contact Types

O sistema deve suportar:

- person
- organization

A tela de contatos pode exibir ambos com filtros por tipo.

---

## Core Contact Fields

Campos protegidos:

- type
- full_name
- first_name
- last_name
- primary_email
- primary_phone
- address
- city
- state
- country
- postal_code
- organization_id
- owner_membership_id
- tags

---

## Organization Fields

Campos principais:

- name
- domain
- primary_email
- primary_phone
- address
- city
- state
- country
- postal_code
- owner_membership_id

---

## Custom Fields

Contatos devem suportar custom fields através de:

- field_definitions
- custom_fields JSONB

Campos core não podem ser removidos.

---

## Business Rules

1. Todo contato pertence a um workspace.
2. E-mail principal deve ser único por workspace quando informado.
3. Contatos podem existir sem lead.
4. Leads podem ser criados a partir de contatos existentes.
5. Se um lead for criado com dados de novo contato, o contato deve ser salvo no CRM.
6. Contatos devem usar soft delete no banco, mas a UI deve apresentar a ação como **Delete**, não Archive.
7. Contatos deletados não aparecem nas listas padrão.
8. Dados de contato editados no lead devem atualizar o contato central.
9. Alterações relevantes devem gerar audit log.
10. Pesquisa deve respeitar visibility scope.

---

## Duplicate Handling

Ao criar contato com e-mail, telefone ou domínio já existente:

- sistema deve avisar possível duplicidade
- usuário pode escolher usar contato existente
- usuário autorizado pode seguir com novo registro se permitido

---

## Main Flows

### Create Person Contact

Usuário informa:

- name
- email
- phone
- organization opcional
- address opcional
- tags opcionais

Sistema cria contato no workspace atual.

---

### Create Organization

Usuário informa:

- name
- domain opcional
- email opcional
- phone opcional
- address opcional

Sistema cria organização.

---

### Create Lead From Existing Contact

Usuário busca contato existente e cria lead associado.

---

### Create Lead With New Contact

Usuário informa dados do lead e do contato.

Sistema cria:

- contact
- lead
- association

---

### Contact Detail

Deve exibir:

- dados principais
- organização relacionada
- leads associados
- atividades
- e-mails futuros
- timeline

---

## Required APIs

- GET /contacts
- GET /contacts/export.csv
- POST /contacts/import
- POST /contacts
- GET /contacts/:id
- PATCH /contacts/:id
- DELETE /contacts/:id
- GET /contacts/search
- GET /contacts/:id/leads
- GET /contacts/:id/activities
- GET /organizations

---

## Import/Export

Contacts deve suportar import/export CSV para migração de clientes vindos de outros CRMs.

CSV esperado:

```txt
type,first_name,last_name,full_name,email,phone,organization_id,tags,street,city,state,country,postal_code,custom_fields
```

Regras:

- `type` pode ser `person` ou `organization`.
- `tags` usa `;` ou `|` como separador.
- `custom_fields` aceita JSON object serializado.
- Import recebe `{ csv: string }` em JSON na V1.
- Export deve retornar `text/csv`.

---

## Implemented CRM UI State

Tela atual em `apps/crm-web/src/app.tsx`:

- Contacts fica dentro do CRM App independente, não no Platform Portal.
- Há abas para pessoas e organizações.
- Pessoas exibem `firstName + lastName`; `fullName` não aparece como campo separado na UI.
- Pessoas suportam múltiplos emails, telefones, endereço principal, tags e custom fields.
- Organizações suportam nome, domínio, múltiplos emails, múltiplos telefones, endereço/custom fields.
- A criação de contato permite buscar/selecionar organização existente e criar organização inline.
- A ação destrutiva visível é **Delete**.
- O endpoint continua `DELETE /contacts/:id` e a implementação pode seguir como soft delete.

Fora do escopo atual:

- Timeline completa de contato.
- Atividades reais vinculadas ao contato.
- E-mails futuros.
- POST /organizations
- GET /organizations/:id
- PATCH /organizations/:id
- DELETE /organizations/:id
- GET /fields?entity=contact
- POST /fields?entity=contact
- PATCH /fields/:id
- DELETE /fields/:id

---

## UI Requirements

Telas/componentes necessários:

- Contacts List
- Contact Detail
- Create Contact Modal
- Edit Contact Form
- Organization List
- Organization Detail
- Contact Search Input
- Duplicate Warning
- Tags Selector
- Custom Fields Renderer

---

## UI States

Prever:

- empty contacts
- empty organizations
- loading list
- no search results
- duplicate warning
- validation error
- archived contact
- access denied
- failed save

---

## Filters

Filtros iniciais:

- type
- owner
- team
- tags
- organization
- created_at
- updated_at

---

## Acceptance Criteria

- Usuário autorizado cria contato pessoa.
- Usuário autorizado cria organização.
- Usuário busca contato por nome, e-mail ou telefone.
- Usuário cria lead a partir de contato existente.
- Criar lead com novo contato salva contato automaticamente.
- Contato arquivado deixa de aparecer na lista padrão.
- Campos customizados aparecem no formulário.
- Campos core não podem ser apagados.
- Permissões self/team/workspace são respeitadas.

---

## Test Cases

- Criar contato pessoa.
- Criar organização.
- Editar contato.
- Arquivar contato.
- Buscar contato por e-mail.
- Detectar possível duplicado.
- Associar contato a lead.
- Criar lead com contato novo.
- Bloquear acesso fora do workspace.
- Bloquear update sem permissão.
- Renderizar custom field.
- Impedir remoção de campo core.

---

## Out of Scope

Na v1 não inclui:

- merge avançado de duplicados
- enriquecimento automático
- sync com Google Contacts
- sync com Outlook
- importação massiva avançada
- scoring de contatos
- field-level permissions

---

## Related Documents

- docs/architecture/03-database-model.md
- docs/decisions/ADR-004-custom-fields-model.md
- docs/specs/02-pipeline.spec.md
