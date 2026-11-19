# Workspace + CRM + ERP e ERP standalone — v1.8.0

Imagens publicadas para **Linux amd64**:

| Serviço | Imagem |
|---|---|
| API e worker | `matheushygino/scalyns-api:v1.8.0` |
| Workspace | `matheushygino/scalyns-platform-web:v1.7.0` |
| ERP, nos dois modos | `matheushygino/scalyns-erp-web:v1.8.0` |
| CRM integrado | `matheushygino/scalyns-crm-web:v1.6.1` |

[Release e digests](../../docs/releases/v1.8.0.md). Os comandos de servidor abaixo são para shell Linux na VPS, com Docker Compose e o Traefik existente na rede externa `edge`, entrypoint `websecure` e resolver `mytlschallenge`.

## Atualização v1.7.0 → v1.8.0

Para o novo dashboard, atualize **API e worker para `scalyns-api:v1.8.0` e ERP para `scalyns-erp-web:v1.8.0`**. Nos composes deste diretório, esses são os novos defaults. Se `.env`/Portainer define `SCALYNS_API_IMAGE` ou `SCALYNS_ERP_WEB_IMAGE`, ajuste os overrides também.

Após o backup habitual, na pasta e no projeto existentes:

```sh
docker compose config --quiet
docker compose pull scalyns_api scalyns_worker scalyns_erp_web
docker compose up -d scalyns_api scalyns_worker scalyns_erp_web
docker compose ps
docker compose logs --tail=100 scalyns_api scalyns_worker
```

Pelo Portainer, atualize as imagens/variáveis na mesma stack e faça o redeploy com pull das imagens novas. Não há migração de schema nem variável obrigatória nova para o dashboard. [Indicadores, permissões e funcionamento](../../docs/apps/erp/analytical-dashboard.md). Instalações anteriores à v1.7.0 devem seguir o roteiro completo abaixo para preservar uploads antes de introduzir os mounts persistentes.

## Arquivos

| Instalação | Compose | Template para uma instalação nova |
|---|---|---|
| Workspace existente | [workspace/docker-compose.yml](./workspace/docker-compose.yml) | [workspace/.env.example](./workspace/.env.example) |
| ERP dedicado | [erp/docker-compose.yml](./erp/docker-compose.yml) | [erp/.env.example](./erp/.env.example) |

O compose integrado mantém `platform.scalyns.cloud`, `crm.scalyns.cloud` e `erp.scalyns.cloud`, os nomes dos containers e `scalyns_postgres_cloud_data`. A variante `docker-compose.workspace-crm-erp.yml`, que usa outro host do portal, não é a base destes comandos.

O standalone tem banco e volumes próprios. Seu host padrão é **`erp-standalone.scalyns.cloud`**, configurável por `ERP_HOST`. Crie o registro DNS desse host apontando para a VPS. Quando os dois modos coexistem, mantenha hosts distintos.

## 1. Subir um ERP standalone novo

Envie `erp/docker-compose.yml` e `erp/.env.example` para uma pasta própria na VPS, por exemplo `/opt/scalyns/erp-standalone`, com os nomes `docker-compose.yml` e `.env.example`.

Dentro dessa pasta, somente na primeira instalação:

```sh
umask 077
if [ ! -e .env ]; then
  cp .env.example .env
fi
chmod 600 .env
openssl rand -hex 32
```

Gere quatro valores independentes com `openssl rand -hex 32` e preencha no `.env`:

- `POSTGRES_PASSWORD`
- `CSRF_SECRET`
- `SECRETS_ENCRYPTION_KEY`
- `INTERNAL_JOB_TOKEN`

Defina `ERP_HOST` para o domínio escolhido. SMTP pode ser configurado depois para os recursos de e-mail.

```sh
nano .env
docker network inspect edge >/dev/null
docker compose -p scalyns-erp-standalone --env-file .env config --quiet
docker compose -p scalyns-erp-standalone --env-file .env pull
docker compose -p scalyns-erp-standalone --env-file .env up -d
docker compose -p scalyns-erp-standalone --env-file .env ps
docker compose -p scalyns-erp-standalone --env-file .env logs --tail=100 scalyns_api scalyns_worker
curl -fsS https://erp-standalone.scalyns.cloud/api/health
```

