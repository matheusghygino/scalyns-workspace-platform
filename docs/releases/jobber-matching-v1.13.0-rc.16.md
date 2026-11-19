# Jobber matching, vínculo visível e lotes rápidos — v1.13.0-rc.16

## Correspondência

- Contatos e leads agora exibem **candidatos** encontrados por:
  - ID externo/vínculo Jobber;
  - telefone e e-mail primários/secundários;
  - empresa/organização, domínio, telefone e e-mail;
  - endereço;
  - nome exato ou aproximado.
- Telefone/e-mail com um único candidato forte continuam elegíveis para vínculo automático. Vários candidatos ficam pendentes para confirmação.
- Nome, empresa e endereço são sugestões; não são aplicados automaticamente.
- Contatos já vinculados a outro cliente Jobber não são sugeridos.
- Candidatos de lead incluem contato, telefone, e-mail e etapa quando disponíveis.

## Vínculo explícito na tela

- Cada linha pendente de contato/lead tem o botão **Vincular existente**.
- Falhas de correspondência ambígua mostram **Resolver correspondência**, que abre o registro já no modo de vínculo.
- O detalhe mostra uma seção **Possíveis correspondências no CRM**, com telefone, e-mail, empresa, endereço, motivo e confiança.
- O botão **Vincular este registro** associa diretamente sem criar contato/lead duplicado.
- A busca manual continua disponível por nome, telefone ou e-mail, com texto explicando que o vínculo não duplica registros.
- A mensagem de ambiguidade agora indica exatamente usar **Vincular existente**.

## Performance

- Removida a reconstrução completa do histórico de serviços em **cada** contato/lead conciliado.
- Ações atualizam apenas o job/visita afetado e recalculam apenas os leads/contatos relacionados.
- O lifecycle não recompila todo o histórico Jobber a cada execução e só atualiza o card quando os fatos mudaram.
- Ações em lote usam um novo endpoint `POST /connectors/jobber/actions/batch`, processando até 25 itens por requisição com resultados individuais.
- Vínculo em lote:
  - **Vincular contatos/leads sugeridos** associa cada item selecionado à sua correspondência única de confiança ≥95%; itens ambíguos não são escolhidos automaticamente.
  - **Vincular selecionados a um registro** permite escolher um contato/lead e vincular todos os itens selecionados a ele, útil para duplicatas do Jobber do mesmo cliente ou vários jobs do mesmo lead.
- Os dois fluxos usam o endpoint de batch e a mesma validação transacional/idempotente.
- A tela mostra progresso por bloco, remove os sucessos, mantém falhas selecionadas e recarrega a fila uma única vez.
- Objetivo: lotes de 100 deixam de executar 100 transações completas e 100 recarregamentos.

## Endpoint novo

`POST /connectors/jobber/actions/batch`

Corpo:

```json
{
  "action": "create-contact",
  "items": [{ "key": "contacts:jb-1", "jobberId": "jb-1" }]
}
```

Resposta: `results` com `key`, `ok`, dados do item ou `error` individual. A rota valida a permissão da ação, o workspace e a conexão; cada item continua transacional e idempotente.

## Deploy

Imagens API/worker e CRM: `v1.13.0-rc.16`. Manifests `deploy/jsm` e `deploy/scalyns-crm` atualizados. Sem nova migração; a última continua `0056_sms_delivery_diagnostics`.

- API/worker: digest `sha256:30c4a6c12f83107bff9a468e6426df9279cec3ee21f7c94eda676d0a288f3406`.
- CRM: digest `sha256:b1627ffd2e34d31c73845fc8bc6d4f05953000e416abec8e86c1711128064804`.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=100 scalyns_api scalyns_worker
```

Depois de subir, recarregue com `Ctrl+Shift+R`:

1. Abra **Jobber Ops → Contatos**.
2. Localize um item com “possível correspondência”.
3. Clique em **Vincular existente** na própria linha.
4. Confira os dados na seção **Possíveis correspondências no CRM** e clique em **Vincular este registro**.
5. Para lotes, selecione os itens e execute; o progresso aparece por bloco.

## Verificação

- `pnpm typecheck`, lint da API e do CRM.
- `node scripts/test-integrations.mjs --jobber --browser`: candidatos ambíguos, vínculo explícito, ação em lote, criação/reconciliação, persistência após reload.
- `node scripts/test-integrations.mjs --lifecycle`.
- `node scripts/test-integrations.mjs` e `--acquisition`, `--runtime`, `--ai`.
- `node scripts/test-integration-images.mjs` com Chrome.

Fornecedores seguem sintéticos nos testes; a validação final deve ser feita com os registros reais do Jobber.
