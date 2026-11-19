# Jobber Ops fluido, etapas de serviço e conciliação — v1.13.0-rc.28

## Objetivo

Fechar quatro lacunas que afetavam o uso diário do CRM:

1. Trocar de sub-aba no Jobber Ops não deve re-sincronizar nem recarregar tudo.
2. Serviços agendados/concluídos devem cair na etapa correta; concluído para em **Job completed** para revisão e só vira **Done** com confirmação humana.
3. Serviços antigos importados contam como ganho na data do **primeiro serviço**, não na data da importação.
4. Telefones iguais com DDI/formatação diferentes devem conciliar no mesmo contato, e deve existir uma tela única de conciliação.

## Jobber Ops

- A página carrega um snapshot único (até 500 itens por fila) e faz troca de aba, busca, ordenação e paginação no navegador.
- Apenas o botão **Atualizar** força nova varredura (`fresh=1`) no Jobber.
- Ações em lote continuam removendo o item localmente e mantêm falhas selecionadas para retentativa.
- Histórico conciliado continua separado.

## Etapas e ciclo de vida

- **Agendado** → etapa `service_scheduled` / nome “Service scheduled” e `scheduledAt` preenchido com a data do Jobber.
- **Concluído** → etapa `job_completed` / nome “Job completed” (tipo aberto), com `jobberCompletedAt`; o card permanece aberto para revisão.
- **Done** → ação explícita “review-stage” (Fechamentos do Jobber Ops) ou movimentação manual; grava `closedAt`/`jobberWonAt` na data do **primeiro serviço concluído**.
- Se o workspace não mapear `completedStageId`/`job_completed`, o comportamento antigo (concluído → Won) é preservado por compatibilidade.
- `reconcileCustomerLifecycle` roda ao final de cada sincronização Jobber, sincronização Quo e dispatch de reconciliação de IA, sem esperar o worker periódico.
- Cliente com serviço concluído que estava preso na **primeira etapa** do Sales é movido para a etapa final (Done) usando a data do primeiro serviço. Cards já em Job completed não são tocados, preservando a revisão.
- O worker periódico e a rota `POST /lifecycle/reconcile` fazem o reparo dos dados existentes.

## Datas e KPIs

- A reconciliação Jobber usa `jobberCreatedAt`/datas reais do provedor e grava `occurredAt` do serviço separado do processamento.
- As métricas de ganho (`won_leads`, `won_revenue`, coortes) continuam usando `firstServiceAt` da política `customer-cycle-v1`.
- Migração `0063_acquisition_business_dates` (já publicada na rc.27) preenche `crm_services.occurred_at` de serviços concluídos com data disponível. Serviços importados depois passam a gravar a data real.

## Telefones e deduplicação

- Novo utilitário compartilhado `shared/phone.ts` usa o número significativo (últimos 10 dígitos), tolerando `+1`, `+55`, zero de tronco e pontuação.
- Usado em: contatos (`createContact`/duplicidade), Jobber (match de cliente e request), Quo e identidade de aquisição.
- `POST /reconciliation/merge-contacts` mescla automaticamente grupos de telefone idêntico: mantém o contato nomeado/mais antigo, move telefones, e-mails, leads, conversas, mensagens, chamadas, serviços e solicitações, e arquiva o duplicado.
- Contatos apenas com número são sinalizados quando existe um registro nomeado equivalente.

## Conciliação do CRM

Nova página administrativa **Conciliação do CRM** (`?page=reconciliation`):

- Contagem de leads por pipeline/etapa.
- Clientes com serviço concluído ainda na primeira etapa.
- Contatos duplicados por telefone/e-mail e contatos só com número.
- Atividades e demandas: abertas, vencidas e sem responsável.
- Ações explícitas: **Corrigir classificações** (lifecycle) e **Mesclar duplicados**.

API:

```http
GET  /reconciliation
POST /reconciliation/merge-contacts
POST /lifecycle/reconcile
```

Todas exigem permissões de workspace e geram auditoria.

## Migração

Nenhuma migração nova nesta versão. Continua valendo `0063_acquisition_business_dates` da rc.27.

## Validação

- Unitários da API: **170 testes, 159 passando, 11 skips, nenhuma falha**, incluindo novo teste de telefone.
- Jobber: **25 passando, 1 browser skipado**, incluindo:
  - concluído em Job completed e Done com data do primeiro serviço;
  - agendado em Service scheduled com `scheduledAt`;
  - fechamentos abertos disponíveis para revisão mesmo após reconciliação automática.
- Lifecycle: **1/1**, incluindo cliente preso em Nova etapa movido para Done e merge de telefone DDI.
- Aquisição: **1/1**; Quo: **28/28**; IA: **39/39** (3 browser skipados).
- Typecheck, build e ESLint dos arquivos alterados sem erros.
- Imagens linux/amd64 construídas e verificadas com PostgreSQL descartável (migração/seed, API/worker, sessão/CSRF, Hub/runtime, UI CRM/Workspace e gateway).

## Imagens e deploy

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.28`
  - digest `sha256:ebb23325b01e465832f649906cf598f7657851513d9e2745645a9ef964b3f0c8`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.28`
  - digest `sha256:ba22ac73152d342ee51cf488e8ec7e1da7d70a895f02156070f259ad2943e746`

Ambas publicadas no Docker Hub. Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

Depois do deploy:

1. Recarregar o CRM com `Ctrl+Shift+R`.
2. Abrir **Conciliação do CRM** e rodar **Corrigir classificações** uma vez.
3. Se houver contatos só com número batendo com nomes existentes, rodar **Mesclar duplicados**.
4. No Jobber Ops, revisar **Fechamentos** e confirmar cada **Job completed → Done**.
5. Conferir no dashboard se os ganhos antigos aparecem no mês do primeiro serviço.