Troque o host no `curl` se alterou `ERP_HOST`. Abra a URL do ERP e selecione **Configurar primeira instalação** para criar o proprietário e a empresa. Depois disso, a API bloqueia outro bootstrap com `owner_registration_disabled`; os próximos acessos usam o login normal.

Nas atualizações desse standalone, continue usando o mesmo `-p scalyns-erp-standalone`, pasta, `.env` e volumes. Para um standalone antigo já existente, preserve o nome de projeto original em vez de aplicar o nome sugerido para instalação nova.

## 2. Atualizar o Workspace existente

### Preparar arquivos e ambiente

Envie `workspace/docker-compose.yml` para a **pasta da stack atual** na VPS com o nome `docker-compose.v1.8.0.yml`. Mantenha o compose antigo para o registro da implantação anterior.

Use o `.env` atual, preservando `POSTGRES_PASSWORD`, `CSRF_SECRET`, `SECRETS_ENCRYPTION_KEY`, SMTP e integrações. Se ainda não existe `INTERNAL_JOB_TOKEN`, gere um novo com `openssl rand -hex 32` e acrescente-o ao `.env`; API e worker recebem o mesmo valor pelo compose.

Caso seu `.env` contenha overrides de imagem, ajuste-os para esta combinação:

```dotenv
SCALYNS_API_IMAGE=matheushygino/scalyns-api:v1.8.0
SCALYNS_PLATFORM_WEB_IMAGE=matheushygino/scalyns-platform-web:v1.7.0
SCALYNS_ERP_WEB_IMAGE=matheushygino/scalyns-erp-web:v1.8.0
SCALYNS_CRM_WEB_IMAGE=matheushygino/scalyns-crm-web:v1.6.1
```

Execute os blocos seguintes na mesma sessão SSH, dentro da pasta da stack. O projeto é obtido do Postgres existente para reutilizar o volume correto:

```sh
set -eu
PROJECT="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project" }}' scalyns_postgres_cloud)"
test -n "$PROJECT"
test "$PROJECT" != '<no value>'
test -f .env
test -f docker-compose.v1.8.0.yml

compose() {
  docker compose --project-name "$PROJECT" --env-file .env -f docker-compose.v1.8.0.yml "$@"
}

compose config --quiet
compose config --images
compose pull
```

`config --images` deve mostrar a combinação da tabela de imagens acima. O worker usa a mesma imagem da API. A validação `--quiet` não imprime as credenciais resolvidas.

### Backup e atualização

O novo compose persiste arquivos privados e imagens de e-mail. O bloco também copia `/app/uploads` do container antigo para os novos mounts, preservando arquivos que antes estavam apenas no container:

```sh
umask 077
BACKUP="./backup-pre-v1.8.0-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
cp .env "$BACKUP/stack.env"
if [ -f docker-compose.yml ]; then
  cp docker-compose.yml "$BACKUP/docker-compose.previous.yml"
fi
docker inspect --format '{{range .Mounts}}{{println .Destination .Name}}{{end}}' scalyns_postgres_cloud > "$BACKUP/postgres-volumes.txt"
HAS_UPLOADS="$(docker exec scalyns_api_cloud node -e "console.log(require('node:fs').existsSync('/app/uploads') ? 'yes' : 'no')")"

compose stop scalyns_worker scalyns_api
docker exec scalyns_postgres_cloud pg_dump -U scalyns -d scalyns_workspace_platform -Fc > "$BACKUP/database.dump"
if [ "$HAS_UPLOADS" = yes ]; then
  docker cp scalyns_api_cloud:/app/uploads "$BACKUP/uploads"
fi

compose create scalyns_api
if [ "$HAS_UPLOADS" = yes ]; then
  docker cp "$BACKUP/uploads/." scalyns_api_cloud:/app/uploads/
fi
compose up -d
compose ps
compose logs --tail=100 scalyns_api scalyns_worker
```

Migrações pendentes e seed executam antes da API; o worker aguarda o healthcheck da API. O banco e suas tabelas não são recriados. Não use `down -v` nem troque o nome de projeto/volume durante a atualização. Guarde o backup fora da VPS também; ele contém o `.env` e deve permanecer privado.

