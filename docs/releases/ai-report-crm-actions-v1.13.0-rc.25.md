# Ações de CRM a partir do relatório — v1.13.0-rc.25

## O que mudou

O relatório diário agora transforma os achados de Quo em sugestões de CRM:

- **Criar contato** quando a pessoa ainda não existe no CRM.
- **Atualizar contato** com nome, e-mail, telefone e campos personalizados.
- **Criar lead** no pipeline Sales, na primeira etapa aberta, quando não existe card ativo para o contato.
- **Atualizar o card existente** onde ele estiver, inclusive Sales, Clientes/Follow-up e Re-engagement.
- **Reabrir lead perdido ou arquivado**, mantendo o mesmo contato e registrando a evidência.
- **Criar atividades** e **work requests** como antes.
- Manter as ações de etapa existentes.

As ações continuam sendo sugestões. A aplicação é humana e transacional, com evidências, auditoria e deduplicação.

## Prioridade de resolução

Quando não há um lead vinculado diretamente à conversa, o relatório procura cards ativos do contato em todos os pipelines e prioriza:

1. Clientes/Follow-up;
2. Re-engagement;
3. Sales;
4. Cards perdidos ou arquivados, que serão reabertos.

Dentro do mesmo grupo, o card atualizado mais recentemente tem prioridade. Um cliente recorrente perdido é reaberto no Re-engagement quando esse pipeline existe.

## Contatos

- O contato é procurado por telefone/e-mail normalizado antes de criar um novo.
- Um contato criado pelo relatório é vinculado às conversas, mensagens, chamadas e identidades Quo do atendimento.
- Atualizações mesclam e-mails, telefones e campos personalizados em vez de apagar os valores existentes.
- Campos personalizados de contato aparecem na receita e precisam ser criados em Configurações.

## Revisão e aplicação

- O plano de ação agora filtra por Contatos, Leads, Atividades, Work requests e Etapas.
- É possível selecionar todas as sugestões ou aplicar todas de uma vez, até 500 ações.
- Cada ação mostra o pipeline, os valores propostos e as evidências.
- Falhas de conflito, permissão ou duplicidade ficam na própria ação para revisão.

## Migração

`0062_ai_report_crm_actions` amplia a restrição de tipos de `ai_report_actions` para os novos tipos de ação.

## Como testar

1. Faça o deploy da rc.25 e recarregue o CRM com `Ctrl+Shift+R`.
2. Abra **Automação → IA de comunicação → Relatórios**.
3. Gere um relatório com uma conversa de um contato sem lead.
4. Abra **Plano de ação**, confira a sugestão de criar contato/lead e aplique.
5. Confirme o contato, o card em Sales, o vínculo da conversa e as evidências.
6. Gere um novo relatório para um contato com card em Clientes ou Re-engagement e confira a atualização no card.
7. Marque um card como perdido, gere outro relatório e confira a sugestão de reabertura.
8. Use **Selecionar todas** e **Aplicar todas as sugeridas** para validar a execução em lote.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.25`
  - digest `sha256:d6099f67d41896a84b84d18de7376adbdb313ccea1480858d1ac294fe0614fbf`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.25`
  - digest `sha256:72d20ee1999ffcca4284424cde98a83376b5b341299d1d1fa87e055a6865605f`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

A migração `0062_ai_report_crm_actions` deve aparecer no log da API.

## Verificação

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 154 testes, 143 passando, 0 falhas, 11 integrações dependentes de banco skipadas.
- `node scripts/test-integrations.mjs --ai --browser`: 40/40, incluindo criação de contato e lead, campos personalizados, reabertura e browser.
- `node scripts/test-integration-images.mjs`: imagens rc.25 verificadas. O browser de imagem foi skipado sem `SCALYNS_PLAYWRIGHT_MODULE`; o browser real foi coberto pelo comando acima.
