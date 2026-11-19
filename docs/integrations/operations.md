# Operação, implantação e recuperação — Integration Hub

Esta entrega amplia os conectores existentes. Não instala um novo broker, não altera regras financeiras e não ativa receitas novas. Referências: [arquitetura](./architecture.md), [contratos externos](./external-contracts.md), [progresso](./progress.md).

Incrementos posteriores: [runtime 3.1](./runtime.md), [Quo + OpenAI 7.1](./communication-ai.md) e [Workflows 9.2](./workflows.md). Para a candidata mais recente, aplicar todas as migrations até `0049_automation_schedule`, atualizar API/worker juntos e usar `v1.13.0-rc.1`. As instruções específicas do Core abaixo continuam aplicáveis a criptografia, grants e OAuth.

Workflows usam uma lane própria do worker (`/internal/jobs/automation-queue`), com o mesmo `INTEGRATION_POLL_INTERVAL_MS` (15 s padrão). Ela não depende de `INTEGRATION_RUNTIME_ENABLED`. Sem o worker, execuções ficam `queued`; pausar o fluxo impede novas execuções e execuções enfileiradas ou em espera são ignoradas ao vencer se o fluxo não estiver ativo. Agendamentos diários usam `next_run_at`. Lease expirado é marcado como `automation_interrupted` sem repetir passos — não há exactly-once para efeitos externos.

## Variáveis

| Variável | Uso |
| --- | --- |
| `SECRETS_ENCRYPTION_KEY` | Obrigatória para gravar segredos de integração/e-mail. Usar a chave existente da instalação e o mesmo valor em todas as réplicas. Material externo ao banco e aos arquivos versionados. |
| `WORKSPACE_PUBLIC_URL` | Endereço de retorno ao Portal para OAuth iniciado pelo Workspace. Obrigatório nesse fluxo em produção. Não substitui a URI de callback do fornecedor. |
| `INTEGRATION_HUB_ENABLED` | `true` por padrão. `false` oculta a nova administração no Workspace/CRM e desabilita suas rotas; os conectores e as rotas legadas continuam operando sob as verificações de autorização. |
| `CRM_PUBLIC_URL` / `PUBLIC_APP_URL` | Endereço de retorno ao CRM; mantém os caminhos de implantação. |
| `GOOGLE_*`, `JOBBER_*`, `SLACK_*` | Credenciais/redirects existentes; Jobber e Slack também aceitam credenciais por workspace. Google Ads continua dependendo da configuração OAuth da instalação e de developer token. |
| `INTERNAL_JOB_TOKEN` | Identidade interna existente do worker. Não é um token de API de serviço para n8n/consumidores externos. |
| `INTEGRATION_RUNTIME_ENABLED` | `false` por padrão. Habilitar na API para jobs nativos Jobber compatíveis e IA. OpenAI BYOK é salva na conexão, não em variável global. |

Variáveis precisam chegar ao processo da API, inclusive quando um Compose usa uma lista explícita de `environment`. Não basta editar um `.env` que o contêiner não recebe.

### Sessão e callback OAuth

Os callbacks de conectores agora exigem a **mesma sessão que iniciou a autorização**, nonce persistido, membership administrativa ainda ativa, expiração e uso único. Pausa/desconexão/mudança administrativa invalidam os fluxos anteriores por versão. Reiniciar o OAuth em vez de reutilizar links anteriores ao deploy.

A URI registrada no provedor deve apontar para a API que recebe essa sessão. Em instalações com cookies host-only, não iniciar no Portal e retornar a um host com uma sessão diferente. Configurar a URI apropriada e a política de cookies da instalação. O retorno depois do callback é decidido pelo servidor, não por URL livre enviada pelo navegador.

Produção exige callback HTTPS, sem credenciais embutidas, query ou fragmento. Defaults localhost são apenas de desenvolvimento.

## Migração e ordem de implantação

Migrações aditivas relevantes: `0045_integration_hub_core.sql`, `0046_integration_runtime.sql`, `0047_communication_ai.sql`, `0048_automation_engine.sql` e `0049_automation_schedule.sql`. Nenhuma ativa conexões, receitas ou workflows; o migrator deve ser aplicado por inteiro na ordem do journal.

