# Reconciliação em lote de cards de lead - v1.13.0-rc.29

## Objetivo

Consolidar automaticamente cards duplicados sem apagar vendas históricas legítimas:

- uma oportunidade Sales aberta por pessoa;
- um card operacional em Clientes por pessoa;
- vendas Sales `won` e `lost` de ciclos distintos preservadas.

## Reconciliação

- `GET /reconciliation` agora apresenta grupos de cards Sales e Clientes duplicados, com o card que será mantido.
- `POST /reconciliation/reconcile-duplicates` primeiro mescla contatos por telefone normalizado, depois mescla os cards e por fim executa o lifecycle.
- O card Sales mais avançado na etapa comercial é mantido; em empate, vence o mais antigo.
- Em Clientes, um card operacional vence um card perdido; o lifecycle recalcula a etapa correta depois da consolidação.
- Cards redundantes são arquivados. Vendas históricas encerradas não entram no agrupamento automático.

## Histórico transferido

A mesclagem transacional transfere atividades, demandas, links de contato, tags, notas, etapas, serviços, aquisição, conversas, chamadas, mensagens, e-mails, campanhas SMS/e-mail, arquivos, Jobber, IA, relatórios de IA e origem de orçamento ERP.

- Conflitos de deduplicação em `ai_action_applications` são resolvidos antes da transferência.
- Automações pendentes do card arquivado são canceladas para não reativar um estado removido.
- Cada lote gera auditoria `lead.duplicates.merged`.

## Prevenção

- Jobber e Quo passam a reutilizar cards vinculados por contato secundário.
- A reconciliação de IA busca tanto `primaryContactId` quanto `lead_contact_links` antes de criar uma oportunidade Sales.

## Migração

Nenhuma migração nova. Continua obrigatória a `0063_acquisition_business_dates` publicada anteriormente.

## Validação

- Typecheck e ESLint da API passaram.
- Build de produção do CRM passou.
- O teste de lifecycle cobre a consolidação de duas oportunidades Sales e a transferência de serviço. A execução integrada requer `LIFECYCLE_TEST_DATABASE_URL`.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.29`
  - digest `sha256:89355c87cc0b90179f58ca8d3b525fd3f9af66ea705b968d1c80332d698e13d7`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.29`
  - digest `sha256:ddc850d44d81f8edf976b82115af0263ee297b92a3bfe01ae47e4a78ac829235`

Os manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` apontam para rc.29.
