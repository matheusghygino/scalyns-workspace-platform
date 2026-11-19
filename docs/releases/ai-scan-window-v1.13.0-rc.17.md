# Janela de varredura da IA e ajustes operacionais — v1.13.0-rc.17

## O que mudou

- A varredura da IA agora aceita um período personalizado de calendário, com data inicial e final inclusivas.
- O período é configurado no fuso da receita:
  - `Ontem + hoje`;
  - `Últimos N dias`;
  - `Datas personalizadas` (De/Até).
- O período salvo na receita é o padrão do diálogo de varredura manual.
- A reconciliação automática diária continua usando **ontem + hoje**.
- A API aceita `from`/`to` no `POST /ai/reconciliation` e rejeita períodos invertidos ou maiores que 30 dias.
- A análise agora recebe somente SMS/ligações dentro da janela escolhida, inclusive quando a conversa teve atividade posterior.
- Execuções antigas continuam funcionando com o comportamento anterior.
- O lead criado pela reconciliação fica pronto para a análise automática, sem exigir uma segunda confirmação manual.
- A IA continua proibida de retroceder etapa de lead existente.
- Menu de ações das campanhas de e-mail não é mais cortado no desktop nem nos cards mobile.
- Jobber Ops reutiliza um snapshot recente ao trocar fila/página, não recarrega a lista após cada ação e permite vincular vários itens Jobber a vários contatos/leads existentes, com um destino por item.

## Migração

Última migração: `0057_ai_scan_window`.

Ela adiciona a janela da execução (`ai_reconciliation_runs.window_start/window_end`) e a janela de contexto da análise (`ai_analyses.source_start/source_end`). A API aplica a migração automaticamente ao subir.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.17`
  - digest `sha256:03d6d85aab9173b2a6276dae617cc7b9469e8b948b135b65613528db6a477fcc`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.17`
  - digest `sha256:6766411852914eeca96e85f4d40a742bfe24cec42f6a7606d5f547f708ad79cc`

Os manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` já apontam para a rc.17.

## Deploy na JSM

No diretório do `docker-compose.yml` da JSM:

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=150 scalyns_api scalyns_worker
```

Confirme no log da API que a migração `0057_ai_scan_window` foi aplicada. Depois, recarregue o CRM com `Ctrl+Shift+R`.

Pré-requisitos:

- `INTEGRATION_RUNTIME_ENABLED=true`;
- worker ativo;
- conexão Groq testada em **Integrações → Groq**;
- permissões `ai.read`, `ai.analyze` e `ai.apply` concedidas ao CRM;
- canais Quo autorizados na receita.

## Guia de teste

### 1. IA — resumo de SMS e ligações

1. Abra **Automações → IA de comunicação**.
2. Edite a receita de resumo.
3. Em **Dias recentes / Contexto da análise individual**, mantenha um valor que cubra o teste.
4. Em **Janela da varredura manual**, escolha **Ontem + hoje** e salve.
5. Clique em **Escolher período da varredura**.
6. Confira **De**, **Até**, fuso e quantidade de dias; clique em **Iniciar varredura**.
7. Aguarde a mensagem de varredura enfileirada e o processamento do worker.
8. Abra o lead pelo painel **IA · SMS e ligações**.
9. Confirme resumo, pontos cruciais, evidências e próximos passos.
10. Em modo **Somente resumo**, confirme que nenhuma etapa foi alterada.

Resultado esperado: resumo dentro do período escolhido, sem movimentação de etapa.

### 2. IA — qualificação de campos

1. Crie/edite uma receita de qualificação.
2. Autorize apenas os campos que a JSM realmente usa.
3. Execute uma varredura de **ontem + hoje**.
4. Abra a análise e confira os campos propostos e as evidências.
5. Aprove ou edite manualmente os valores.
6. Verifique o campo atualizado no lead.

Resultado esperado: campos só mudam após revisão; valores humanos não são sobrescritos.

### 3. IA — avanço de etapa

1. Configure as transições permitidas ou o mapeamento de outcome para etapa.
2. Use uma conversa com evidência explícita de avanço.
3. Execute a varredura.
4. Confira a etapa sugerida e a evidência.
5. Em **Automático limitado**, confirme que a etapa só avança com evidência direta, confiança suficiente e sem ambiguidade.
6. Teste uma varredura de um período antigo em um lead já avançado.