1. Validar o incremento em ambiente de teste e conferir o journal real da instalação.
2. Fazer backup do banco e preservar a chave de criptografia existente.
3. Pausar processadores durante a troca de versão. Aplicar a migração pelo procedimento autorizado da instalação.
4. Publicar a API/worker compatíveis com o schema e com leitura de tokens criptografados; depois publicar as interfaces.
5. Executar o backfill de segredos primeiro em dry-run, conferir os contadores e só então aplicar explicitamente.
6. Retomar processadores e habilitar a superfície do Hub conforme o rollout. Conferir grants e histórico pela interface.

Comandos abaixo são operacionais e **não foram executados em base real nesta entrega**:

```sh
pnpm --filter @scalyns/api... build
pnpm db:migrate
node --env-file=.env scripts/backfill-integration-secrets.mjs --dry-run
node --env-file=.env scripts/backfill-integration-secrets.mjs --apply
node --env-file=.env scripts/backfill-integration-secrets.mjs --dry-run
```

O script usa paginação, locks e leitura atual antes de atualizar. Só retorna contadores. Repetir `--apply` não recriptografa valores já protegidos. Não colocar chaves em argumentos ou copiar resultados do banco para logs. Esse backfill **não é uma ferramenta de rotação da chave global**: e-mail e Calendar usam a mesma chave; a rotação de material criptográfico exige um incremento próprio.

O backfill SQL de grants concede somente as capacidades CRM já existentes a conexões legadas. Não concede ERP, não cria leads e não envia mensagens. Conexões criadas no Hub começam com as capacidades explicitamente selecionadas; a tela permite salvar a conexão sem grants.

### Mudança explícita de autorização administrativa

As rotas `/connectors/configs` antes usavam permissões de analytics. Passam a exigir `integrations.read.workspace`/`integrations.manage.workspace` **e identidade de administrador de sistema**. A migração e os seeds concedem essas permissões a owner/admin. Uma role personalizada com permissão ampla continua sem identidade administrativa. A página administrativa do CRM já era reservada a administradores; clientes HTTP que utilizavam permissões de analytics precisam se adequar.

## Grants efetivamente aplicados

| Provedor | Capacidade | Consumidor protegido |
| --- | --- | --- |
| Quo | `communications.read` | Canais, lista e detalhe do Inbox. |
| Quo | `communications.sync` | Sincronização nativa, incluindo criação opcional já configurada. |
| Quo | `sms.send` | Respostas e envio das campanhas pelo serviço comum. |
| Quo | `communications.analyze` | Conteúdo autorizado para receitas IA; exige também leitura. Sem backfill automático. |
| OpenAI | `ai.read` / `ai.analyze` / `ai.apply` | Resultados/evidências, inferência e aplicação CRM, com permissões do lead e controles separados. |
| Jobber | `jobber.read` | Dados importados, conciliação e consultas de analytics, inclusive antes do cache. |
| Jobber | `jobber.sync` | Sincronização manual/agendada. |
| Jobber | `jobber.project` | Projeções e ações de conciliação; leitura não autoriza alteração. |
| Slack | `slack.receive` | Processamento de mensagens estruturadas recebidas. |
| Slack | `slack.notify` | Uso de token para notificações/ações de saída existentes. |
| Google Ads | `ads.read` | Consultas e sincronização de desempenho existentes. |
| Calendar | `calendar.sync` | Publicação/consulta autorizada individualmente quando há configuração compartilhada no Hub. |

GA4 mantém sua condição de catálogo “em breve”; a capacidade de leitura legada não o promove a disponível. ERP não possui consumidor do Hub nesta entrega.

Pausar interrompe novos usos operacionais; leituras históricas continuam possíveis com grant de leitura e permissões atuais. Desconectar apaga credenciais OAuth locais e segredos de configuração, mantendo conexão, contas externas registradas, importações, vínculos e grants. Revogar também o grant de leitura quando a intenção for retirar acesso aos dados importados pelo aplicativo.

