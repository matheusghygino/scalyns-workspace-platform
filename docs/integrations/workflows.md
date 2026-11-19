# Workflows — motor durável B1.1/B1.2

Incremento 9.2, 29/10/2026. Candidata CRM/API `1.13.0-rc.1`, worker `1.4.0-rc.1`. Substitui o editor antigo de duas ações por um motor persistente com gatilhos, condições, espera, ramificação, ações e histórico. Não é um motor de código arbitrário e não executa passos fora dos tipos registrados.

## O que está disponível

- **Gatilhos:** lead criado, lead mudou de etapa, lead ganho/perdido, campo do lead alterado, atividade concluída, SMS recebido (Quo), agendamento diário e execução manual.
- **Condições:** um grupo com modo **todas** ou **qualquer uma**, sobre lead, contato, organização, atividade e evento. Operadores: igual, diferente, contém, não contém, existe, não existe, maior/menor e listas.
- **Espera:** pausa durável de 1 a 43.200 minutos (30 dias), sem manter lease; o worker retoma os passos seguintes na data programada.
- **Ramificação:** passo if/else com um grupo de condições e caminhos **então/senão**; cada caminho aceita ações, sem espera ou nova ramificação dentro dele.
- **Ações:** atualizar campos/tags/responsável/descrição/origem, mover etapa, criar atividade, adicionar nota, enviar e-mail, enviar SMS, notificar Slack, chamar webhook HTTPS, executar receita de IA e encerrar.
- **Limite diário:** cada fluxo tem limite de execuções por 24 h (padrão 200, máximo 5.000), compartilhado por eventos, agendamento e execução manual.
- **Agendamento diário:** horário HH:MM e fuso IANA por fluxo; o worker enumera leads abertos do pipeline e o motor aplica as condições. O limite diário limita a varredura a no máximo 500 leads por fluxo por dia.
- **Simulação:** escolhe um lead e mostra condições, ramificação e ações que seriam executadas, sem gravar, enviar ou chamar provedores.
- **Modelos:** 13 receitas prontas, salvas como rascunho; exigem revisão e ativação explícita.
- **Editor:** construtor guiado por etapas e canvas visual com nós arrastáveis; o botão **→** reconecta a ordem dos passos no canvas.
- **Histórico:** execução por execução, com cada passo, tentativa, estado, efeito iniciado, erro e horário. Execuções recentes também aparecem na página.

Ainda **não** disponíveis nesta entrega: loops, versionamento/rollback visual, webhooks de entrada e agendamento por cron/intervalos além do diário. Esses itens pertencem às próximas entregas.

## Configuração e operação

1. Aplicar o migrator até `0049_automation_schedule`. As migrations são aditivas e não ativam nenhum fluxo.
2. Atualizar API e worker juntos; o worker precisa da lane `/internal/jobs/automation-queue`. Ela usa `INTEGRATION_POLL_INTERVAL_MS` (padrão 15 s), também verifica agendamentos vencidos e não depende de `INTEGRATION_RUNTIME_ENABLED`; esse flag continua controlando apenas o runtime de integrações.
3. Abrir **CRM → Workflows**. Usuários com `automations.manage.workspace` (owner/admin/manager) criam e ativam; `automations.read.workspace` permite consultar.
4. Escolher um modelo ou começar do zero; preencher gatilho, condições e passos; salvar rascunho, simular e testar com dados de homologação; ativar depois.
5. Acompanhar em **Ver execuções**. Cada execução tem snapshot da definição, então editar o workflow não altera execuções já enfileiradas.

O fluxo roda com a membership que o criou/ativou (`run_as_membership_id`) e revalida permissões atuais. Perder acesso ao pipeline/lead ou desabilitar o app CRM faz a execução ser ignorada ou falhar com código seguro, sem expor conteúdo de terceiros.

## Garantias de execução

- Evento e execuções são gravados na mesma transação da mudança de domínio.
- Fila PostgreSQL com `FOR UPDATE SKIP LOCKED`, lease de 120 s e fencing. O worker renova o lease antes de cada passo.
- Esperas gravam `resume_at` e liberam o lease; ao vencer, a execução volta à fila e continua do próximo passo.
- Dedupe por evento e workflow; requisições manuais usam `requestId` de uso único.
- Execuções interrompidas/lease expirado são marcadas como falhas (`automation_interrupted`) e **não repetem** passos. Isso evita duplicar e-mail, SMS, Slack ou webhook; não há exactly-once.
- Efeitos externos não são repetidos automaticamente. Falha de provedor encerra a execução com código seguro; revisar o histórico antes de executar novamente.
- Cascatas: um movimento/atualização feito por workflow pode acionar outro workflow até **profundidade 3**. Eventos além disso são descartados. Dedupe e o limite impedem loops.
- Mudanças aplicadas pela IA continuam sem disparar workflows (`emitAutomationEvents:false`), para evitar efeitos duplicados.
- Importação CSV e projeções Jobber não disparam `lead.created` em massa.
- Webhooks: somente HTTPS, sem credenciais na URL; DNS/IP privados, loopback e link-local são bloqueados na execução, com timeout de 15 s. Assinatura opcional `x-scalyns-signature: sha256=<hmac>`.
- Nenhum segredo de credencial é devolvido no histórico ou na API; o segredo HMAC de webhook é preservado ao salvar e nunca retornado.

