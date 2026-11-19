# IA de comunicação — Quo + OpenAI (incremento 7.1)

Versão candidata: CRM/API `1.11.0-rc.1`, worker `1.2.0-rc.1`, Workspace `1.9.0-rc.1`. Contratos consultados em **28/10/2026**: [external-contracts.md](./external-contracts.md). Homologação em contas reais é separada dos testes locais com transportes sintéticos.

## Fluxo entregue e configuração visual

**Hub → receita visual → vínculo humano conversa/lead → job persistente → SMS/conteúdo Quo autorizado → OpenAI Responses → evidências validadas → revisão/aplicação auditada.**

1. Aplicar o migrator completo até `0047_communication_ai` no ambiente autorizado e atualizar API/worker/frontends compatíveis. A migration não cria conexão, receita, agendamento ou análise.
2. Preservar a mesma `SECRETS_ENCRYPTION_KEY`. Configurar worker nativo com `INTERNAL_JOB_TOKEN` e habilitar explicitamente **`INTEGRATION_RUNTIME_ENABLED=true` na API**; o default continua `false`.
3. No Hub do Workspace ou CRM, salvar e testar OpenAI e Quo. No CRM, **Integrações → OpenAI → Configuração → Abrir Central de integrações** leva ao mesmo Hub; o catálogo também lista OpenAI na categoria Inteligência Artificial desde a `1.11.1-rc.1`. OpenAI usa a chave API BYOK criptografada da conexão; não precisa de outra chave em `.env`, login/cookies ChatGPT ou conta global da plataforma. Assinatura de ChatGPT e cobrança da API são independentes.
4. Autorizar capacidades do CRM:
   - OpenAI: `ai.read` para resultados, `ai.analyze` para inferência, `ai.apply` para alterações.
   - Quo: `communications.read` para fontes e **`communications.analyze`** para uso nas receitas IA. Importação continua usando `communications.sync`; envio `sms.send` é independente. O grant novo não é concedido automaticamente a conexões legadas.
5. Importar os canais/conversas pelo fluxo Quo existente. Em **CRM → Automações → IA de comunicação**, personalizar um dos três modelos: resumo, qualificação por campos ou sugestão de avanço. Nome, números, fontes, janela, objetivo, idioma, campos, transições, modo e ativação são editáveis. Os modelos começam pausados.
6. Em **Inbox → IA / lead vinculado**, buscar um lead existente e **Vincular e confirmar conversa**. A confirmação é preservada na reimportação nativa. Também é possível confirmar uma associação inferida no painel IA do card. Não são criados contatos/leads paralelos.
7. Solicitar análise pelo Inbox ou pelo card (selecionando receita/conversa). O resultado mostra resumo, evidências, próximos passos, campos, propostas, avisos e consumo. Desmarcar propostas, editar valores e aprovar os itens escolhidos ou descartar.

O teste OpenAI usa `GET /v1/models/gpt-5.4-mini-2026-03-17`: somente leitura, sem conteúdo de clientes ou inferência. Valida acesso ao modelo, não toda a configuração de inferência da conta. Conectar/testar não ativa receitas ou agendamento.

Owner/admin com `integrations.manage.workspace` administra receitas/limites. `ai.analyses.read`, `ai.analyses.run`, `ai.analyses.apply` controlam usuários, sempre junto de app CRM, membership ativa e autorização efetiva do lead/pipeline. Viewer recebe apenas leitura por padrão. Role personalizada ampla não se torna administrativa. Retirar leitura da fonte retira também resultados/evidências históricos dependentes dela.

## Fontes e minimização

- Uma conversa explicitamente vinculada ao lead, da conexão Quo e de um número selecionado na receita; nunca associar contexto de IA somente por telefone.
- SMS importados e conteúdo de chamadas concluídas, janela configurável de 1–30 dias. Quo v1: `/v1/call-transcripts/{id}`, `/v1/call-summaries/{callId}`; validar `callId`, status e formato.
- `absent`, `in-progress`, `failed`, acesso negado e conteúdo inválido são informados, sem inventar conversa. Business/Scale é requisito documental; disponibilidade real depende da conta/plano/permissões.
- Resumos Quo são identificados como conteúdo gerado pelo fornecedor. Seus próximos passos gerados não são tratados como fatos.
- Limites por análise: **60 SMS, 3 chamadas, 100 trechos, 24.000 caracteres**, até 4.000 por trecho. Recortes/ausências geram aviso e revisão obrigatória. Isso limita o histórico já importado; não comprova sincronização Quo integral.
- Contexto enviado: título/etapa, valores/definições dos campos autorizados, objetivo e trechos. Sem workspace inteiro, contatos completos, payloads brutos, chaves, anexos, áudio, e-mail ou financeiro.
- Responses: `store:false`, `background:false`, sem ferramentas, JSON Schema estrito. Isso não equivale à opção contratual de Zero Data Retention da conta.
- Trechos selecionados ficam no resultado para revisão/auditoria, não em logs. Histórico é preservado na pausa/desconexão. Este incremento não introduz expurgo automático; retenção/remoção dos dados de comunicação continua na operação da instalação.

## Propostas e efeitos

Schema: `summary`, `extractedFields`, `evidenceReferences`, `proposedChanges`, `nextAction`, `ambiguities`, `requiresReview`. Cada extração/proposta exige citação literal de fonte incluída. IDs/citações inventados, campos fora da receita, tipos/opções inválidos e transições proibidas são rejeitados. O modelo não tem ferramentas/escrita. Mensagens, resumos e objetivos configuráveis são dados não confiáveis. `nextAction` é texto consultivo; não cria outra fila de atividades.

