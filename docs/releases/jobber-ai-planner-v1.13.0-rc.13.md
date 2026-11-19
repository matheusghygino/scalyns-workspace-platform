# Jobber Ops, Google Local Services e planner IA — v1.13.0-rc.13

## Entrega

### Jobber Ops

- Contatos criados/vinculados e serviços conciliados saem das filas de pendências.
- Correspondências mostra apenas informação Jobber ainda não consumida. O botão **Histórico conciliado** abre registros resolvidos, sem ações de criação/reconciliação.
- Movimentar o mesmo lead por outro job ou pelo ciclo de vida não reabre um job já tratado. Alterações no job ou nas visitas importadas reabrem a revisão correspondente.
- Filtragem ocorre antes do limite de 50 por fila, considerando todos os registros importados; os primeiros 500 resolvidos não escondem pendências posteriores.
- A tela remove os sucessos confirmados, conserva falhas para retentativa e recarrega o servidor sem cache. F5 mantém a resolução.

### Google Local Services

Contrato conferido no discovery oficial `localservices:v1`, revisão `20260917`: <https://localservices.googleapis.com/$discovery/rest?version=v1>.

- OAuth usa `https://www.googleapis.com/auth/adwords`.
- Relatório usa `GET /v1/detailedLeadReports:search`, com `manager_customer_id`, datas em parâmetros e `pageToken`.
- Campos normalizados: `googleAdsLeadId`, `leadCreationTimestamp`, `phoneLead`, `messageLead`, `bookingLead` e `accountId`.
- Configurar **Manager (MCC) ID** e **customer account ID**. Somente a conta cliente selecionada entra no workspace; todas as páginas são importadas.
- Refresh OAuth usa as credenciais da API. Reimportar preserva correspondência e fechamento já conciliados no CRM.
- Cobrança de lead ou booking não é venda ganha. O fechamento vem da correspondência com o CRM.
- O compose JSM passou a ler `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` do `.env`.

**Conexões Google Local Services existentes precisam de nova autorização OAuth**, pois o escopo anterior era incorreto. A API de relatórios exige conta gerenciadora vinculada à conta Local Services e usuário Google com acesso a ambas.

### Planner Quo + LLM

Novo modelo em **Automações → IA de comunicação → Planejar atividades e solicitações**:

1. Selecione provedor IA, conexão/números Quo, fontes e pipeline.
2. Escolha campos e transições abertas autorizadas.
3. Habilite propostas de atividades e solicitações.
4. Para solicitações, escolha um quadro existente com permissão de criação.
5. Salve em **Revisão humana** e habilite a receita.
6. No Inbox, confirme o vínculo conversa/lead e solicite análise.
7. Confira resumo, pontos cruciais e citações. Edite título, detalhes, tipo/prioridade e prazo opcional; marque apenas as propostas desejadas e aprove.

As criações usam os serviços de domínio, permissões atuais, vínculo ao lead/contato e proveniência da análise/conversa. Atividades ficam com quem aprova; solicitações usam o quadro configurado e começam como `new`. A aplicação, o registro de deduplicação e a auditoria pertencem à mesma transação. Aprovações concorrentes e reanálises da mesma ação/evidência não duplicam registros.

### Automático limitado

- Ativação explícita por receita, em modo **Automático limitado**, com confiança mínima configurável a partir de 90%.
- Atividades: somente ligação (`call_customer`/`call`) ou tarefa de preparar/enviar orçamento (`send_quote`/`task` ou `email_followup`), sem prazo e sem sincronização com agenda. Responsável é a pessoa que configurou a receita, exibida como “para mim” na configuração.
- Solicitações de trabalho, atividades com prazo, reuniões/visitas, baixa confiança, conteúdo incompleto ou ambíguo ficam para revisão.
- Pipeline: apenas avanços entre etapas abertas explicitamente autorizadas; ganho/perda nunca são aplicados automaticamente, inclusive na reconciliação noturna.
- Campos: somente vazios e não numéricos; valores humanos não são sobrescritos automaticamente.
- Quando parte do plano é automática, o restante continua revisável, sem reaplicar o que já foi executado.

## Instalação

Imagens API/worker e CRM: `v1.13.0-rc.13`.

Publicadas para `linux/amd64`, com digests confirmados no Docker Hub:

- `matheushygino/scalyns-api:v1.13.0-rc.13`: `sha256:18b3c8ab28ed42d122849d7616d3dc36b6bef4da77e921e5992a8a5416f00ee7`.
- `matheushygino/scalyns-crm-web:v1.13.0-rc.13`: `sha256:d0abb00a58a2bddcf8309f7178a89425e11e94d8269ec156d0d700a967a83c30`.

Migração aditiva: `0054_ai_action_planner` (tabela `ai_action_applications`). Os manifests JSM/Scalyns CRM executam migrator e seed na inicialização da API.

Depois de atualizar as tags do compose do servidor:

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=80 scalyns_api scalyns_worker
```

Requisitos da IA: `INTEGRATION_RUNTIME_ENABLED=true`, worker ativo, provedor testado com grants `ai.read`, `ai.analyze`, `ai.apply`; Quo com `communications.read`, `communications.sync`, `communications.analyze`; vínculo confirmado e receita habilitada. Transcrições/resumos dependem da disponibilidade na conta Quo.

## Verificação

- `pnpm typecheck`.
- Lint da API e do CRM (CRM com avisos legados, zero erros).
- `node scripts/test-integrations.mjs --jobber --browser`: criação, reconciliação, alteração de origem, remoção da fila, histórico e F5 com navegador/API/PostgreSQL reais.
- `node scripts/test-integrations.mjs --ai --browser`: planner, revisão editada, referências criadas, F5, concorrência, dedupe entre análises, rollback de auditoria, permissões, automático parcial e bloqueio de prazos/baixa confiança/ganho automático.
- Hub: OAuth Local Services, GET e payload oficial, paginação, isolamento da conta, refresh do token e reimportação.
- Regressões de Quo, runtime Jobber, aquisição e ciclo de vida.
- `node scripts/test-integration-images.mjs` com Chrome: migração/seed, tabela do planner, API, worker, integração, aquisição e novo modelo visual no CRM empacotado.

Fornecedores nos testes são sintéticos; autorização e qualidade dos resultados nas contas reais são verificadas pela instalação com as credenciais do cliente.
