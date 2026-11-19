# Normalização das respostas do DeepSeek — v1.13.0-rc.26

## Objetivo

O DeepSeek Chat é o principal modelo de integração dos relatórios. O JSON mode dele não garante o schema, então o backend agora normaliza, repara e preserva o máximo possível da resposta antes de validar.

## O que mudou

### Respostas de itens

- Campos extras são ignorados.
- `fields`, `actions` e `criticalPoints` ausentes ou nulos viram listas vazias.
- Tipos simples são normalizados:
  - `topics` em texto vira lista;
  - `dialogue` em texto vira booleano;
  - `outcomes` inválidos são descartados;
  - `dueAt` inválido vira `null`;
  - valores numéricos/booleanos de campos viram texto quando necessário.
- Uma citação com `sourceId` errado é remapeada se o trecho existir em outra fonte do mesmo atendimento.
- Citações inexistentes são removidas.
- Ações, campos e pontos críticos que perdem todas as evidências válidas são descartados, sem derrubar o item inteiro.
- Se nenhuma evidência válida sobrar, o item vira “sem conteúdo acionável” e recebe o aviso `ai_evidence_fallback`.

### Consolidação final

- Campos extras são ignorados.
- `sections` e `itemIds` são normalizados.
- IDs de itens inexistentes são removidos.
- Se a narrativa final ainda não passar, o relatório usa um resumo determinístico dos achados validados e recebe o aviso `ai_report_narrative_fallback`.
- Nesses casos o relatório termina como **Parcial**, não como **Falhou**.

### Parser do DeepSeek

- Aceita JSON puro.
- Aceita JSON dentro de bloco Markdown com ```json.
- Aceita JSON cercado por texto introdutório.

### Prompt

- Reforça que toda citação deve ser substring exata da mesma fonte.
- Reforça que `actions`, `fields` e `criticalPoints` só podem usar IDs presentes em `evidence`.
- Quando não há prova, o modelo deve retornar listas vazias, sem inventar citação.

## Migração

Nenhuma migração nova. A versão usa `0062_ai_report_crm_actions` da rc.25.

## Como testar

1. Faça o deploy da rc.26 e recarregue o CRM com `Ctrl+Shift+R`.
2. Abra o relatório que falhou em **03/11/2026**.
3. Use **Retomar falhas**.
4. Confirme que o relatório conclui como **Parcial** ou **Pronto**, sem `ai_report_output_invalid`.
5. Verifique se os itens de ligação sem conteúdo aparecem com o aviso de evidência não validada, sem ações de CRM inventadas.
6. Revise o **Plano de ação** e aplique somente as ações com evidência válida.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.26`
  - digest `sha256:2b26c0d373ce79bf837ab32263b4695d70269d855bad5df2a90509e064a2d4b8`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.26`
  - digest `sha256:e2197c02fb548006ee06056666ffd56d4c6c3c8a329068c013a6f9930329ff87`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

Não há migração nova. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Verificação

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 157 testes, 146 passando, 0 falhas, 11 skips.
- `node scripts/test-integrations.mjs --ai --browser`: 40/40.
- `node scripts/test-integration-images.mjs`: imagens rc.26 verificadas.