Depois de conferir a atualização, o novo arquivo pode substituir o compose padrão:

```sh
cp docker-compose.v1.8.0.yml docker-compose.yml
```

Para os próximos comandos, continue com `--project-name "$PROJECT"` ou com o nome original já configurado pela sua instalação.

### Conferir os três hosts

```sh
curl -fsS https://platform.scalyns.cloud/api/health
curl -fsS https://crm.scalyns.cloud/api/health
curl -fsS https://erp.scalyns.cloud/api/health
curl -fsS https://platform.scalyns.cloud/runtime-config.js
curl -fsS https://erp.scalyns.cloud/runtime-config.js
```

Entre no Workspace, selecione a empresa e abra CRM/ERP pelo launcher. Confirme a empresa selecionada, os cadastros e uma despesa parcialmente paga existente. API e worker devem estar em execução, com os schedulers concluindo sem erro de autenticação.

## URLs e sessões

As imagens Workspace/ERP leem somente estas variáveis **públicas** no início do container, gerando `/runtime-config.js` com `Cache-Control: no-store`:

| Variável | Uso |
|---|---|
| `SCALYNS_API_URL` | Base da API, `/api` nos dois composes |
| `SCALYNS_PLATFORM_URL` | Retorno do ERP ao portal; vazio no standalone |
| `SCALYNS_CRM_URL` | Destino CRM no launcher |
| `SCALYNS_ERP_URL` | Destino ERP no launcher |

Valores runtime têm prioridade sobre os `VITE_*` de build. Depois de mudar URLs, recrie o container com `up -d`. Apenas essas URLs são exportadas ao navegador.

- Workspace integrado: cookie `scalyns.sid`, `Domain=.scalyns.cloud`, compartilhado pelos três hosts.
- Standalone: cookie `scalyns.erp.sid`, sem `Domain`, restrito ao host dedicado. `ERP_SESSION_COOKIE_NAME` permite um nome próprio por instalação.
- As duas sessões podem coexistir no navegador. Cada modo autentica apenas em seu próprio banco.

## Build, push e verificação reproduzível

Na raiz do repositório, com Docker Linux:

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm test:erp:financial
pnpm test:erp:analytics

docker build --platform linux/amd64 --label org.opencontainers.image.version=1.8.0 -f Dockerfile.api.prod -t matheushygino/scalyns-api:v1.8.0 .
docker build --platform linux/amd64 --label org.opencontainers.image.version=1.8.0 -f Dockerfile.erp-web.prod -t matheushygino/scalyns-erp-web:v1.8.0 .
pnpm test:erp:release
```

`test:erp:release` usa bancos PostgreSQL descartáveis, imagens reais e um proxy HTTP de teste em loopback, removendo seus containers/rede ao final. Não usa `.env` da instalação. Para incluir Chrome, configure `SCALYNS_PLAYWRIGHT_MODULE` com o caminho absoluto do `index.mjs` de uma instalação de Playwright e `SCALYNS_CHROME_PATH` com o executável do navegador.

O teste de release utiliza Workspace `v1.7.0` e CRM `v1.6.1`, além da API/ERP `v1.8.0`. `SCALYNS_TEST_CRM_RELEASE` permite selecionar outra versão CRM para conferir compatibilidade. As tags da tabela já foram publicadas. Em releases futuras, use tags novas nos builds/composes e em `SCALYNS_TEST_RELEASE`, valide e publique:

```sh
TAG=vPROXIMA_VERSAO
docker push "matheushygino/scalyns-api:$TAG"
docker push "matheushygino/scalyns-erp-web:$TAG"
docker buildx imagetools inspect "matheushygino/scalyns-api:$TAG"
docker buildx imagetools inspect "matheushygino/scalyns-erp-web:$TAG"
```

## Escopo entregue

Fundação visual, Workspace, cadastros migrados, primeira entrega de [integridade financeira](../../docs/apps/erp/financial-integrity.md) e [dashboard analítico](../../docs/apps/erp/analytical-dashboard.md). A continuidade regional/operacional e o histórico individual de saídas estão no [planejamento aprovado](../../docs/product/erp-workspace-evolution-plan.md).