| Modo | Efeito |
| --- | --- |
| Somente resumo | Resultado persistido; nenhuma proposta executável. |
| Revisão humana | Pessoa seleciona, edita/aprova ou descarta. |
| Automático limitado | Preenche campos vazios não numéricos e/ou avança etapas abertas explicitamente autorizadas, sem ambiguidades/avisos, com evidência SMS/transcrição e interlocutor identificado; caso contrário fica para revisão. |

- Só descrição e campos customizados selecionados. Sem valor monetário principal, status final, responsável, criação/arquivamento de lead, contrato, pagamento, ganho/perda ou reabertura.
- Transições avançam por ordem entre etapas `open` do mesmo pipeline. Evidência anterior à última movimentação não autoriza outro avanço. Aprovação humana também respeita as transições da receita.
- Snapshot determinístico do lead/fontes e versões de receita/conexões são revalidados antes da chamada, publicação e aplicação. Alterações humanas/novas mensagens invalidam propostas antigas; solicitar outra análise.
- Serviço de domínio, movimentos, revisão e auditoria ficam na mesma transação. Revisões concorrentes não aplicam duas vezes; falha de auditoria desfaz a alteração.
- Esta origem usa `moveLead(...,{runPostMoveEffects:false})`: sem e-mail/Slack, outro fluxo legado ou efeito externo implícito. Movimentos manuais legados preservam seu comportamento.
- Automático usa a membership administrativa que configurou a receita com permissões atuais, sem owner global fixo. O solicitante também é revalidado.

## Agendamento, execução e recuperação

- Agendamento opt-in por receita: conteúdo **já importado**, novo após ativação, com espera de 1–60 minutos. Não substitui sincronização Quo nem cria webhook. Só considera vínculos confirmados e nova `lastActivityAt` importada.
- Disponibilidade posterior de transcrição sem nova atividade exige nova solicitação manual. Reimportar SMS antigos não faz a última atividade regredir.
- `openai.analyze` reutiliza fila, worker, leases de conexão, fencing, tentativas e eventos do runtime 3.1. Jobber mantém unicidade de sync ativo; análises distintas aguardam serializadas por conexão. Até 100 análises ativas por conexão.
- Mesmo `requestId` retorna a mesma análise, inclusive após conclusão. Agendadas deduplicam receita/versão/lead/revisão da fonte. Alteração de conexão/receita invalida trabalho anterior; ele não migra silenciosamente para outra chave/política.
- HTTP 429 recusado: até 3 tentativas, Retry-After/backoff. Timeout, 5xx ou interrupção após reserva: resultado conservadoramente incerto, **sem nova inferência automática**. Reanalisar no card é solicitação explícita e pode gerar nova cobrança.
- Uso conhecido pode ser contabilizado depois de pausa/lease perdido, sem autorizar publicação ou mudança no CRM. Retry genérico do Hub não reexecuta IA; usar histórico/erros no card/Inbox. Limite atingido/falha permanente exige revisão e nova solicitação, sem sucesso fictício.

## Consumo e limites

Em **Automações → IA → Limites diários e consumo compartilhados**: tokens/requisições por conexão/dia UTC, para todas as receitas. Defaults: **500.000 tokens e 50 requisições**. Alterar limites versiona a conexão e invalida propostas anteriores.

A reserva atômica anterior ao envio usa bytes UTF-8 do pedido, overhead conservador e saída máxima de 4.096 tokens. Reservas pendentes/incertas consomem o teto até haver uso conhecido, sem registrar desconhecido como custo zero. Requests rejeitados liberam tokens reservados, mas contam no limite de requisições. Usage conhecido registra entrada/cache/saída/total e ID do provedor.

Modelo do adaptador: **`gpt-5.4-mini-2026-03-17`**. Estimativa USD versionada `openai-public-2026-10-28`: 0,75/1M input, 0,075/1M cached input, 4,50/1M output. Não é fatura e não inventa preço para uso desconhecido. Outros provedores/modelos continuam pendentes.

## Contratos internos e validação

- `GET /ai/settings`; `POST/PATCH /ai/rules[/:id]`; `PATCH /ai/connections/:id/budget`.
- `GET /ai/leads/:id`; `POST /ai/analyses`; `POST /ai/analyses/:id/review`.
- `PATCH /communications/conversations/:id/lead`, com `expectedLeadId` e autorização CRM; vínculo manual preservado na reimportação.
- Schema/migration: `0047_communication_ai.sql`, `packages/db/src/schema/ai.ts`. API: `apps/api/src/modules/ai/`. Contratos: `packages/api-contracts/src/ai.ts`. UI: `apps/crm-web/src/pages/ai/` e Hub compartilhado.
- `node scripts/test-integrations.mjs --ai --browser`: **17 aprovados**, PostgreSQL/HTTP/navegador reais e fornecedores sintéticos; pt-BR/claro e en/escuro, 320/768/1440 px, receitas, vínculo, evidências, edição/aprovação, card, dedupe, consumo, retomada, concorrência, autorização e rollback. Scripts com build: `pnpm test:integrations:ai`, `pnpm test:integrations:ai:browser`; Playwright em [operations.md](./operations.md).

Pendentes: audiência Inbox por time/canal, Sales/URA comprovada, webhook durável Quo, chamadas perdidas, paginação Quo integral, outbox geral, LSA, quotes Jobber, outros provedores IA e avaliação qualitativa com amostras autorizadas reais.
