# Progresso — integrações compartilhadas

Atualização: 29/10/2026. Estados: **concluído**, **parcial**, **bloqueado**, **não iniciado**.

| Fase | Estado | Evidência/pendência |
| --- | --- | --- |
| 1 Auditoria e contratos | parcial | Auditoria e fontes registradas em `architecture.md` e `external-contracts.md`; homologação por conta ainda pendente. |
| 2 Integration Core | parcial | Incremento 2.1 concluído e verificado abaixo. Generalização de conexões individuais, múltiplas contas, identidade externa completa e rotação da chave criptográfica ainda pendentes. |
| Incremento 2.1 — administração compartilhada | concluído | API, migração, UI Workspace/CRM, grants efetivos, credenciais e ciclo de vida com testes PostgreSQL/HTTP/navegador aprovados. |
| 3 Eventos e infraestrutura | parcial | Incremento 3.1 implementado: jobs/eventos/tentativas persistentes, executor Jobber compatível, leases/checkpoints e monitoramento. Webhooks externos, outbox de domínio e migração dos efeitos de ganho ainda pendentes. |
| Incremento 3.1 — runtime Jobber | concluído | Testes HTTP/PostgreSQL e navegador do runtime aprovados. Imagens candidatas construídas/verificadas/exportadas; detalhes em `runtime.md` e release RC. |
| Imagens de infraestrutura 3.1 | concluído | CRM/API `1.10.0-rc.1`, Workspace `1.8.0-rc.1`; bundle anterior preservado. Implantação JSM não executada. |
| Imagens de IA 7.1 | concluído | CRM/API `1.11.0-rc.1`, Workspace `1.9.0-rc.1`; build/smoke/exportação aprovados. Manifesto `deploy/integrations-test/images.communication-ai-rc1.json`. |
| Correção de catálogo OpenAI | concluído | CRM `1.11.1-rc.1`: catálogo orientado pela API, categoria IA, card e tutorial de OpenAI, conexão encaminhada ao Hub e links corrigidos. Publicada e verificada em navegador; API inalterada. Manifesto `images.openai-catalog-rc1.json`. |
| 4 Quo e chamadas perdidas | parcial | Conteúdo de chamadas para IA e vínculo humano preservado na reimportação entregues no 7.1; audiência por time/canal, webhook, paginação integral e receita de chamadas perdidas ainda pendentes. |
| 5 Google LSA | não iniciado | Contrato público consultado; não há importador LSA. |
| 6 Jobber/quotes/ERP | não iniciado | Importações/projeções legadas existentes; quotes e novo consumo ERP pendentes. |
| 7 Primeiro fluxo IA | parcial | Incremento 7.1 implementado/testado: OpenAI, SMS/conteúdo Quo disponível, receitas visuais, evidências, revisão e aplicação CRM limitada. Homologação real/avaliação qualitativa pendentes. |
| Incremento 7.1 — Quo + OpenAI | concluído | 17 testes PostgreSQL/HTTP/navegador aprovados; guia em `communication-ai.md`. Imagens/bundle verificados, separados da RC de infraestrutura. |
| 8 Demais provedores IA | não iniciado | Anthropic/Gemini dependem do primeiro fluxo e homologação. |
| 9 Biblioteca/editor/extensões | parcial | Incremento 9.1: motor durável, gatilhos, condições, ações, modelos, construtor guiado e canvas. Espera/agendamento/ramificação, simulação, editor de arestas e versionamento visual ainda pendentes; executor legado preservado. |
| Incremento 9.1 — Workflows B1.1 | concluído | 8 testes PostgreSQL/HTTP/navegador aprovados; regressões Core/runtime/IA/financeiro/analytics/demos aprovadas. Imagens CRM/API `1.12.0-rc.1` construídas, verificadas e publicadas. Guia em `workflows.md`. |
| 10 Operação comercial | não iniciado | Daily Tasks, Owner Review e novos indicadores/resumo pendentes. |
| 11 Consolidação | não iniciado | Regressões e validação final por entrega. |
| Homologação externa | bloqueado | Requer acesso autorizado às contas, scopes/planos e chamadas reais explicitamente autorizadas. |

## Verificações — histórico do incremento 2.1

