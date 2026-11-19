# Runtime persistente — incremento 3.1

Versões candidatas: API/CRM `1.10.0-rc.1`, worker `1.1.0-rc.1` na imagem da API e Workspace `1.8.0-rc.1`.

## Entrega efetiva

O primeiro executor é `jobber.sync`. Solicitações manuais e agendadas de perfis compatíveis são persistidas antes da confirmação HTTP, processadas pelo worker e acompanhadas pela interface. Não há dependência de n8n ou de broker externo.

O runtime é opt-in: `INTEGRATION_RUNTIME_ENABLED=false` por padrão. A migration não cria jobs nem ativa novas automações. Quo continua em seu fluxo existente; webhooks externos, outbox dos serviços de domínio e chamadas perdidas ainda são incrementos posteriores.

### Compatibilidade das projeções Jobber

O executor persistente suporta importação de leitura e a projeção opcional de requests que possui somente efeitos internos atualmente implementados. O grant e a configuração da projeção continuam necessários.

Uma configuração `jobberOps.automation.enabled=true` com `markWonFromJobs` diferente de `false` possui projeção legada de ganho que pode disparar `lead.moved`, Slack e e-mail sincronamente. **Esse perfil permanece no executor legado**, inclusive no agendador, até a migração explícita desses efeitos para a outbox. A interface informa que a execução persistente não está disponível para ele. O critério legado de ganho não foi alterado.

Não desabilitar regras comerciais existentes apenas para experimentar a fila. Para homologar o novo executor, usar uma conexão/workspace de teste com perfil compatível. Se o perfil mudar durante um job, versão e política são revalidadas antes de persistir/aplicar efeitos.

## Banco e contratos

Migration: `0046_integration_runtime.sql`, posterior a `0045_integration_hub_core.sql`.

- `integration_jobs`: estado, conexão/workspace, chave de solicitação, origem, solicitante, correlação, versão, tentativas, orçamento de falhas, próxima execução, lease, progresso e resultado estruturado.
- `integration_job_attempts`: histórico de cada claim, executor de serviço, versão da conexão, resultado e desfecho; identifica tentativas abandonadas.
- `integration_events`: envelope v1 com origem, recurso, ocorrência/recebimento, correlação, causalidade e deduplicação. São eventos **internos do runtime**, não uma alegação de ingestão de webhooks Quo/Jobber.
- `connector_configs.runtime_lease_*`: exclusão por conexão.
- `jobber_sync_runs.integration_job_id/integration_attempt`: vínculo com o histórico já existente. `jobber_sync_state` continua sendo a fonte canônica dos cursores; não há outro cadastro de clientes, leads ou faturas.

Eventos e mudanças de estado do job são gravados na mesma transação. Isso oferece uma trilha durável para o comando/execução; **não implementa ainda a outbox geral de `lead.*` e demais domínios**.

## Execução e recuperação

1. A API valida sessão, workspace, permissão, grant, conta conectada e executor/perfil suportado.
2. A transação serializa a conexão, persiste o job/recibo/evento e auditoria e só então confirma a solicitação.
3. Solicitações concorrentes são coalescidas por conexão. Repetir a mesma chave não recria um job mesmo depois de concluído. Solicitações coalescidas também têm recibo durável.
4. O worker usa `/internal/jobs/integration-queue`, autenticado pelo token interno existente. Não usa cookies nem sessões pessoais.
5. Claim com `FOR UPDATE SKIP LOCKED`, lease de 120 segundos e token de fencing, com ordem de locks conexão → job. O relógio de autoridade é o PostgreSQL, convertido por epoch para não depender do parser de timestamp/fuso do processo.
6. Requisições externas ficam fora das transações. Antes de cada consulta e dentro de cada persistência/efeito interno, o token, a versão e a autorização são revalidados. A normalização e o checkpoint são confirmados juntos.
7. Um lease expirado permite retomada por nova invocação; a tentativa anterior vira `abandoned`. O executor antigo não pode gravar/confirmar depois de perder seu token.
8. Erros transitórios usam backoff persistido, respeitando `Retry-After` informado dentro dos limites operacionais. O orçamento padrão é de oito falhas, incluindo abandono. Ao esgotar, o job exige revisão.
9. O agendador não recria automaticamente um job morto com a mesma versão de configuração. Retentativa manual tem permissão, versão e política próprias.

