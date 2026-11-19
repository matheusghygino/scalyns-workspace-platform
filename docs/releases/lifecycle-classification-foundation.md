# Customer lifecycle classification and native pipelines — foundation

## Objetivo

Integrações nativas genéricas (serviços em geral, não uma vertical específica) com três pipelines padrão, motor de classificação configurável e reclassificação dos registros já importados — sem distorcer os relatórios históricos.

## Entregue

### Pipelines nativos genéricos

`seedDefaultPipelines`/`seedNativePipelines` agora provisionam **três pipelines idempotentes** para empresas novas e existentes, com chaves estáveis para integrações e análises:

- `sales` — Sales — New business (padrão): `new`, `contacted`, `quote`, `service_scheduled`, `won`, `lost`.
- `follow_up` — Follow-up — Client portfolio: `active`, `service_scheduled`, `recurring`, `follow_up`.
- `re_engagement` — Re-engagement — Reactivation: `eligible`, `contacted`, `responded`, `return_scheduled`, `reactivated`, `closed`.

Etapas existentes são preservadas por chave; a criação é aditiva e a criação de workspace passa a provisionar os três.

### Motor de classificação (genérico)

`lifecycle.model.ts` (puro e testado) deriva fatos de ciclo de vida de eventos de serviço neutros (`scheduled`, `completed`, `invoiced`, `paid`, `contact`) e classifica:

- Cliente ativo → `follow_up` (recorrente / próximo serviço marcado / ativo).
- Cliente inativo sem agendamento futuro → `re_engagement/eligible`.
- Prospecto com serviço futuro → `sales/service_scheduled`.
- Contato sem evidência comercial → permanece sem cartão de carteira.

Regras genéricas: **serviço concluído** = visita concluída (ou job concluído sem visitas); valor atribuído por job, sem multiplicar por visita; recorrência por cadência observada; inatividade por último serviço/contato real + ausência de agendamento futuro.

### Coleta de evidências

`lifecycle.events.ts` monta eventos a partir de Jobber (jobs, visitas, faturas) e Quo (mensagens/ligações), evitando dupla contagem de job+visita e não tratando conversa como serviço.

### Configuração e reconciliação

- Tabela `lifecycle_configs` (por workspace): `inactiveDays`, `cadenceToleranceDays`, `recurringIntervalMinDays`, `recurringIntervalMaxDays`.
- Rotas `GET/PATCH /lifecycle/config` e `POST /lifecycle/reconcile`.
- `reconcileCustomerLifecycle`: cria/move o **cartão de cliente** em Follow-up/Re-engagement, enriquece fatos (`lifecycleFirstServiceAt`, `lastServiceAt`, `nextServiceAt`, `serviceCount`, `recurring`, `completedValue`, …) e corrige títulos de oportunidades Sales que nasceram como telefone — **preservando a venda original em Sales**.

### Migrações

- `0052_acquisition_funnel` (aquisição genérica + Google Local Services, etapa anterior).
- `0053_lifecycle_config`.

### Fechamentos incluídos

- **Worker periódico**: novo job `POST /internal/jobs/lifecycle-reconcile` executa `reconcileDueLifecycle`, que reclassifica as empresas com Quo/Jobber ativos usando um ator com permissões de integração e leads. O worker o chama no laço principal. Reexecutar é idempotente (não duplica cartões).
- **Automação Quo corrigida**: a importação da agenda agora **só enriquece contatos** e nunca cria lead a partir do diretório. Uma **interação recebida real** (SMS/ligação) é que qualifica uma oportunidade de Sales, com `created_at` = data da interação (retrospectivo), evitando o pico artificial de "novos leads" no dia da importação.

## Validação

- `node --import tsx/esm --test apps/api/src/modules/lifecycle/lifecycle.model.test.ts`
- `node scripts/test-integrations.mjs --lifecycle` (inclui o job periódico do worker)
- `node scripts/test-integrations.mjs --acquisition`
- `node scripts/test-integrations.mjs --communications` (26 cenários; inclui diretório sem lead e inbound qualificando oportunidade retroativa)
- `node scripts/test-integrations.mjs` (Hub), `--jobber`, `--ai`, `--runtime`
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`

## Não incluído ainda (próximos passos)

- Migração automática dos **3.039 leads** já existentes: o job periódico reclassifica continuamente, mas a limpeza pontual da base histórica pode ser executada chamando `POST /lifecycle/reconcile`; não há confirmação de que ela já foi executada em produção.
- UI: painel visual dos três pipelines e configuração de limites no CRM (próximo item, com o item 2 de Dashboard).