- Referência inicial: `pnpm --filter @scalyns/api... build` — passou antes das alterações deste incremento.
- `pnpm build` — passou em todos os targets de build (21 tarefas).
- `pnpm typecheck` — passou (29 tarefas, incluindo dependências).
- `pnpm lint` — passou sem erros. Persistem 83 avisos no CRM e 5 no ERP, em arquivos/componentes legados, principalmente hooks/fast-refresh.
- `pnpm test` — passou: API com 110 aprovados e 4 skips de suítes que exigem banco; ERP domain 7, ERP web 18 e Portal 8 aprovados. As suítes com banco foram executadas separadamente.
- `pnpm --filter @scalyns/api... build` + `node scripts/test-integrations.mjs --browser` — **14 testes aprovados, nenhum skip**, na última verificação. Equivale ao fluxo do comando `test:integrations:browser`, com assets web já construídos e variáveis locais do Playwright configuradas.
- `node scripts/test-erp-financial.mjs` — 14 aprovados, banco descartável e migrator completo.
- `node scripts/test-erp-financial.mjs apps/api/src/modules/erp/erp.dashboard.integration.test.ts` — 8 aprovados.
- `node scripts/test-erp-financial.mjs apps/api/src/modules/demo/demo.integration.test.ts` — 8 aprovados.
- `pnpm exec eslint apps/api/src/modules/integrations apps/api/src/modules/sms-marketing/sms-marketing.service.ts scripts/test-integrations.mjs scripts/integration-browser-checks.mjs scripts/backfill-integration-secrets.mjs` — passou sem avisos/erros nos alvos.
- `git diff --check` — sem erros de whitespace; o Git emitiu avisos de normalização CRLF/LF em arquivos já existentes.
- Nenhum deploy de produção, migração em base real, envio comercial ou operação financeira executados.

### Natureza e cobertura dos testes

API HTTP e PostgreSQL são reais, locais e descartáveis. A suíte aplica o SQL anterior, insere dados legados e aplica `0045`; verifica preservação e backfill. Os transportes Quo/Google são sintéticos e requisições externas inesperadas são rejeitadas. Os testes de browser usam os builds reais do Portal/CRM e a mesma API local.

Cobertura do incremento: isolamento e manipulação de IDs, FK composta de workspace, administrador vs role personalizada ampla, CSRF, catálogo indisponível, grants/consumidores/apps desabilitados, leitura antes do cache de analytics, sigilo de respostas/logs, backfill idempotente, edição concorrente, rollback com falha de auditoria, teste Quo correndo com desconexão, teste obrigatório de chave nova e canais incompatíveis, nonce OAuth de sessão/uso único/expiração/invalidação, assinatura Slack vinculada à instalação, propriedade individual do Calendar e deferimento durável de jobs Calendar/SMS sem consumir tentativas administrativas.

Navegador: pt-BR/claro e en/escuro; larguras 320/768/1440 px; filtros/estado vazio/erro; credencial não retornada; grants, teste somente leitura e pausa/retomada; teclado e restauração de foco; mesma administração pelo CRM. Não equivale a homologação de fornecedores nem a auditoria completa de leitores de tela/contraste.

Problemas encontrados nos checks e corrigidos: correlação SQL ambígua na consulta de grant do Calendar, narrowing de tuple no frontend e configuração do diretório do navegador local do Playwright. A revisão também corrigiu assinatura Slack aceita de outra instalação e o consumo indevido de tentativas SMS quando o bloqueio é administrativo.

## Implementações efetivas do incremento 2.1

- Administração compartilhada em **Workspace → Integrações**, reutilizada em **CRM → Integrações → Conexões compartilhadas e permissões de aplicativos**.
- Catálogo, filtros, conexão, campos de credenciais protegidos, OAuth, teste Quo explícito somente leitura, grants CRM, pausa/retomada, desconexão com histórico preservado, atividade administrativa e ajuda bilíngue.
- Estados de credencial e sincronização separados, sem considerar autorização como importação bem-sucedida.
- Rotas administrativas antigas passam pelas mesmas regras, mantendo configuração comercial no CRM.
- Google/Meta OAuth gravam tokens criptografados; leitores Google aceitam valores novos e legados e criptografam renovação. Chave ausente impede gravação de segredos.
- Estado OAuth persistido por hash, vinculado à sessão/membership, com expiração, consumo único e versão; callbacks não restauram uma conexão alterada durante a requisição.
- Assinatura de eventos Slack vinculada à instalação resolvida. Conexões governadas pelo Hub exigem capacidades reais e app habilitado; Calendar exclusivamente por env mantém o caminho legado, conforme a documentação operacional.
- Pausa/revogação não transforma itens pendentes Calendar/SMS em falha de processamento por esgotamento de tentativas.
- Flag `INTEGRATION_HUB_ENABLED` para rollout e backfill operacional explícito com dry-run.