## Ações e pré-requisitos

| Ação | Observações |
| --- | --- |
| Atualizar lead | Campos customizados, tags, responsável, descrição e origem. Respeita permissão de atualização e pipeline. |
| Mover etapa | Histórico de movimentos e auditoria; efeitos legados pós-movimento ficam suprimidos. |
| Criar atividade | Tarefa/ligação/reunião/etc., prazo em minutos, prioridade e responsável; visibilidade do workspace. |
| Adicionar nota | Nota interna no lead. |
| Enviar e-mail | Conta de envio e template ou assunto/corpo; usa apenas o e-mail do contato principal. Envio SMTP no worker. |
| Enviar SMS | Canal Quo autorizado, telefone do contato principal, grant `sms.send` e registro A2P. |
| Notificar Slack | Conexão Slack e grant `slack.notify`; o canal é informado pelo ID. |
| Webhook | URL HTTPS pública, corpo com variáveis e segredo HMAC opcional. |
| Executar IA | Enfileira a receita existente para a conversa Quo confirmada mais recente do lead. Revisão/automático seguem a receita de IA. |
| Esperar | Pausa durável; não pode ser usada dentro de uma ramificação nesta versão. |
| Ramificar | Avalia condições e executa somente o caminho então ou senão. |
| Encerrar | Finaliza a execução como sucesso. |

Variáveis de template: `{{lead.title}}`, `{{lead.id}}`, `{{lead.status}}`, `{{lead.source}}`, `{{lead.lostReason}}`, `{{contact.name}}`, `{{contact.email}}`, `{{contact.phone}}`, `{{organization.name}}`, `{{event.*}}` e outras chaves do contexto.

## Agendamento diário

- O gatilho exige `time` (HH:MM) e aceita `timezone` IANA; o padrão é `UTC`.
- A ativação calcula `next_run_at`; o worker verifica fluxos vencidos antes de processar a fila.
- Na varredura, leads abertos do pipeline são enumerados até o limite diário restante (máximo 500), e o motor avalia as condições individualmente.
- A execução usa dedupe `schedule:<fluxo>:<dia>:<lead>`, então reexecuções no mesmo dia não duplicam efeitos.
- O limite diário também é aplicado a gatilhos de evento; execuções manuais contam para o mesmo teto.

## API e arquivos

- `GET /automations`, `GET/POST/PATCH/DELETE /automations[/:id]`, ativação/pausa e execuções.
- `GET /automations/options` — pipelines/etapas acessíveis, contas/templates, canais Quo, Slack, receitas IA e membros, sem segredos.
- `POST /automations/:id/run` com `{ leadId, requestId }`.
- `POST /automations/:id/simulate` com `{ leadId }`; retorna o plano sem efeitos.
- `GET /automation-runs/:id` com passos.
- Migrations `0048_automation_engine` e `0049_automation_schedule`; schema `packages/db/src/schema/automations.ts`.
- Motor: `apps/api/src/modules/automations/automation.{definition,events,queue,engine,schedule,simulate,service}.ts`.
- UI: `apps/crm-web/src/pages/workflows/`, incluindo `workflow-simulation.tsx`, e `automations-page.tsx`.

## Verificação

- `node scripts/test-integrations.mjs --workflows --browser`: **12 aprovados**. PostgreSQL/HTTP/navegador reais, fornecedores sintéticos; ações, condições, espera/retomada, ramificação, agendamento diário, simulação, dedupe manual, webhook (inclusive SSRF), cascata até profundidade 3, lease interrompido e construtor/canvas em pt-BR/en, claro/escuro, 320/768/1440 px.
- Regressões Core, runtime Jobber, IA, financeiro, analytics ERP e demos aprovadas.
- `pnpm build`, `pnpm typecheck --concurrency=2`, `pnpm lint` e `pnpm test` aprovados; lint mantém avisos legados de hooks/fast-refresh.
- Imagens construídas, smoke aprovado e publicadas no Docker Hub.

Homologação com dados reais, loops, versionamento visual e webhooks de entrada permanecem pendentes.
