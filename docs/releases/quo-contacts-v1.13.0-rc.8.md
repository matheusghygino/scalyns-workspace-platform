# Quo contacts and automatic refresh — v1.13.0-rc.8

## Correções

- Leitura explícita do contrato Quo v1: `defaultFields.firstName`, `lastName`, `phoneNumbers[].value` e `emails[].value`. Rótulos como `mobile`, `home` e `work` não são nomes de clientes.
- Associação por todos os telefones do contato, incluindo secundários. Identidades reais do Quo têm preferência sobre identidades antigas `phone:...`.
- Atualização dos participantes de conversas já importadas, mesmo fora da página recente de conversas. A próxima importação repara os vínculos de nome existentes.
- O número interno Quo é excluído dos participantes externos. SMS e ligações usam os parâmetros `participants` e `phoneNumberId` documentados.
- Com criação de contatos habilitada na configuração Quo, números desconhecidos viram `Cliente +telefone`. Dados Quo posteriores enriquecem o mesmo contato. Nomes não provisórios e dados primários existentes são preservados.
- Falhas da consulta de contatos deixam de ser silenciosamente tratadas como uma agenda vazia. A paginação continua em execuções seguintes quando excede 20 páginas.

## Atualização automática

Após a primeira sincronização bem-sucedida, conexões Quo ativas, testadas e autorizadas com `communications.sync` são elegíveis a atualização aproximadamente a cada minuto. O worker agenda e processa jobs persistentes `quo.sync`, respeitando pausa, revogação, versão da conexão e limite de retentativas.

O administrador pode desativar **Atualizar contatos e conversas Quo automaticamente** na configuração Quo do CRM (`quo.autoSync=false`). O Inbox atualiza sua visualização a cada 15 segundos enquanto estiver visível. O histórico fica em **Central de integrações → Quo → Sincronizações**.

Este incremento utiliza consultas periódicas à API Quo; não registra webhooks Quo. A importação automática e a execução de receitas de IA são controles independentes.

## Deploy

Imagens Linux/amd64:

- `matheushygino/scalyns-api:v1.13.0-rc.8` — API e worker.
  - Digest publicado e conferido: `sha256:64c208f4ed317372d46c83bdeaa66a0c6e497625eccbd3a867a675e8570121b0`.
- `matheushygino/scalyns-crm-web:v1.13.0-rc.8` — CRM.
  - Digest publicado e conferido: `sha256:8f0152f58724e08a5a9b8e5df07b21d6d636ac1773d271c8c4f1f7445e9f60f4`.

Os manifests `deploy/scalyns-crm/docker-compose.yml` e `deploy/jsm/docker-compose.yml` referenciam essas versões. O servidor precisa usar as novas tags e `INTEGRATION_RUNTIME_ENABLED=true` na API, com o worker em execução e `INTERNAL_JOB_TOKEN` correspondente.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
```

Depois de atualizar, abra o Inbox e sincronize uma vez para reparar imediatamente os nomes/vínculos existentes. Acompanhe os jobs posteriores na aba Sincronizações do Quo. Não há nova migração de banco neste incremento; permanece `0050_ai_reconciliation`.

## Verificação

- `node --import tsx/esm --test apps/api/src/modules/communications/quo-contact.test.ts`
- `node scripts/test-integrations.mjs --communications`
- `node scripts/test-integrations.mjs --ai`
- `node scripts/test-integrations.mjs --runtime`
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`
- `node scripts/test-integration-images.mjs` — smoke das imagens API/worker/CRM com PostgreSQL descartável; executor Quo disponível. Cobertura de navegador opcional não executada.

Testes usam PostgreSQL descartável e respostas sintéticas no formato oficial do Quo; não utilizam credenciais reais.
