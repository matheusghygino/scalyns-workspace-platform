# Clientes, histórico de serviços e Dashboard analítico — v1.13.0-rc.14

## Escopo

- Jobber Ops: restauração de contatos arquivados, reparo de vínculos órfãos e lotes/paginação de 100 registros.
- Campo nativo **Scheduled**, primeiro/último/próximo serviço e contagem de serviços realizados.
- Histórico individual de serviços (`crm_services`) derivado de visitas do Jobber, sem duplicar visitas no total.
- Pipeline de clientes renomeado para **Clientes**; cards são ganhos, exceto Perdido, sem criar uma segunda venda.
- Dashboard com seções Comercial, Clientes e serviços e Campanhas, incluindo métricas de recorrência e Google Ads.
- Métricas comerciais usam a venda de origem congelada; cards de carteira não entram como novas vendas.

## Migração

`0055_customer_service_history` (aditiva, executada pelo migrator na inicialização da API):

- adiciona `purpose` aos pipelines e migra os pipelines nativos existentes;
- renomeia o pipeline padrão de Follow-up para **Clientes** sem sobrescrever nomes personalizados;
- adiciona campos nativos de serviço/agendamento/comercial em `leads`;
- cria a view `crm_commercial_leads` para leitura comercial sem duplicação;
- cria `crm_services` e preenche o histórico a partir de jobs/visitas já importados;
- cria o campo de controle `template_version` nos dashboards;
- migra o campo customizado legado “Scheduled” quando identificável e preserva o valor.

Datas ausentes não são inferidas pela data da importação. A conclusão de uma visita confirmada sem `completedAt` usa a data/hora agendada e fica marcada com `completionDateSource=confirmed_schedule`.

## Comportamento funcional

### Contatos do Jobber

- Contato vinculado arquivado: a ação explícita de criar/importar contato restaura o mesmo registro, mantendo ID e histórico.
- Vínculo apontando para contato inexistente: o vínculo é reparado e um contato válido é criado ou reutilizado.
- Falhas de permissão/ambiguidade continuam explícitas e não criam duplicatas.

### Jobber Ops

- 100 registros por página por padrão (opções 100/250/500), busca e paginação no servidor.
- Contadores usam o total real da fila, não apenas a página carregada.
- Ações em lote processam a página exibida; falhas permanecem selecionadas para retentativa.

### Serviços

- Cada visita concluída conta uma vez.
- Um job com visitas não conta como serviço adicional; seu total aparece separado como total do job.
- Reimportar jobs/visitas é idempotente.
- A tela do lead mostra histórico, primeiro/último/próximo serviço e total realizado.
- Usuários com permissão de atualização podem registrar serviços manuais; o ID da requisição evita duplicação em cliques repetidos.

### Clientes e vendas

- Cards em **Clientes** são `won`, exceto quando movidos para Perdido.
- Um card ganho em Clientes não gera `lead.won`, notificação de venda ou automação comercial.
- A venda original mantém valor, data e pipeline comercial para Dashboard e relatórios.
- Mover uma oportunidade para Clientes congela a venda original; mover de volta ou perder o relacionamento não cria outra venda.
- O worker de ciclo de vida não reativa um cliente marcado como Perdido.
- IA pode analisar cards de clientes operacionais sem tratá-los como novas vendas.

### Dashboard

Novos widgets padrão (backfill apenas em dashboards padrão existentes, preservando personalizações):

- valor vendido por período;
- chegada → agendamento → primeiro serviço;
- clientes ativos, recorrentes e para reengajar;
- serviços realizados; agendados × realizados; valor confirmado por moeda;
- intervalo médio entre serviços; próximos serviços (30 dias);
- retorno em 30 dias e repetição por coorte madura;
- Google Ads: investimento, custo por conversão, CTR e conversões por campanha.

Gráficos de múltiplas séries (agendado/realizado, moedas, ganho/perdido) exibem legenda. Valores monetários nunca são somados entre moedas. Fontes sem conexão/permissão mostram indisponibilidade sem derrubar o restante do Dashboard.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.14` — digest `sha256:daee24a001a41b595a9c564eceaf9883485e12af2a8db78a425b607eae41590a`.
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.14` — digest `sha256:476d49f463d32cae75fb6740e99fb31aaa6d9189e6770335626bcb4b35b65ff8`.

Compose de referência: `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml`.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=100 scalyns_api scalyns_worker
```

Após subir, recarregue o CRM com `Ctrl+Shift+R`. A migração roda automaticamente em `scalyns_api`.

## Validação executada

- `pnpm typecheck` (monorepo).
- lint da API sem erros; lint do CRM sem erros (avisos legados de hooks/fast-refresh).
- `node scripts/test-integrations.mjs --jobber --browser`
- `node scripts/test-integrations.mjs --ai --browser`
- `--lifecycle`, `--acquisition`, `--communications`, `--runtime`, suíte Hub base.
- `node scripts/test-integration-images.mjs` com Chrome, incluindo Dashboard empacotado.

Fornecedores externos foram simulados nos testes; a validação de credenciais, conta e qualidade em produção depende da instalação do cliente.
