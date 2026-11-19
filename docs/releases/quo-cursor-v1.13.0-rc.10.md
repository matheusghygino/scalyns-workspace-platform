# Quo contact pagination recovery — v1.13.0-rc.10

## Causa identificada

O Quo recusou `GET /v1/contacts` com HTTP 400, código `0800400`, indicando que `/pageToken` não era JSON válido depois da decodificação pelo provedor. O trecho `zw/…` correspondia ao prefixo `enc:v1:` da criptografia interna do CRM interpretado como Base64.

O campo `quo.contactsNextPageToken` terminava em `Token`, por isso a proteção de configurações o criptografava ao salvar uma configuração. A sincronização anterior enviava o valor armazenado diretamente à API.

O caso foi reproduzido em teste HTTP/PostgreSQL: sincronizar 20 páginas, salvar a configuração Quo e continuar a importação. Antes da correção, a continuação falhou com o mesmo `0800400 /pageToken`; após a correção, os contatos restantes e os nomes de conversas antigas foram atualizados.

## Correções

- Leitura de cursores legados em texto e de cursores criptografados. O valor opaco original é preservado na requisição Quo.
- Novos cursores são salvos criptografados imediatamente, usando a chave de criptografia já configurada na API.
- Cursores mascarados ou ilegíveis reiniciam a paginação antes da consulta.
- Um HTTP 400 especificamente em `/pageToken`, quando um cursor foi enviado, permite um único reinício pela primeira página na execução. Se o novo cursor também for recusado, a falha permanece visível e o marcador rejeitado é limpo.
- Outros erros de contatos, autenticação e limites mantêm seu diagnóstico. Cada execução continua limitada a 20 consultas de contatos, incluindo uma eventual consulta recusada. A continuidade usa o cursor persistido em rodadas seguintes.
- O progresso de páginas concluídas é preservado mesmo se uma página posterior falhar.
- A recuperação exibe o aviso **O marcador de paginação dos contatos foi renovado automaticamente**. Nomes e conversas já importadas são atualizados sem duplicar contatos e preservando nomes humanos.
- Logs e diagnósticos identificam o erro de cursor sem expor o cursor, seu conteúdo decodificado ou a cifra interna.

## Deploy

Imagens Linux/amd64 publicadas e conferidas no registry:

- API e worker: `matheushygino/scalyns-api:v1.13.0-rc.10`.
  - Digest: `sha256:83310b6d0b2de9f3be6041c94c3494d6334660b9a8230214fe20bf6994c4819a`.
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.10`.
  - Digest: `sha256:46040142c7a863f16ba7249ae3e4093d620d3540c6a80a27a1f9bb4530700995`.

Os manifests `deploy/scalyns-crm/docker-compose.yml` e `deploy/jsm/docker-compose.yml` usam essas tags. A correção reaproveita a chave existente e os campos JSON do banco; não exige nova migração. A última migração permanece `0050_ai_reconciliation`.

Depois de aplicar as novas tags no compose do servidor:

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
```

Recarregue o navegador com `Ctrl + Shift + R` e execute **Sync providers** uma vez. Em **Central de integrações → Quo → Sincronizações**, use **Tentar novamente o job** se a execução anterior estiver encerrada em **Falha — revisar**. A aplicação da imagem não reinicia automaticamente jobs já encerrados.

Agendas grandes continuam nas próximas rodadas do worker. A recuperação não exige editar a conexão nem limpar o banco manualmente.

## Verificação

- `node --import tsx/esm --test apps/api/src/modules/communications/quo-contact-cursor.test.ts apps/api/src/modules/communications/quo-client.test.ts apps/api/src/modules/communications/quo-contact.test.ts apps/api/src/modules/integrations/integration.credentials.test.ts apps/api/src/shared/logger.test.ts`
- `node scripts/test-integrations.mjs --communications` — 19 cenários, incluindo continuação após salvar configuração, cursor criptografado/legado, reinício limitado, nomes, isolamento e retomada de job encerrado.
- `node scripts/test-integrations.mjs --ai`
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`
- `node scripts/test-integration-images.mjs` — passou na verificação das imagens reais: testes compilados do cursor/cliente Quo em Linux/Node 22 com rede desabilitada; inicialização da API, worker, CRM/nginx e banco descartável; resolução de nomes no Inbox e histórico de diagnósticos. Navegador opcional não executado.

Provedores e credenciais dos testes são sintéticos; o PostgreSQL de integração é descartável.
