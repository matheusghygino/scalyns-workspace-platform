# Acquisition panel and dashboard widgets — v1.13.0-rc.12

## Objetivo

Dar visibilidade ao funil de aquisição (chegou vs fechou vs recuperáveis) por fonte, incluindo leads que nunca entraram em outro sistema, e expor os widgets nativos no Dashboard.

## Entregue

### Página **Aquisição** no CRM

Nova página em **CRM → Aquisição** (`?page=acquisition`):

- KPIs: leads recebidos, fechados, sem correspondência (recuperáveis) e taxa de correspondência/fechamento.
- Tabela por fonte (Quo, Jobber, Google Ads, Google Local Services): recebidos, correspondidos, fechados, sem correspondência, % correspondência, % fechamento.
- Lista de **leads recuperáveis** (sem contato no CRM por telefone/e-mail), com nome, telefone, e-mail, origem e data de chegada.
- Botão **Reconciliar agora** (requer `analytics.manage_datasets`) que casa os leads pendentes com o CRM por telefone/e-mail e atualiza o status (ganho quando há oportunidade ganha).
- Formulário de **configurações do ciclo de vida** (requer `integrations.manage.workspace`): inatividade, tolerância de cadência e intervalo de recorrência — aplicáveis a serviços em geral, sem vertical específica.

Endpoints: `GET /acquisition/summary`, `GET /acquisition/leads`, `POST /acquisition/reconcile`, `GET/PATCH /lifecycle/config`.

### Widgets no Dashboard

O template de dashboard padrão ganhou widgets do dataset `acquisition_funnel`: leads recebidos, leads fechados, taxa de correspondência e chegadas por fonte. Dashboards novos já nascem com eles; o dashboard padrão existente recebe apenas os widgets de aquisição que ainda não tem (sem tocar em widgets editados pelo usuário).

### Navegação

Item **Aquisição** em CRM, com rótulo i18n `nav.acquisition` (EN/PT).

## Validação

- `node scripts/test-integrations.mjs --acquisition` (resumo + listagem de recuperáveis/ganhos).
- `node scripts/test-integrations.mjs --lifecycle`, `--communications`, `--jobber`, `--ai`, `--runtime`, Hub.
- `pnpm typecheck` e lint da API e do CRM.
- `node scripts/test-integration-images.mjs` com Chrome real: API `/acquisition/summary` e `/acquisition/leads`, e a página de Aquisição renderizando com dados sintéticos.

## Imagens

- API e worker: `matheushygino/scalyns-api:v1.13.0-rc.12` — digest `sha256:fa29d9f6a8c7295e8821d17db1c3be84c31e1dd185ffa1affde82b01eb08aa49`.
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.12` — digest `sha256:c200c2c132fd4f8eecc34ee3a6ef9e1d2977fc9f35e49232ccd68f5b2583949d`.

Migração incluída: `0053_lifecycle_config` (nesta série). Deploy com `docker compose pull && docker compose up -d` no compose do servidor.