### Componentes e arquivos

Reaproveitados: `connector_configs`, `oauth_tokens`, conectores e serviços de domínio existentes, memberships/RBAC/CSRF, auditoria, fila Calendar, jobs SMS, SDK HTTP, AppShell/Overlay/primitivos/temas e internacionalização. Acrescentadas apenas dependências internas de contratos, sem biblioteca/broker externo novo.

Principais artefatos:

- `apps/api/src/modules/integrations/`: catálogo de capacidades, política, ciclo de vida, credenciais, OAuth, API/DTOs, backfill e testes.
- `packages/db/migrations/0045_integration_hub_core.sql` e schema de conectores: metadados, teste requerido, grants, estados OAuth, índices e vínculos compostos de workspace. Journal acrescentado, sem renumerar migrações antigas.
- `packages/api-contracts/src/integrations.ts`, `packages/sdk/src/integrations.ts` e `packages/ui/src/integration-hub.tsx`.
- Entradas em `apps/platform-web/src/app.tsx` e na área de integrações do CRM; controles aplicados nos consumidores existentes da API.
- `scripts/backfill-integration-secrets.mjs`, `scripts/test-integrations.mjs` e `scripts/integration-browser-checks.mjs`.
- `architecture.md`, `external-contracts.md`, `operations.md` e `user-guide.md` neste diretório.

### Configuração, validação e implantação

Necessário aplicar a migration no ambiente autorizado antes de executar a nova API. Configurar a chave de criptografia existente, `WORKSPACE_PUBLIC_URL` para retorno OAuth pelo Portal e as credenciais/redirects dos fornecedores. `INTEGRATION_HUB_ENABLED` controla a superfície nova; não pausa o processamento nativo. Não há mudança aplicada na instalação real automaticamente.

Fluxos visuais: [user-guide.md](./user-guide.md). Ordem de implantação, backfill, cookies/callbacks, rollback compatível e recuperação: [operations.md](./operations.md).

## Retomada

1. Consolidar a fase 2 com identidade externa canônica, escopos individuais gerais e estratégia versionada de rotação criptográfica; manter múltiplas contas Quo/Jobber/Slack indisponíveis até migrar consultas/vínculos.
2. Fase 3.2: estender o runtime 3.1 com webhooks externos e outbox dos efeitos de domínio; migrar explicitamente perfis Jobber de ganho e automações síncronas. Preservar responsabilidade única por efeito.
3. Fase 4: audiência do Inbox por canal/time no servidor, opt-out na ingestão, sincronização Quo recuperável e receita de chamadas perdidas sem IA.
4. Por prioridade explícita do usuário, a fatia IA 7.1 foi antecipada e está descrita abaixo. LSA, quotes Jobber/ERP, demais provedores e restante do motor continuam pendentes.

Homologar as contas autorizadas e obter amostras anonimizadas antes de publicar capacidades de conta/plano, seleção Sales/URA, schema GraphQL de quotes ou modelos de IA. Não executar chamadas reais ou enviar mensagens de teste sem autorização específica.

## Entrega candidata — incremento 3.1

- Migration aditiva `0046_integration_runtime.sql`: jobs, tentativas, envelopes v1, leases e vínculo com `jobber_sync_runs` existentes. Nenhum job é criado na migração.
- `integration.queue.ts`, `integration.runner.ts` e `integration.execution.ts`: confirmação durável, dedupe/coalescência, claim concorrente, fencing, backoff e retomada com relógio do PostgreSQL.
- `connector.sync.ts`: modo persistente com persistência/checkpoint atômicos e continuação; modo legado preservado para projeção com efeitos pós-movimentação. Nenhuma rede externa ocorre nos efeitos transacionais suportados.
- Worker com lane de integração independente, autenticada por serviço interno, e desligamento cooperativo.
- Aba **Sincronizações** do Jobber com jobs, tentativas, correlação/eventos e retentativa autorizada. Confirmação de fila não altera artificialmente a data de sync no CRM.
- OAuth da administração compartilhada iniciado pelo CRM retorna ao próprio CRM. Corrigido o carregamento efetivo de `WORKSPACE_PUBLIC_URL` e flags a partir das variáveis da instalação.
- API/CRM `1.10.0-rc.1`, worker `1.1.0-rc.1`, Workspace `1.8.0-rc.1`. Compose local e overlay JSM opcionais adicionados; manifesto produtivo estável não foi aplicado.