Resultado esperado: a IA pode resumir e sugerir, mas não retrocede a etapa e não usa evidência anterior à última movimentação para mover o lead automaticamente.

### 4. IA — planner de atividades e demandas

1. Habilite **Atividades** e/ou **Solicitações operacionais** na receita.
2. Execute uma varredura com uma conversa que contenha um pedido claro.
3. Abra o painel de IA e confira a atividade ou demanda proposta.
4. Edite o texto, responsável, prazo ou status quando necessário.
5. Aplique e confira o registro criado/atualizado no lead.

Resultado esperado: criação e atualização com proveniência, sem duplicação ao aprovar novamente.

### 5. IA — período personalizado e limites

1. Edite a receita e escolha **Datas personalizadas**.
2. Salve um período de teste e clique em **Escolher período da varredura**.
3. Confirme que o diálogo abre preenchido com as datas salvas.
4. Altere **De/Até** manualmente e inicie.
5. Teste uma data inicial maior que a final: o botão deve ficar bloqueado.
6. Teste um intervalo maior que 30 dias: deve ser rejeitado.
7. Teste uma conversa antiga com mensagem dentro do período e atividade mais recente fora dele.

Resultado esperado: a conversa entra quando existe SMS/ligação dentro do período; o conteúdo enviado ao modelo não inclui mensagens fora da janela.

### 6. IA — reconciliação automática diária

1. Na receita, habilite **Reconciliação diária Quo**.
2. Configure horário e fuso.
3. Mantenha a janela automática em **ontem + hoje**.
4. Aguarde o horário ou execute uma varredura manual para validar o mesmo fluxo.
5. Confira o histórico/log da execução e a janela registrada.

Resultado esperado: a rotina diária varre ontem + hoje, sem usar a janela personalizada manual.

### 7. E-mail marketing — menu de ações

1. Abra **Marketing → E-mail marketing → Campanhas**.
2. Clique nos três pontos de uma campanha, inclusive da última linha.
3. Confira se **Ver relatório**, **Duplicar** e **Arquivar** aparecem completos.
4. Repita em 390 px de largura, nos cards mobile.
5. Teste **Duplicar** em uma campanha de teste e confirme o rascunho criado.

Resultado esperado: menu não é cortado e todas as ações ficam clicáveis no desktop e no mobile.

### 8. Jobber Ops — navegação e cache

1. Abra **Jobber Ops**.
2. Alterne entre **Contatos**, **Leads**, **Etapas** e outras filas várias vezes.
3. Confirme que a tela não recalcula tudo a cada troca imediata.
4. Clique em **Atualizar** para forçar uma varredura nova.
5. Faça uma sincronização Jobber e abra a tela novamente.

Resultado esperado: trocas usam snapshot recente; **Atualizar** força recálculo; sincronização nova invalida o snapshot.

### 9. Jobber Ops — vínculo em lote

1. Selecione vários clientes Jobber na fila **Contatos**.
2. Clique em **Vincular selecionados a registros existentes**.
3. Pesquise e adicione dois contatos do CRM.
4. Confira a seção **Associar cada item** e ajuste o contato de cada item.
5. Confirme.
6. Repita na fila **Leads** com dois leads existentes.
7. Confirme que os itens saíram das pendências, sem criar duplicatas.
8. Verifique o **Histórico conciliado** após clicar em **Atualizar**.

Resultado esperado: cada item Jobber é vinculado ao registro escolhido; vínculo ao mesmo registro também funciona quando um único contato/lead é selecionado.

### 10. Jobber Ops — falhas e retentativa

1. Execute um lote em que um item falhe.
2. Confirme que os sucessos saem e o item com falha permanece selecionado.
3. Leia a mensagem e use **Resolver correspondência** ou tente novamente.

Resultado esperado: falhas não somem e podem ser corrigidas sem refazer os itens concluídos.

## Verificação técnica executada

- `pnpm typecheck`, lint da API e do CRM.
- `node scripts/test-integrations.mjs --ai --browser`: 25/25, incluindo janela personalizada, receita visual, vínculo, evidências e aprovação.
- `node scripts/test-integration-images.mjs --jobber-ops`: 4 combinações de idioma/tema, 320–1920 px.
- `node scripts/test-integration-images.mjs --email-campaigns`: menu desktop/mobile em 4 combinações.
- Migração/seed, API, sessão, CSRF, criptografia, Integration Hub, runtime e worker validados nas imagens.