Pausa/revogação administrativa não consome orçamento de falhas. Jobs pendentes deixam de ser elegíveis; bloqueios durante uma tentativa a adiam. Importações parciais com cursor são continuadas no mesmo job sem somar reconsultas como novos clientes; entidades já concluídas nessa execução não são repetidas. Cursor sem progresso causa revisão em vez de loop infinito.

Leituras externas e as persistências idempotentes podem ser repetidas. Não há promessa de execução externa exatamente uma vez. Esta versão não usa o executor persistente para enviar SMS/e-mail, aplicar operações financeiras ou executar os efeitos externos de movimentação de lead.

## Worker e configuração

- API: `INTEGRATION_RUNTIME_ENABLED=true` habilita adoção dos perfis compatíveis.
- Worker: `INTEGRATION_POLL_INTERVAL_MS=15000` é a cadência operacional da nova lane. É independente da lane legada, de modo que uma importação nativa longa não bloqueia os agendadores de Calendar/campanhas.
- API/worker continuam compartilhando `INTERNAL_JOB_TOKEN`; esses endpoints ficam na rede interna e não são uma API de extensão para n8n.
- A nova cadência é de polling, não um timer de prazo comercial. `run_after`, leases, tentativas e checkpoints estão no banco.

Atualizar API e worker juntos, usando a mesma imagem. Não misturar réplicas com flags de execução diferentes. Coordenar o encerramento dos consumidores antigos e das sincronizações em andamento antes de adotar o runtime. O modo legado dos perfis com efeitos externos continua com suas características anteriores.

### Estados e monitoramento

Estados: `pending`, `running`, `retry`, `succeeded`, `dead`. A tela distingue bloqueio administrativo, lease recuperável e checkpoint parcial. As contagens são por tentativa e por tipo de entidade/efeito interno, não uma soma de clientes únicos.

Em **CRM → Integrações → Conexões compartilhadas e permissões de aplicativos → Jobber → Sincronizações**, o usuário autorizado pode solicitar, atualizar histórico, consultar tentativas/correlação/eventos e repetir um job com falha. As mesmas telas estão no Workspace. Endpoints antigos de sync compatível retornam confirmação de enfileiramento; o CRM não preenche `lastSyncAt` fictício ao receber essa confirmação.

Tokens de lease, credenciais, payloads brutos do provedor e erros privados não são retornados na tela de runtime. Consultas de histórico validam workspace e administração. Dados operacionais continuam sujeitos aos grants/permissões existentes.

## API adicionada

```text
POST /integrations/connections/:id/sync   { requestId?: UUID }
GET  /integrations/connections/:id/runtime
POST /integrations/jobs/:id/retry         { expectedVersion }
POST /internal/jobs/integration-queue     Bearer <token interno>
```

As rotas de navegador mantêm CSRF. Nenhuma recebe workspace, credencial ou URL de destino livre no corpo para autorizar processamento.

## Validação local e dependências restantes

Suítes com PostgreSQL e HTTP reais e transporte Jobber sintético: concorrência/idempotência, fencing/retomada, paginação, rollback do checkpoint, pausa durante consulta, limite e `Retry-After`, refresh criptografado, replay de projeção interna, preservação do caminho legado de ganho, isolamento/CSRF/grants e ausência de segredos. O teste de retomada força expiração de lease e faz novo claim/invocação; não é homologação de indisponibilidade na conta real.

Navegador real usa os estados persistidos, incluindo job morto e retentativa, no CRM standalone e em 320/768/1440 px. O teste das imagens instala migrations/seeds em base descartável e verifica os próprios contêineres.

Próximas dependências: outbox de efeitos de domínio, migração explícita das automações síncronas, normalização/idempotência Quo por conexão, webhooks autenticados e fila de ambiguidades, controles de leitura por canal/time e receita de chamadas perdidas. Múltiplas contas gerais e rotação versionada de material criptográfico continuam pendentes da consolidação do Core.
