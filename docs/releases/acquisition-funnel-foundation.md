# Generic acquisition funnel and Google Local Services — foundation

## Objetivo

As integrações nativas precisam ser genéricas (serviços em geral, não apenas limpeza) e capazes de responder, por fonte de aquisição, **quantos leads chegaram e quantos fecharam** — inclusive leads que nunca entraram no CRM, no Jobber ou no Quo (especialmente os do Google Local Services).

## O que foi entregue

### Modelo genérico de aquisição

- Nova tabela `acquisition_leads` (fonte-agnóstica): um fato de "lead chegou" por canal (`google_ads`, `google_local_services`, `quo`, `jobber`), com data de chegada externa, identificadores de contato, status (`arrived`, `qualified`, `won`, `lost`), data de ganho, valor e vínculo com contato/lead do CRM.
- Tabela `acquisition_sync_state` para continuidade de importação por fonte.
- Migração `0052_acquisition_funnel`, aditiva e coberta por teste de upgrade (re-aplicável sem duplicação).

### Reconciliação e resumo

- `acquisition.service.ts`: importa fatos de aquisição, reconcilia por telefone/e-mail contra o CRM (contato → lead ganho/aberto) e produz o resumo por fonte: chegados, fechados, perdidos, abertos, sem correspondência, taxa de match e taxa de fechamento.
- Rotas `GET /acquisition/summary` e `POST /acquisition/reconcile`.

### Google Local Services

- Conector `google_local_services` no registry, na central do CRM e no catálogo de integrações.
- Capability `local_services.read`.
- Provider defensivo para a Partner API (`detailedLeadReports:search`), com parser tolerante a múltiplos formatos e teste unitário.
- `syncGoogleLocalServices` importa os leads para o funil de aquisição (BOOKED → won, DECLINED → lost).
- Escopo OAuth próprio (`.../auth/localservices`).

### Analytics

- Dataset interno `acquisition_funnel` com métricas `acquisition_leads_arrived`, `acquisition_leads_closed`, `acquisition_match_rate`, `acquisition_closed_rate` e `acquisition_by_source`.

## Validação

- `node --import tsx/esm --test apps/api/src/modules/connectors/providers/google-local-services.provider.test.ts`
- `node scripts/test-integrations.mjs --acquisition`
- `node scripts/test-integrations.mjs`
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`

## Não incluído ainda

- Migração dos 3.039 leads existentes para o novo fluxo e a reclassificação automática (Sales/carteira/Re-engagement) — depende do motor de classificação configurável.
- Surface de UI: os dados de `acquisition_funnel` ainda não têm widgets nativos no Dashboard nem painel de comparação visual.
- Google Ads por identidade de lead (hoje fornece conversões agregadas; a comparação "chegou vs fechou" de Ads fica no nível de métrica até haver lead-level/offline conversions).

Próximos passos sugeridos: motor de classificação configurável (modelos por vertical), widgets nativos do funil de aquisição e recuperação em lote dos registros antigos.
