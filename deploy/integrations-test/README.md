# Homologação — Integration Hub / CRM

Este documento registra a RC atual de homologação. O script de build usa as versões **atuais** dos package.json; bundles anteriores permanecem preservados.

> **Candidata atual — Assistente com ações e MCP:** API `v1.14.0-rc.2`, CRM `v1.14.0-rc.2`, Platform `v1.10.0-rc.2`, ERP `v1.10.0-rc.2` e MCP `v0.2.0`. O Compose abaixo já aponta para essas tags e inclui o ERP. O assistente interno vem habilitado; o conector MCP permanece desabilitado até configurar HTTPS, issuer e o cliente OAuth do ChatGPT. Quando habilitado, ele expõe consultas e escritas de baixo risco com escopos próprios. Guia completo: [workspace-access-and-apps.md](../../docs/platform/workspace-access-and-apps.md) e [assistant-mcp.md](../../docs/integrations/assistant-mcp.md).

Pacote candidato, sem alteração automática na instalação da JSM. As imagens representam o checkout atual, incluindo as alterações preexistentes; o manifesto do bundle registra revisão-base, estado `working-tree`, IDs das imagens e SHA-256 do arquivo.

## Imagens

| Componente | Tag |
| --- | --- |
| CRM | `matheushygino/scalyns-crm-web:v1.10.0-rc.2` |
| API e worker | `matheushygino/scalyns-api:v1.10.0-rc.2` |
| Workspace | `matheushygino/scalyns-platform-web:v1.8.0-rc.1` |

Plataforma de build: `linux/amd64`. API e worker usam a mesma imagem e precisam ser atualizados juntos. ERP não exige imagem nova para esta homologação.

As três imagens foram construídas e verificadas em 28/10/2026. IDs e checksum do pacote estão em [images.rc1.json](./images.rc1.json). No ambiente de desenvolvimento, o bundle exportado está em `C:\Users\Matheus\AppData\Local\Temp\opencode\scalyns-integration-hub-v1.10.0-rc.2.tar`, com manifesto `.tar.json` ao lado.

## Testar localmente

Após construir ou carregar as imagens:

```sh
docker compose -f deploy/integrations-test/docker-compose.yml config --quiet
docker compose -f deploy/integrations-test/docker-compose.yml up -d
```

- CRM: <http://localhost:3301>
- Workspace: <http://localhost:3300>
- API: <http://localhost:4300/health>

Usar **localhost** nesses endereços para manter a origem configurada e os cookies. As portas ficam vinculadas somente ao loopback. Este Compose possui projeto/volume próprios e credenciais locais de teste, separadas dos nomes de configuração da instalação real. Não importar automaticamente a base produtiva ou suas campanhas; usar dados sintéticos/anonimizados.

Na primeira entrada, criar o owner e a empresa no fluxo de instalação. Abrir **CRM → Integrações → Conexões compartilhadas e permissões de aplicativos**. Conexões reais dependem de conta/credenciais autorizadas e callbacks adequados; as imagens não incluem credenciais de clientes.

O modo local vem com runtime habilitado para perfis compatíveis. É possível definir `TEST_INTEGRATION_RUNTIME_ENABLED=false` para verificar o caminho legado. Variáveis `TEST_*` permitem alterar portas/chaves/volume de teste sem reutilizar as variáveis produtivas por acidente.

Para encerrar sem remover os dados:

```sh
docker compose -f deploy/integrations-test/docker-compose.yml down
```

## Levar as imagens à máquina de teste/VPS

O build pode exportar um arquivo de imagens e um manifesto JSON ao lado dele:

```sh
node scripts/build-integration-images.mjs --archive /diretorio-existente/scalyns-integration-hub-v1.10.0-rc.2.tar
docker load --input scalyns-integration-hub-v1.10.0-rc.2.tar
```

Transferir o `.tar` e conferir seu SHA-256 com o manifesto antes de carregar. As tags são locais ao build/carregamento; não depender de `docker pull` dessas tags até uma publicação de registry ser feita explicitamente.

Para exportar exatamente as imagens locais já verificadas, sem reconstruí-las: `node scripts/build-integration-images.mjs --export-only --archive /diretorio-existente/bundle.tar`. O script recusa sobrescrever um arquivo existente.

## Teste da JSM no CRM standalone

Há um overlay opcional: `deploy/jsm/docker-compose.integrations-test.yml`. Ele seleciona as imagens candidatas, mantendo independente o manifesto estável existente.

Antes da troca: backup do banco e preservação da **mesma** `SECRETS_ENCRYPTION_KEY`; conferir configurações/tags e seguir [operação e recuperação](../../docs/integrations/operations.md). A API candidata aplica migrations aditivas `0045`/`0046` pelo comando já existente do manifesto. Não usar só a imagem CRM com uma API antiga.

Na pasta de deploy da máquina de teste, com ambos os manifests e o `.env` da instalação correta, conferir primeiro:

```sh
docker compose --env-file .env -f docker-compose.yml -f docker-compose.integrations-test.yml config --quiet
```

Depois da homologação/autorização operacional, a troca coordenada usa:

```sh
docker compose --env-file .env -f docker-compose.yml -f docker-compose.integrations-test.yml up -d scalyns_api scalyns_worker scalyns_crm_web
```

Esse comando não foi executado pela implementação. O overlay da JSM mantém `INTEGRATION_RUNTIME_ENABLED=false` por padrão. Habilitar explicitamente após conferir o perfil da conexão e a atualização do worker. OAuth iniciado pelo CRM compartilhado retorna ao próprio CRM; Portal não é obrigatório.

### Roteiro recomendado

1. Login, seleção de workspace, contatos/cards, Inbox e atividades existentes.
2. Conexões compartilhadas: campos secretos mascarados, grants, atividade, pausa e retomada. Não desconectar a conexão real como primeiro teste.
3. Quo: consultar histórico e, quando autorizado, usar o teste somente leitura. Não usar envio SMS/e-mail de teste em clientes reais sem autorização específica.
4. Jobber: conferir importações e conciliação existentes. Perfil com projeção legada de ganho continua no executor legado, preservando critério e efeitos existentes.
5. Em conta/workspace de homologação com perfil compatível e runtime habilitado: solicitar sync, ver o job/tentativas/checkpoints, conferir resultados e retentativa controlada.
6. Conferir Google Calendar individual, campanhas, dashboards e automações existentes nos fluxos autorizados.

Nesta RC ainda não há prazo automático de retorno de chamadas perdidas, importador LSA, quotes Jobber, consumidores financeiros ERP pelo Hub ou análise de IA. Esses itens continuam no planejamento; a interface não os apresenta como executores disponíveis.

## Recuperação

`INTEGRATION_HUB_ENABLED=false` oculta a administração nova. `INTEGRATION_RUNTIME_ENABLED=false` mantém o caminho legado para novas execuções; coordenar jobs em andamento antes da troca. Pausa e grants controlam cada conexão.

Após gravar/renovar credenciais criptografadas, uma imagem antiga que lia tokens Google em claro não é rollback compatível. Preferir correção progressiva; restauração de banco exige plano para não sobrescrever alterações posteriores e material criptográfico compatível. Não executar downgrade destrutivo das tabelas de runtime.