### Verificações do incremento

- `pnpm build`: aprovado (21 tarefas).
- `pnpm typecheck --concurrency=2`: aprovado (29 tarefas). A primeira execução paralela excedeu o timeout local; a repetição com concorrência limitada passou.
- `pnpm lint`: aprovado, sem erros; avisos legados de hooks/fast-refresh persistem.
- `pnpm test`: aprovado; API 111 aprovados e 5 skips de suítes de banco, executadas separadamente; Portal/ERP web/domain aprovados.
- `node scripts/test-integrations.mjs --browser`: 15 aprovados, incluindo retorno OAuth standalone.
- `node scripts/test-integrations.mjs --runtime --browser`: 11 aprovados, incluindo concorrência/retomada, checkpoint/rollback, rate limit, refresh/projeções idempotentes, preservação do ganho legado e interface com falha/retentativa real no banco.
- Regressões PostgreSQL: financeiro 14, analytics ERP 8, demo CRM/ERP 8 aprovados.
- `docker compose -f deploy/integrations-test/docker-compose.yml config --quiet`: aprovado.
- Corrigidos durante a validação: whitelist de env omitindo flags/URL, timestamp raw do driver tratado incorretamente como Date e sincronização do teste de navegador com a confirmação HTTP antes de simular falha.

Transportes dos fornecedores permanecem sintéticos; PostgreSQL, servidor HTTP e navegador são reais e descartáveis. A Fase 3 completa e o fluxo comercial principal ainda não estão concluídos. A construção/verificação dos contêineres e do bundle está registrada abaixo.

### Imagens candidatas finalizadas

- `pnpm images:integrations`: build de CRM, API/worker e Workspace a partir do código/lockfile em Linux. Não foi usado o Dockerfile prebuilt antigo para compor a API.
- `pnpm test:integrations:images`: aprovado com migrations/seeds em PostgreSQL descartável, API de produção, credenciais mascaradas, sessão/CSRF, runtime, worker e os próprios frontends nginx no navegador.
- A verificação detectou e corrigiu o carregamento ausente de `/runtime-config.js` no HTML do CRM. O helper também foi ajustado para publicação loopback do Docker Desktop e esperas HTTP limitadas no Node 22.
- `node scripts/build-integration-images.mjs --export-only --archive ...`: exportou as mesmas imagens verificadas para `scalyns-integration-hub-v1.10.0-rc.1.tar`, com manifesto e SHA-256.
- Checksum do bundle: `86f7a3e73cf2197b753d6452abcf2f38ecb60b5b64ab23920206ba0d94ed2848`.
- Roteiro, tags e instruções de teste: `deploy/integrations-test/README.md`; IDs portáveis: `deploy/integrations-test/images.rc1.json`; release: `docs/releases/v1.10.0-rc.1.md`.

As imagens são artefatos locais portáveis por `docker load`. Nenhuma stack real da JSM foi atualizada. A adoção em sua instalação continua dependente de backup, compatibilidade de chave/schema, configuração e autorização operacional.

### Conferência após retomada da sessão

- Os três IDs de imagens locais foram reconferidos e correspondem aos manifestos da RC, todos `linux/amd64`.
- O SHA-256 do `.tar` foi recalculado e corresponde ao checksum registrado acima.
- O Compose local voltou a passar em `config --quiet`; não há contêiner descartável remanescente do teste de imagens.
- A RC de infraestrutura permanece preservada. A prioridade seguinte passou a ser o fluxo Quo + OpenAI 7.1, sem considerar 3.2/Quo comercial completos.

## Incremento 7.1 — Quo + OpenAI