Revogação no fornecedor é distinta da remoção local e deve ser feita no fornecedor quando necessário. Chamadas já em andamento podem terminar; não há garantia de cancelamento remoto/exactly-once. Testes OAuth/Quo e gravações administrativas usam versão para impedir que respostas atrasadas restaurem credenciais removidas. A fila geral e o fencing de todos os efeitos de domínio ainda pertencem à fase 3.

Jobs de Calendar e SMS bloqueados por pausa/revogação administrativa são reagendados sem consumir tentativas de processamento/envio. Destinatários SMS continuam pendentes; a pausa não transforma a campanha em concluída ou falha de entrega. O claim distribuído geral das filas legadas ainda não foi migrado.

## Reconexão e contas

- Jobber confere `account.id` no OAuth e mantém o critério legado de projeção de jobs.
- Slack confere o workspace externo no OAuth. Eventos precisam ter assinatura que corresponda à instalação resolvida, não apenas a algum segredo salvo no servidor.
- Quo exige teste após cadastro/substituição de chave. Na reconexão, os canais anteriormente importados precisam continuar acessíveis pela chave testada; uma chave de canais incompatíveis é rejeitada. Esse controle conservador **não é identificação universal de organização Quo**. Se um número foi removido/transferido, é necessária revisão; não limpar os vínculos para forçar a conexão.
- Múltiplas contas continuam liberadas apenas para Google Ads, como antes. Os demais provedores têm uma conexão compartilhada por workspace até a migração dos identificadores externos.
- Calendar mantém as contas individuais; o Hub administrativo lista somente as do próprio membro. Desconectar a configuração compartilhada não apaga tokens individuais ou vínculos de agenda, mas bloqueia seu processamento por essa configuração.
- Instalações Calendar exclusivamente por variáveis de ambiente, sem um `connector_config` compartilhado, mantêm o caminho legado. A governança por grant descrita nesta entrega passa a valer quando essa configuração compartilhada existe; sua adoção automática é parte da consolidação posterior.

## Verificação e recuperação

- Instalação nova: testes de regressão existentes executam o migrator com todas as migrations em PostgreSQL descartável.
- Upgrade: a suíte do Hub aplica o SQL ordenado anterior, insere uma conexão/conversa/token legado e aplica a nova migration; verifica preservação e backfill.
- `409 integration_changed`: atualizar a tela antes de repetir. Não reenviar formulários antigos automaticamente.
- `integration_capability_denied`: conferir grant, capacidade e aplicativo habilitado. Permissão administrativa não concede automaticamente capacidades ao consumidor.
- Falha de teste Quo: conferir chave, acesso, canais e conectividade; valores/respostas sensíveis do fornecedor não são devolvidos no erro.
- Para conter problemas na interface nova: `INTEGRATION_HUB_ENABLED=false`. Para parar um conector: pausar a conexão. Para remover acesso aos dados: revogar o grant pertinente.
- Rollback de aplicação deve usar versão que já leia tokens criptografados. Após o backfill, a API antiga do Google que enviava o conteúdo da coluna diretamente como Bearer não é um rollback compatível. Preferir correção progressiva, mantendo schema e dados.
- Não remover tabelas novas nem restaurar dumps por cima de dados novos como recuperação automática. Para recuperação de desastre, restaurar banco e material criptográfico compatíveis pelo procedimento da instalação.

## Executar testes

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integrations
pnpm test:integrations:ai
pnpm test:integrations:ai:browser
pnpm test:integrations:workflows
pnpm test:integrations:workflows:browser
pnpm test:erp:financial
pnpm test:erp:analytics
pnpm test:demo
```

O teste de navegador reutiliza o padrão dos scripts locais existentes. Requer Playwright instalado, navegador disponível e `SCALYNS_PLAYWRIGHT_MODULE` apontando para o módulo instalado. `PLAYWRIGHT_BROWSERS_PATH` ou `SCALYNS_CHROME_PATH` podem selecionar o navegador já instalado:

```sh
pnpm test:integrations:browser
```

Somente assets locais, HTTP real da API, dados sintéticos e PostgreSQL descartável. Requisições externas do navegador são bloqueadas; transportes Quo/Google são sintéticos. Isso não comprova homologação nas contas dos fornecedores. Temas, responsividade, teclado e foco são verificados; não equivale a certificação completa de acessibilidade ou validação com todos os leitores de tela.

