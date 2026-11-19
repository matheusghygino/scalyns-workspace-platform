# Homologação — Quo + OpenAI 7.1

> Candidata atual: para o motor de workflows use [workflows.md](./workflows.md) com CRM/API `1.12.0-rc.1`. O overlay desta pasta já aponta para essas tags; este documento permanece como histórico da entrega 7.1.

Candidata separada da RC anterior de infraestrutura. CRM `1.11.1-rc.1`, API `1.11.0-rc.1`, worker `1.2.0-rc.1` (mesma imagem API), Workspace `1.9.0-rc.1`; `linux/amd64`. Fonte: checkout com alterações preexistentes, sem commit novo. Imagens construídas, smoke aprovado, **publicadas no Docker Hub** e o `docker pull` foi reconferido. IDs/digests/checksum em [images.communication-ai-rc1.json](./images.communication-ai-rc1.json) e [images.openai-catalog-rc1.json](./images.openai-catalog-rc1.json).

| Componente | Tag |
| --- | --- |
| CRM | `matheushygino/scalyns-crm-web:v1.11.1-rc.1` |
| API/worker | `matheushygino/scalyns-api:v1.11.0-rc.1` |
| Workspace | `matheushygino/scalyns-platform-web:v1.9.0-rc.1` |

## Correção 1.11.1 — visibilidade do OpenAI

- O catálogo do CRM agora é **orientado pela API**: provedores liberados sem entrada rica não desaparecem; exibem um card fallback que abre a Central compartilhada.
- OpenAI tem categoria **Inteligência Artificial**, card de destaque, tutorial e aviso de BYOK.
- Em **Integrações → OpenAI → Configuração**, o botão **Abrir Central de integrações** leva ao Hub, onde ficam chave, teste somente leitura, grants e pausa. Um único fluxo auditável para todos os provedores.
- O link da seção **Automações → IA** também abre o Hub diretamente (`?page=connectors&hub=1`).
- Nenhuma migração nova; a API permanece `1.11.0-rc.1`. Basta atualizar o CRM.

Verificado em navegador real (pt-BR/en, claro/escuro, 320/768/1440 px): OpenAI visível, detalhe abre, botão leva ao Hub com OpenAI listado e retorno ao catálogo funciona. Smoke das imagens repetido após o rebuild.

As tags estão públicas no Docker Hub (`docker.io`). Em uma máquina com acesso ao registry:

```sh
docker pull matheushygino/scalyns-crm-web:v1.11.1-rc.1
docker pull matheushygino/scalyns-api:v1.11.0-rc.1
docker pull matheushygino/scalyns-platform-web:v1.9.0-rc.1
```

Índices OCI publicados (com attestation de build e o manifesto `linux/amd64`): CRM `v1.11.1-rc.1` `sha256:a3a4f76…7c7`, API `sha256:e30376c…08f43`, Workspace `sha256:d129c575…66b490`. Os digests de plataforma estão nos manifestos JSON.

Fallback offline: bundle `C:\Users\Matheus\AppData\Local\Temp\opencode\scalyns-communication-ai-v1.11.0-rc.1-final.tar`, SHA-256 `e8aa8ef235870e2d09a9452830e69d4e15eb7fd596c7227f4420e79422ecd6fd`; carregar com `docker load --input <arquivo>`. Inclui a auditoria atômica das falhas de teste OpenAI. Depois de reconstruir a API, o smoke foi aprovado novamente e essas mesmas imagens foram exportadas por `--export-only`, sem reconstrução durante a exportação.

Bundle somente do CRM corrigido: `scalyns-openai-catalog-v1.11.1-rc.1.tar`, SHA-256 `f83390f609f162f53d178db4be1739d8da902bf0690db9f1e72d47e8ed7a88f5`. Use quando a API já estiver em `v1.11.0-rc.1`.

## Teste local isolado

O overlay troca as imagens e usa projeto/volume `scalyns-communication-ai-test`, separado da RC anterior. A base fornece portas loopback, banco descartável de homologação e runtime habilitado. As imagens podem ser puxadas do Docker Hub; para uso offline, carregar o bundle antes de iniciar.

```sh
docker compose -f deploy/integrations-test/docker-compose.yml -f deploy/integrations-test/docker-compose.communication-ai.yml config --quiet
docker compose -f deploy/integrations-test/docker-compose.yml -f deploy/integrations-test/docker-compose.communication-ai.yml up -d
```

CRM `http://localhost:3301`, Workspace `http://localhost:3300`, API `http://localhost:4300/health`. Se outra homologação estiver usando as portas, escolher `TEST_CRM_PORT`, `TEST_WORKSPACE_PORT`, `TEST_API_PORT` próprios. Não importar automaticamente dados/campanhas produtivas.

1. Criar owner/workspace; conferir contatos, leads, Inbox e atividades.
2. Conectar/testar Quo e OpenAI na administração compartilhada; somente contas autorizadas. Teste OpenAI consulta modelo sem inferência. Conferir campos mascarados, pausa e grants.
3. Autorizar OpenAI `ai.read/analyze/apply` e Quo `communications.read/analyze`; importar Quo separadamente com `communications.sync`.
4. Em **Automações → IA**, personalizar um modelo, números, pipeline, fontes, campos/transições e limites. Começar por revisão, sem agendamento.
5. No **Inbox → IA / lead vinculado**, confirmar vínculo com lead existente, solicitar análise, conferir os trechos/avisos/consumo; editar/desmarcar/aprovar ou descartar propostas. Conferir o mesmo resultado no card.
6. Editar um lead antes de aprovar uma análise antiga e verificar bloqueio por alteração. Só testar automático limitado/agendamento em registros próprios de homologação, após configuração explícita.

Chamadas dependem do plano/acesso e conteúdo concluído do Quo; não se envia áudio. Sem inferência real de OpenAI nesta verificação automatizada. Guia funcional e limites: [communication-ai.md](../../docs/integrations/communication-ai.md).

## Operação

A API aplica migrations aditivas até `0047`; preservar a chave existente em upgrades e coordenar API/worker. `INTEGRATION_RUNTIME_ENABLED=false` impede novos processamentos de IA; pausa/grants controlam a conexão. Mudanças de política invalidam propostas anteriores. Resultado incerto retém reserva e não é repetido silenciosamente.

Nenhuma instalação da JSM foi atualizada por este incremento. O overlay JSM da RC anterior continua selecionando a RC anterior. Procedimento operacional: [operations.md](../../docs/integrations/operations.md).

Verificação das imagens: `pnpm images:integrations`, `pnpm test:integrations:images` com Playwright e exportação `node scripts/build-integration-images.mjs --export-only --archive <arquivo-novo.tar>`. O smoke usou migrations/seeds e sessão/CSRF reais, Hub/Jobber, credencial OpenAI criptografada sem grant, configuração/receita IA visual, nginx runtime, Workspace e worker em rede/banco descartáveis. Não houve push de registry, inferência externa ou deploy de cliente.