- OpenAI BYOK no Hub, teste de modelo somente leitura, criptografia e grants. Novo grant Quo `communications.analyze` é opt-in, sem backfill legado.
- Recipes versionadas, números/fontes, objetivos próprios, campos e transições, modos resumo/revisão/automático limitado, agendamento opt-in e limites diários compartilhados.
- Vínculo humano conversa/lead preservado na reimportação; conteúdo Quo v1 disponível validado por chamada/status, contexto limitado, citações literais e schema estrito.
- Job `openai.analyze` na infraestrutura 3.1, reservas atômicas, contabilização conhecida/desconhecida, bloqueio de repetição incerta e fencing de publicação/efeitos.
- Inbox/card: fontes, evidências, consumo e propostas; desmarcar, editar/aprovar ou descartar. Alterações de lead/fontes/política invalidam propostas; aplicação e auditoria atômicas, sem efeitos legados implícitos.
- Migration aditiva `0047_communication_ai`, permissões, contratos, UI compartilhada e receitas pt-BR/en. Modelos Anthropic/Gemini não foram anunciados como disponíveis.
- CRM/API `1.11.0-rc.1`, worker `1.2.0-rc.1`, Workspace `1.9.0-rc.1`. Guia [communication-ai.md](./communication-ai.md), release `docs/releases/v1.11.0-rc.1.md`, overlay local próprio. A RC anterior e o manifesto estável JSM permanecem preservados.

### Verificações desta fatia

- `pnpm build`, `pnpm typecheck --concurrency=2`, `pnpm lint`, `pnpm test`: aprovados. Lint sem erros, avisos legados (CRM 83/ERP 5); API geral 111 aprovados/6 skips de suítes DB executadas separadamente.
- `node scripts/test-integrations.mjs --ai --browser`: **17 aprovados, nenhum skip**. PostgreSQL/HTTP/navegador reais; fornecedores sintéticos. Receitas, confirmação de vínculo, SMS/transcrições/resumos, evidências, edição/aprovação, card, pt-BR/claro/en/escuro, 320/768/1440 px.
- Casos adicionais: dedupe, permissões/FKs/workspace/CSRF, roles personalizadas e recurso privado, grants revogados, edições concorrentes durante/depois de inferência, citações/ações inválidas, limites e recuperação, automático com preservação de campo humano, resumo sem escrita, reimportação Quo sem regressão de vínculo/atividade e rollback por auditoria.
- Regressões finais: Core **15** e runtime Jobber **11**, com seus navegadores, todos aprovados. PostgreSQL financeiro **14**, analytics ERP **8** e demos CRM/ERP **8** aprovados.
- Corrigidos na validação: contrato do retorno de `createDefaultPipeline` na fixture, seletores de formulário com opções e corrida visual durante confirmação/recarregamento do vínculo.
- Nenhuma credencial/conta real utilizada, inferência paga, mensagem comercial, operação financeira real ou deploy JSM executados.
- `pnpm images:integrations` e `pnpm test:integrations:images`: aprovados. IDs Linux conferidos; smoke com migrations/seeds completos, API/worker, sessão/CSRF, criptografia, Hub/runtime, OpenAI sem grant, receita visual e frontends nginx reais.
- Revisão final: falha do teste de credencial OpenAI também grava auditoria na mesma transação versionada; suíte IA sem navegador repetida com 16 aprovados/1 skip de browser, lint e build API aprovados. API reconstruída e smoke das imagens aprovado novamente.
- Exportação final das mesmas imagens verificadas: `scalyns-communication-ai-v1.11.0-rc.1-final.tar`, SHA-256 `e8aa8ef235870e2d09a9452830e69d4e15eb7fd596c7227f4420e79422ecd6fd`. Manifesto completo e roteiro em `deploy/integrations-test/`.
- Imagens **publicadas no Docker Hub** e `docker pull` reconferido: CRM `sha256:7b71271…b237e`, API `sha256:e30376c…08f43`, Workspace `sha256:d129c57…6b490`. Deploy em instalação real continua não executado; o upgrade do CRM `crm.scalyns.com` depende de backup, `.env` e autorização operacional.

### Correção 1.11.1 — catálogo e OpenAI

- Causa: catálogo do CRM hardcoded ignorava provedores sem entrada (`integrations-page.tsx`), e OpenAI não existia em `catalog.ts`. O link da IA abria essa tela, não o Hub.
- Correção: catálogo orientado pela API com fallback para o Hub, categoria IA, entrada completa de OpenAI e botão explícito para a Central compartilhada. Nenhuma mudança de API/schema.
- Verificação: build/typecheck; 15 testes de navegador Core aprovados em pt-BR/en, claro/escuro, 320/768/1440 px; smoke de imagens com a nova CRM aprovado; `docker pull` reconferido.
- Publicada `matheushygino/scalyns-crm-web:v1.11.1-rc.1` (`sha256:a3a4f76…7c7`); bundle opcional `scalyns-openai-catalog-v1.11.1-rc.1.tar` (`sha256:f83390f…88f5`).

