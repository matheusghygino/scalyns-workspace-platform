# Publicação manual das demonstrações — v1.9.0

Hotfix de acesso: código e imagem local da API `v1.9.1` preparados, com diagnóstico da
validação Turnstile e falhas transitórias. O push foi recusado pelo Docker Hub por falta de
autorização; os composes continuam na imagem disponível `v1.9.0` até concluir a publicação.
O site já tem novo build local dos formulários. Veja [diagnóstico de acesso](./demo-access-troubleshooting.md),
inclusive comparação privada das chaves CRM/ERP e conferência do certificado HTTPS.

## Entregas

- ERP: **https://erp-demo.scalyns.cloud**, stack própria em `deploy/demo-erp/`.
- CRM: **https://demo.scalyns.cloud**, compose atualizado em `deploy/demo-crm/`.
- Site: páginas `/erp` e `/en/erp`, divulgação na home e formulário próprio.
- Imagens publicadas: `matheushygino/scalyns-{api,erp-web,crm-web}:v1.9.0`.

O deploy será executado pelo responsável pela VPS. A implementação e as imagens prontas não
significam que o DNS, os containers remotos ou o site em produção já foram atualizados.

## 1. DNS

Na zona `scalyns.cloud`, crie:

```text
Tipo:   CNAME
Nome:   erp-demo
Destino: server.scalyns.cloud
```

O Traefik existente usa a rede `edge`, entrada `websecure` e resolver `mytlschallenge`.

## 2. Copiar os arquivos para a VPS

Há dois pacotes de entrega, sem arquivos `.env` privados:

- `scalyns-demos-v1.9.0.tar.gz`: composes, modelo de configuração ERP e documentação.
- `scalyns-site-v1.9.0.tar.gz`: conteúdo estático do build do site.

Também é possível copiar os arquivos diretamente dos dois repositórios locais. Envie os pacotes
para a VPS pelo seu método habitual (SCP/SFTP). Depois, na VPS:

```bash
mkdir -p ~/scalyns/releases/v1.9.0
tar -xzf /caminho/scalyns-demos-v1.9.0.tar.gz -C ~/scalyns/releases/v1.9.0
```

## 3. Subir a demo ERP

```bash
mkdir -p ~/scalyns/demo-erp
cp ~/scalyns/releases/v1.9.0/deploy/demo-erp/docker-compose.yml ~/scalyns/demo-erp/docker-compose.yml
cp -n ~/scalyns/releases/v1.9.0/deploy/demo-erp/.env.example ~/scalyns/demo-erp/.env
nano ~/scalyns/demo-erp/.env
```

Substitua os quatro valores de configuração abaixo por valores independentes gerados, por exemplo,
com `openssl rand -hex 32`:

```text
POSTGRES_PASSWORD
CSRF_SECRET
SECRETS_ENCRYPTION_KEY
INTERNAL_JOB_TOKEN
```

Em `TURNSTILE_SECRET`, configure a chave secreta que corresponde ao widget do formulário no site,
a mesma já usada pela demo CRM. Os demais parâmetros já têm os valores combinados: 60 minutos
de sessão, 15 minutos para o link de entrada e 20 sessões simultâneas.

Execute:

```bash
docker compose --project-directory ~/scalyns/demo-erp config --quiet
docker compose --project-directory ~/scalyns/demo-erp pull
docker compose --project-directory ~/scalyns/demo-erp up -d
docker compose --project-directory ~/scalyns/demo-erp ps
curl -fsS https://erp-demo.scalyns.cloud/api/health
curl -fsS https://erp-demo.scalyns.cloud/api/demo/config
```

O último comando deve retornar `enabled: true`, `appKey: erp`, `sessionMinutes: 60`.
Não crie um proprietário manualmente: o visitante entra pelo formulário e recebe o sandbox próprio.

## 4. Aplicar as restrições na demo CRM

Use a **pasta da stack CRM demo que já existe na VPS**. Se ela for `~/scalyns/web-demo-crm`, por exemplo:

```bash
CRM_DEMO_DIR=~/scalyns/web-demo-crm
test -f "$CRM_DEMO_DIR/.env" && test -f "$CRM_DEMO_DIR/docker-compose.yml"
cp "$CRM_DEMO_DIR/docker-compose.yml" "$CRM_DEMO_DIR/docker-compose.before-v1.9.0.yml"
cp ~/scalyns/releases/v1.9.0/deploy/demo-crm/docker-compose.yml "$CRM_DEMO_DIR/docker-compose.yml"
docker compose --project-directory "$CRM_DEMO_DIR" config --quiet
docker compose --project-directory "$CRM_DEMO_DIR" pull
docker compose --project-directory "$CRM_DEMO_DIR" up -d
curl -fsS https://demo.scalyns.cloud/api/demo/config
```

Preserve o `.env` e os volumes existentes. O compose atualizado define `DEMO_APP=crm`, cookie próprio,
API/worker/web `v1.9.0`, worker somente de limpeza e os limites de anexos (5 MiB/arquivo, 50 MiB/sandbox).
Solicite uma nova demonstração após a atualização para usar o novo cookie.

## 5. Publicar o site

O repositório local é `C:\Users\Matheus\Documents\dev\astro\scalyns`. O build já foi gerado em `dist/`
e também está no pacote estático. Publique o conteúdo do pacote no diretório servido pelo site,
seguindo a organização atual da VPS. O pacote não precisa de Node em produção.

Se preferir gerar novamente o build, no repositório atualizado execute:

```bash
npm ci
npm run build
```

As origens públicas de demonstração já são os padrões:

```dotenv
PUBLIC_DEMO_API_URL=https://demo.scalyns.cloud
PUBLIC_ERP_DEMO_API_URL=https://erp-demo.scalyns.cloud
```

Nenhuma chave secreta entra nas variáveis públicas do site. O script remoto que busca código no Git
somente receberá as alterações depois que elas forem enviadas ao repositório remoto; o pacote estático
permite publicar o build entregue diretamente.

## 6. Conferir no navegador

- `https://scalyns.com/erp?lang=pt`: formulário → ERP em português/BRL.
- `https://scalyns.com/en/erp?lang=en`: formulário → ERP em inglês/USD.
- `https://scalyns.com/crm?lang=pt`: fluxo CRM preservado.
- Banner de demonstração e contador visíveis nos dois produtos.
- Administração, configurações de conexão e convites indisponíveis.
- Cada solicitação cria dados exclusivos; a expiração devolve ao formulário do produto.
- Em ambas as demos, chamadas diretas a administração/convites retornam `403 demo_restricted`.

Os testes locais de formulário usam serviços externos simulados; esta conferência final valida
também os valores reais do Turnstile, o DNS e a publicação do site.
