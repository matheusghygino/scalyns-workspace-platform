# Monitoramento de IA e automação diária — v1.13.0-rc.18

## O que mudou

### Painel de monitoramento de IA

A página **Automações → IA de comunicação** agora mostra, antes das receitas:

- saúde das conexões de IA: verificada, ativa, requisições do dia, limite diário, tokens conhecidos, tokens reservados, requisições com uso desconhecido e custo estimado;
- fontes Quo conectadas, última sincronização e último erro;
- processos em segundo plano: fila, executando, falhas e concluídos, com as falhas recentes;
- varreduras registradas: receita, período, fuso, conversas encontradas, itens enfileirados, revisão, falhas e leads vinculados;
- detalhamento dos itens de cada varredura com link para o lead;
- análises recentes: lead, receita, modelo, estado, tokens, custo, data e erro;
- atualização automática a cada 5 segundos enquanto houver processamento e a cada 30 segundos quando estiver tudo parado;
- botão **Atualizar** e link **Abrir integrações**.

Endpoint novo: `GET /ai/monitoring`.

### Automação diária

- A receita agora tem **Janela da automação diária**:
  - **Somente o dia anterior**;
  - **Ontem + hoje**.
- A reconciliação diária usa essa janela. A varredura manual continua usando o período De/Até do diálogo.
- O agendador da reconciliação passou a depender apenas de **Reconciliação diária Quo** habilitada. Não é mais necessário habilitar também “Analisar novo conteúdo importado” para a rotina diária funcionar.
- **Analisar novo conteúdo importado** continua sendo um controle separado para o polling de novas mensagens.

## Como acompanhar uma varredura

1. Abra **Automações → IA de comunicação**.
2. Em **Monitoramento de IA**, confira:
   - **Processos em segundo plano**: se existe job na fila, executando ou com falha;
   - **Varreduras**: a execução do período escolhido e o progresso;
   - **Análises recentes**: o resultado por lead;
   - **Conexões**: saúde e consumo da LLM.
3. Clique em **Atualizar** para forçar uma leitura nova.
4. Para detalhes de uma conversa, abra o item da varredura ou acesse o lead em **IA · SMS e ligações**.

## Uso da LLM e tokens

No cartão da conexão (Groq/OpenAI/DeepSeek/OpenRouter) são exibidos:

- requisições do dia / limite diário;
- tokens conhecidos;
- tokens reservados (requisições em andamento ou com consumo desconhecido);
- custo estimado em USD;
- alerta quando existir consumo desconhecido.

O dia de orçamento é **UTC**, conforme mostrado no cartão.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.18`
  - digest `sha256:a42da3536935b0e9b82d3ef1ab79038c9ec5802a38e0fbdb469268c0a2424f85`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.18`
  - digest `sha256:4f089d0980084672b48f0565c1f8f3bc1679a2e0fa382a742e12e00f4d4437e6`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy na JSM

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=150 scalyns_api scalyns_worker
```

A migração `0057_ai_scan_window` deve aparecer no log da API. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Teste rápido do monitoramento

1. Abra **Automações → IA de comunicação**.
2. Confirme que **Monitoramento de IA** aparece no topo.
3. Confira o cartão da conexão Groq: verificado, ativo, requisições, tokens e custo.
4. Confira **Fontes Quo** e **Processos em segundo plano**.
5. Clique em **Escolher período da varredura**, confirme **Ontem + hoje** e inicie.
6. Volte ao monitoramento:
   - a varredura deve aparecer em **Varreduras**;
   - o estado deve mudar de Na fila para Executando/Concluída;
   - o contador de análises recentes deve aumentar;
   - o consumo de tokens/requisições deve refletir a execução.
7. Abra o lead e confirme a análise em **IA · SMS e ligações**.

## Teste da automação diária “dia anterior”

Na receita:

- **Reconciliação diária Quo**: habilitada;
- **Janela da automação diária**: **Somente o dia anterior**;
- **Executar às**: `02:00`;
- **Fuso horário**: `America/New_York`;
- **Habilitar esta receita para análise manual**: habilitado;
- **Analisar novo conteúdo importado**: opcional, independente da rotina diária.

No dia seguinte, a varredura deve mostrar o período `00:00–23:59` do dia anterior. Use **Atualizar** no monitoramento e confira a janela registrada.

## Verificação técnica

- `pnpm typecheck`, lint e build da API/CRM.
- `node scripts/test-integrations.mjs --ai --browser`: 25/25, incluindo a chamada real de `/ai/monitoring`, a tela de monitoramento, varredura manual, receita visual, evidências e aprovação.
- `node scripts/test-integration-images.mjs --jobber-ops` e `--email-campaigns` continuam cobrindo os fluxos operacionais.
- Migração/seed, API, sessão, CSRF, criptografia, Hub/runtime e worker validados nas imagens.