### Incremento 9.1 — Workflows B1.1

- Migration aditiva `0048_automation_engine`: eventos, execuções, passos, leases, dedupe, snapshot da definição e vínculo com a membership executora. Nenhum fluxo é ativado pela migration.
- Gatilhos: lead criado/etapa/ganho-perdido/campo, atividade concluída, SMS recebido e manual. Evento e execuções são persistidos na mesma transação da mudança.
- Condições em grupo todas/qualquer; ações de campos/tags/responsável, etapa, atividade, nota, e-mail, SMS, Slack, webhook HTTPS com HMAC/SSRF, IA e encerramento.
- Fila PostgreSQL com `SKIP LOCKED`, lease/fencing, dedupe e recuperação sem repetir efeitos. Cascatas limitadas a profundidade 3.
- 10 modelos prontos, construtor guiado e canvas visual; histórico por execução/passo. Fluxos legados continuam no executor anterior e fluxos v2 não passam por ele.
- IA, importação CSV e projeções Jobber não disparam workflows.
- `pnpm build`, `pnpm typecheck --concurrency=2`, `pnpm lint`, `pnpm test`: aprovados. `node scripts/test-integrations.mjs --workflows --browser`: **8 aprovados**. Regressões Core 15, runtime 11, IA 17, financeiro 14, analytics ERP 8 e demos 8.
- `pnpm test:integrations:images`: aprovado com migrations/seeds, workflow draft e UI real. Imagens publicadas: CRM `sha256:b7f718f…fb5c7`, API `sha256:32cd934…f8e32`; bundle `scalyns-workflows-v1.12.0-rc.1-final.tar` (`sha256:2ecd2d8…2f58e`).
- Corrigida durante a validação uma corrupção de encoding introduzida por edições locais em scripts/UI; os arquivos afetados foram recuperados e as suítes repetidas.
- Nenhum deploy JSM, envio real, efeito externo real ou operação financeira executados.

### Incremento 9.2 — Workflows B1.2

- Migrations aditivas `0049_automation_schedule` (`next_run_at` e checkpoint `progress`) e schema correspondente. Nenhum fluxo é ativado pela migration.
- Espera durável de até 30 dias: a execução fica `waiting` com `resume_at`, sem lease, e retoma do próximo passo. Passos de espera não são permitidos dentro de ramificações nesta versão.
- Ramificação if/else com grupo todas/qualquer e caminhos então/senão de ações; histórico registra a decisão e cada passo aninhado.
- Agendamento diário com horário HH:MM e fuso IANA, `next_run_at`, enumeração limitada de leads abertos do pipeline e dedupe por dia/lead.
- Limite diário por fluxo (padrão 200, máximo 5.000) aplicado a eventos, agenda e execução manual.
- Simulação por lead via `POST /automations/:id/simulate`, sem efeitos; painel na UI com busca de lead e plano passo a passo.
- Canvas permite reconectar a ordem dos passos pelo botão **→**; modelos passaram a 13 (espera, ramificação e revisão diária).
- Redação de segredo HMAC agora percorre ramificações; segredo é preservado ao salvar e nunca retornado.
- `pnpm build`, `pnpm typecheck --concurrency=2`, `pnpm lint`, `pnpm test`: aprovados. `node scripts/test-integrations.mjs --workflows --browser`: **12 aprovados**. Regressões Core 15, runtime 11, IA 17, financeiro 14, analytics ERP 8 e demos 8.
- Imagens CRM/API `1.13.0-rc.1`, worker `1.4.0-rc.1`; manifesto `deploy/integrations-test/images.workflows-rc2.json`, release `docs/releases/v1.13.0-rc.1.md` e roteiro `deploy/integrations-test/workflows.md`.
- Nenhum deploy JSM, envio real, efeito externo real ou operação financeira executados.

### Próxima retomada

Homologar workflows B1.2 com dados autorizados e evoluir a fase 9.3: loops, versionamento/rollback visual, webhooks de entrada e agendamento por cron/intervalos. Depois retomar os itens 3.2/4 (outbox geral, audiência, sincronização Quo recuperável e chamadas perdidas). O fluxo 7.1 e o motor 9.2 não dependem de LSA, quotes Jobber, outro provedor IA ou n8n.

