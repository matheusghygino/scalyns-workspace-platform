# Quo sync diagnostics and Inbox names — v1.13.0-rc.9

## Motivação

Os logs de 02/11/2026 confirmaram falhas tanto na sincronização manual quanto no job Quo persistente. A fila respondia HTTP 200 por ter processado a tentativa, enquanto o job registrava `quo_request_failed`. A resposta original do provedor era descartada. O teste de credenciais consulta somente `/v1/phone-numbers` e não comprova acesso aos outros endpoints.

Este incremento preserva os detalhes necessários para diagnosticar a conta real após o rollout. Não foi feita uma consulta com credenciais de produção; a causa exata daquele `400` ainda depende do novo diagnóstico.

## Correções

- Cliente Quo v1 com diagnóstico sanitizado: endpoint, método, status original, código/título/mensagem do provedor, caminhos de validação, trace e referência de correlação. A mesma referência acompanha o erro HTTP manual ou o histórico do job automático e o log da API.
- Falhas de rede, timeout, formato de resposta e limite de requisições são distinguíveis. Retentativas automáticas respeitam `Retry-After` e backoff. Erros permanentes encerram o job para revisão e permitem retry explícito.
- A resposta nunca inclui headers, chave API, query completa, `errors[].value`, schema ou corpo bruto do provedor. Mensagens são limitadas e sanitizadas.
- Falhas localizadas em contatos, conversas, mensagens ou ligações preservam importações independentes. Resultados incompletos retornam erro com diagnóstico e contagens parciais; o histórico mantém esses dados por tentativa. Falhas globais de autenticação, rate limit ou indisponibilidade interrompem novas consultas.
- Participantes de conversas podem ser números curtos ou `Anonymous`, `Blocked` e `Restricted`. A consulta de mensagens só recebe participantes E.164 e grupos de até 10 pessoas. Grupos maiores mantêm todos os participantes, com aviso visível. A consulta de ligações mantém seu limite documentado de um participante externo.
- Identificadores anônimos são distintos entre si e não geram contatos CRM com telefones inválidos.
- O Inbox resolve nomes também a partir das identidades já importadas da mesma conexão/workspace. Nomes reconhecidos aparecem na lista, no cabeçalho e no painel lateral, inclusive quando faltam vínculos antigos de participantes ou uma consulta posterior de mensagens falha.
- Conversas fora da página recente têm seus participantes reparados usando os dados persistidos. Nomes reais em `defaultFields`, telefones secundários, títulos personalizados Quo e nomes humanos do CRM continuam sendo respeitados.

## Deploy

Imagens Linux/amd64 publicadas e conferidas no registry:

- API e worker: `matheushygino/scalyns-api:v1.13.0-rc.9`.
  - Digest: `sha256:d0b20cb33126591c7af9b6c5d8ec42bbbaf89544f7001602c0e3ef798f631966`.
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.9`.
  - Digest: `sha256:2ffba6ed0f686fa859538ffab77cc9c4d55368552139d2278d14de5f6618896c`.

Os manifests `deploy/scalyns-crm/docker-compose.yml` e `deploy/jsm/docker-compose.yml` referenciam essas tags. Sem nova migração; os diagnósticos usam os campos JSON existentes. A última migração permanece `0050_ai_reconciliation`.

Depois de aplicar as tags no compose usado pelo servidor:

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --since=10m --tail=200 --timestamps -f scalyns_api scalyns_worker
```

Recarregue o navegador e execute **Sync providers** ou use **Central de integrações → Quo → Sincronizações**. Se o job antigo estiver em **Falha — revisar**, use **Tentar novamente o job** para capturar um diagnóstico novo. Re-testar a conexão não reinicia um job encerrado.

No Inbox, uma falha parcial também recarrega os dados importados antes de mostrar o diagnóstico. Envie o endpoint, status, código/mensagem e trace exibidos para identificar a resposta real da conta. Os detalhes ficam visíveis no CRM, sem necessidade de acesso ao terminal.

## Documentação conferida

Foi comparada a especificação OpenAPI v1 dos cinco endpoints consumidos, inclusive parâmetros, limites e formato de participantes:

- [Especificação oficial v1](https://openphone-public-api-prod.s3.us-west-2.amazonaws.com/public/openphone-public-api-v1-prod.json)
- [List contacts](https://www.quo.com/docs/mdx/api-reference/contacts/list-contacts.md)
- [List conversations](https://www.quo.com/docs/mdx/api-reference/conversations/list-conversations.md)
- [List messages](https://www.quo.com/docs/mdx/api-reference/messages/list-messages.md)
- [List calls](https://www.quo.com/docs/mdx/api-reference/calls/list-calls.md)
- [Rate limits](https://www.quo.com/docs/mdx/api-reference/rate-limits.md): 10 requisições/segundo/chave.
- [Versioning](https://www.quo.com/docs/2026-03-30/versioning.md): v1 continua suportada. O cabeçalho da API datada pertence ao contrato novo.

## Verificação

- `node --import tsx/esm --test apps/api/src/modules/communications/quo-client.test.ts apps/api/src/modules/communications/quo-contact.test.ts apps/api/src/shared/logger.test.ts`
- `node scripts/test-integrations.mjs --communications`
- `node scripts/test-integrations.mjs --runtime`
- `node scripts/test-integrations.mjs --ai`
- `node scripts/test-integrations.mjs`
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`
- `node scripts/test-integration-images.mjs` — inicialização das imagens reais com migrações/seeds, API, worker e nginx; nome Quo recuperado no Inbox sem vínculo de participante e diagnóstico mantido no histórico, usando dados sintéticos.

Testes usam PostgreSQL descartável e provedores sintéticos. As suítes de integração passaram; verificações de navegador opcionais não foram executadas.
