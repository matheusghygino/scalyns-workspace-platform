# Quo Inbox: recent conversations, paging and freshness — v1.13.0-rc.11

## Problema

A instalação registrava uma execução bem-sucedida em 02/11, mas o Inbox continuava com atividade de 31/10. O fluxo anterior consultava apenas uma página de conversas por número, uma página de mensagens e uma página de ligações. A listagem do CRM também parava em 100 registros e não atualizava consistentemente a data de atividade em mensagens enviadas, ligações e reimportações.

## Importação Quo

- Todos os números são visitados antes da agenda de contatos. Cada número recebe uma consulta inicial sem filtros de data e uma consulta incremental por `updatedAfter` / `updatedBefore`.
- A consulta sem filtro também protege a descoberta de conversas cujo `updatedAt` é nulo, conforme o contrato v1. O catálogo completo tem paginação persistente sem filtro de data.
- Janelas incrementais fixas se sobrepõem por cinco minutos. As páginas seguintes continuam por número e por conversa, com cursores protegidos em repouso.
- Mensagens e ligações têm paginação própria e limites de trabalho separados para atualização recente e histórico. Trabalho em rodízio evita que um número ocupado monopolize os demais.
- O worker usa páginas de 50 conversas e até duas páginas de contatos por rodada. O restante continua em rodadas seguintes. O endpoint mantém compatibilidade com os limites anteriores quando esses parâmetros são omitidos.
- Um cursor de conversas/interações recusado especificamente por `/pageToken` permite um reinício limitado do mesmo intervalo. Erros permanecem identificáveis no diagnóstico.
- A conexão é serializada entre sincronização manual e worker, evitando sobrescrita concorrente dos checkpoints. Pausa, revogação e fencing do worker continuam sendo respeitados.
- Backfill de mensagens históricas não dispara novos eventos de automação para esse histórico. Vínculos manuais de leads e nomes humanos são preservados.

## Inbox e painel

- A última atividade avança com mensagens recebidas/enviadas e ligações, inclusive em reimportações, sem regredir.
- A prévia e o indicador de direção consideram a interação mais recente, comparando mensagens e ligações pelo horário real.
- Datas vazias ficam no fim da lista. Paginação por cursor permite **Carregar mais conversas**, além dos 100 registros iniciais.
- Busca por nome/telefone, número Quo, canal e filtros são aplicados antes do limite de página. Cursores ficam vinculados ao workspace e aos filtros.
- Atualizações periódicas preservam a conversa selecionada e as páginas já carregadas, descartando respostas de requisições substituídas.
- O painel separa **Última execução**, **Atividade mais recente importada**, **Consulta recente verificada até** e pendências de agenda/histórico. Há cobertura detalhada por número.
- Uma rodada concluída pode ter continuidade pendente; a etapa Inbox não indica importação completa enquanto houver páginas pendentes.

## Migração e deploy

Nova migração: `0051_quo_conversation_sync`.

Ela adiciona o estado de paginação das conversas e um índice de consultas de ligações. Também repara datas de atividade antigas com base nas mensagens e ligações já armazenadas, incluindo mensagens enviadas. O upgrade de um banco em `0050_ai_reconciliation` foi coberto em teste.

Imagens Linux/amd64 publicadas e conferidas no registry:

- API e worker: `matheushygino/scalyns-api:v1.13.0-rc.11`.
  - Digest: `sha256:297c030e6d1630daa2532786f3ac876ce35b25a7dc2063cbaddc7e33585c99ac`.
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.11`.
  - Digest: `sha256:cac5550695e8d2d5cd3ae39020a71ea2e912b6424e64e2ff93c835738a3741e7`.

Os manifests locais `deploy/scalyns-crm/docker-compose.yml` e `deploy/jsm/docker-compose.yml` usam essas tags. A API desses manifests executa migrações no início.

Depois de aplicar as tags no compose do servidor:

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
```

Recarregue com `Ctrl + Shift + R`. Execute **Sync providers** ou retome um job encerrado em **Quo → Sincronizações → Tentar novamente o job**. Acompanhe as datas de atividade e a cobertura por número; agendas e históricos grandes continuam nas próximas rodadas.

## Verificação

- `node scripts/test-integrations.mjs --communications`: migração de rc.10, sete números/175 conversas, `updatedAt` nulo, conversas criadas há mais de 30 dias com nova atividade, páginas seguintes de mensagens/ligações, checkpoints entre rodadas, nomes, busca além da primeira página, isolamento e concorrência.
- `node scripts/test-integrations.mjs --ai`
- `node scripts/test-integrations.mjs --runtime`
- `node scripts/test-integrations.mjs`
- Testes unitários de cursores, estado incremental, metadados públicos, credenciais e redaction.
- `pnpm typecheck`
- `pnpm --filter @scalyns/api lint`
- `node scripts/test-integration-images.mjs --quo-inbox`: verificação das imagens, testes compilados em Node 22 com rede desabilitada e cenário de navegador com 121 conversas, nome Quo, carregar mais, atualização periódica, seleção preservada e busca. Requer `SCALYNS_PLAYWRIGHT_MODULE` e Chrome/Chromium configurados.

Os cenários utilizam PostgreSQL descartável e provedores/dados sintéticos, sem credenciais reais Quo.

Resultado: 25 cenários Quo passaram, além das suítes de IA, Hub e runtime, testes unitários, typecheck, lint e smoke das imagens. O cenário de navegador foi executado com Chrome real e passou, incluindo atualização periódica após nova atividade, seleção preservada e busca fora da primeira página.
