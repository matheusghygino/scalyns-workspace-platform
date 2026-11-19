# Fallback entre modelos Groq e troca manual — v1.13.0-rc.24

## Causa corrigida

O relatório parava quando o modelo Groq selecionado atingia o limite por modelo (`429`) ou ficava indisponível. Como a cota do Groq é aplicada por modelo, outro modelo da mesma conexão pode continuar o trabalho.

## O que mudou

### Fallback automático

- Modelos aprovados para relatórios Groq:
  - `openai/gpt-oss-20b`
  - `openai/gpt-oss-120b`
  - `qwen/qwen3.8-27b`
- A ordem começa pelo modelo atual e segue pelos demais modelos Groq aprovados.
- O fallback automático acontece em `ai_rate_limited` e `ai_model_unavailable`.
- O relatório passa a registrar o modelo que concluiu a análise.
- Cada tentativa fica registrada em `ai_report_usage` com o modelo usado.
- Itens concluídos são preservados; apenas pendentes/falhos são reprocessados.

### Troca manual e retomada

- Relatórios Groq exibem um seletor de modelo.
- Relatórios parciais, falhos ou cancelados podem ser retomados com outro modelo Groq.
- A troca é permitida durante `queued`, `collecting`, `analyzing` e `summarizing` para destravar um relatório em andamento.
- A troca de modelo é auditada em `ai.report.retry`.
- A troca entre provedores diferentes (OpenAI/DeepSeek/OpenRouter) continua fora desta versão.

### Compatibilidade

- Requisições do Qwen não enviam `response_format: json_object`, que não é suportado por esse modelo.
- OpenAI, DeepSeek e provedores compatíveis continuam usando JSON estruturado.
- HTTP 404 de provedores compatíveis é classificado como `ai_model_unavailable` para acionar o fallback.

## Migração

Nenhuma migração nova. A versão usa as tabelas da rc.23, incluindo `0061_ai_report_call_content`.

## Como testar

1. Faça o deploy da rc.24 e recarregue o CRM com `Ctrl+Shift+R`.
2. Abra **Automação → IA de comunicação → Relatórios**.
3. Gere um relatório do dia **03/11/2026**.
4. Se o modelo atingir o limite, confirme que o relatório continua e mostra outro modelo Groq.
5. Em um relatório parcial/cancelado, selecione outro modelo e use **Trocar modelo e retomar**.
6. Confira que itens concluídos foram preservados e que o modelo final aparece no relatório.
7. Opcionalmente, use `qwen/qwen3.8-27b` para validar a troca para o modelo sem JSON mode.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.24`
  - digest `sha256:be300e28585fe108b484f9300d84980f5fd0449cd48d14ecef2643899c4d014f`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.24`
  - digest `sha256:7c4b080957fd596e0514f5cbdc57ff2d4111304f6ef1ee5d3a225a7fd020da4a`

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
- `pnpm --filter @scalyns/api test`: 154 testes, 143 passando, 0 falhas, 11 integrações dependentes de banco skipadas.
- `node scripts/test-integrations.mjs --ai --browser`: 39/39, incluindo fallback automático Groq, retomada com outro modelo, PDF, plano de ação e browser.
- `node scripts/test-integration-images.mjs`: imagens rc.24 verificadas. O browser de imagem foi skipado sem `SCALYNS_PLAYWRIGHT_MODULE`; o browser real foi coberto pelo comando acima.
