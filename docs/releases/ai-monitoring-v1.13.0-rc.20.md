# Correção da fila de reconciliação e teste direto da LLM — v1.13.0-rc.20

Esta versão corrige a causa real das varreduras presas em **Na fila** e adiciona um teste direto da LLM, sem Quo, receita ou worker.

## Causa encontrada na JSM

O job `ai.reconciliation` da varredura de 03/11 23:30 estava em `running`, mas com **162 tentativas e 161 falhas**, preso em um ciclo:

1. O worker iniciava a reconciliação.
2. A reconciliação sincronizava o Quo antes de marcar a run como `running`.
3. Essa sincronização levava cerca de **170 segundos**.
4. O lease do job expirava em **120 segundos**.
5. Ao tentar gravar o resultado, o worker perdia o lease, não finalizava o job e ele era retomado no próximo poll.
6. A run permanecia `pending`, exibida como **Na fila** para sempre.

Além disso, a rotina diária não estava ativa: o checkbox **“Executar uma vez por dia”** estava desmarcado. O horário `22:31` não foi agendado. O `02:00–01:59` exibido é apenas a janela de datas no fuso `America/New_York`.

## Correções

### Fila de reconciliação

- A run agora é marcada como `running` **antes** da sincronização Quo.
- A sincronização Quo usou os hooks de execução do job, renovando o lease entre páginas e requisições.
- Se o Quo já estiver sincronizando na lane agendada, a reconciliação usa o snapshot atual em vez de falhar.
- Se a última sincronização Quo tiver menos de 2 minutos, ela é reaproveitada.
- A sincronização de contatos no caminho da reconciliação foi reduzida para 2 páginas.
- Jobs de reconciliação que já passaram do limite de falhas não ficam mais em loop.
- Migração `0059_ai_reconciliation_lease_repair`:
  - limpa o lease do conector;
  - devolve jobs presos em `running` com falhas acima do limite para `retry`;
  - zera as falhas para que o job possa concluir.

O job que estava preso na JSM deve ser retomado automaticamente após o deploy. Se você não quiser mais essa varredura, use **Cancelar varredura** no monitoramento.

### Teste direto da LLM

Novo botão **Testar LLM agora** em cada cartão de conexão do monitoramento.

- Faz uma chamada direta ao provedor configurado (Groq, OpenAI, DeepSeek ou OpenRouter).
- Não usa Quo, receita, fila ou worker.
- Mostra na tela:
  - sucesso ou erro;
  - latência;
  - modelo;
  - tokens consumidos;
  - resposta retornada.
- Endpoint novo: `POST /ai/connections/:id/test-inference`.

### Status do worker e da fila

O painel agora mostra:

- **Worker ativo**, **Worker processando** ou **Worker sem contato há X**;
- alerta quando o worker não contata a API por mais de 2 minutos;
- alerta quando o worker ainda não contatou a API desde o reinício;
- o teste direto da LLM para separar problema de credencial/modelo de problema de fila/Quo.

### Rotina diária

- Horário e fuso ficam desabilitados quando **“Executar uma vez por dia”** está desmarcado.
- A tela mostra explicitamente **“Execução diária desativada”**.
- O selo da receita mostra **Diária às HH:MM · fuso** quando ativa.
- **Executar varredura agora** continua sendo a ação imediata, independente do horário diário.

## Como testar na JSM

1. Faça o deploy da rc.20.
2. Abra **Automações → IA de comunicação**.
3. Confira o status do worker no topo do monitoramento.
4. Clique em **Testar LLM agora** no cartão da Groq.
   - Deve aparecer latência, modelo, tokens e `SCALYNS_OK`.
5. Se quiser testar a varredura, clique em **Executar varredura agora**, escolha um período curto e confirme.
6. Acompanhe o estado mudar para **Executando** e depois **Concluída**.
7. Se a varredura antiga retomar e você não quiser processá-la, clique em **Cancelar varredura**.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.20`
  - digest `sha256:3e0a767ab698732d650d6705a115cbd19610689c488b129defbbbb1bdc657e7e`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.20`
  - digest `sha256:32089fd1063845910d97d47246737d7f455c15243fac3efc110bb21abfd7d2ef`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_worker
docker compose logs --tail=200 scalyns_api
```

A migração `0059_ai_reconciliation_lease_repair` deve aparecer no log da API. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Verificação técnica

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 139 testes executados, 0 falhas.
- `node scripts/test-integrations.mjs --ai --browser`: 27/27, incluindo teste direto da LLM no navegador, status do worker, receita visual, varredura manual, cancelamento e aprovação.
- `node scripts/test-integration-images.mjs`: migrações, API, sessão/CSRF, criptografia, Hub/runtime, CRM/Workspace e worker nas imagens rc.20.
- Bundle verificado com **Testar LLM agora**, **Worker processando** e sem mojibake.
