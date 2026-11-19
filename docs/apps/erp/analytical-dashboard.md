# Dashboard analítico do ERP — v1.8.0

Dashboard de gestão financeiro, comercial e de estoque, com a experiência visual do CRM. Disponível na mesma imagem ERP para o Workspace e para instalações standalone.

## Experiência entregue

- Visões-base **Executiva, Financeiro, Comercial e Estoque**.
- Períodos: mês até hoje, últimos 7/30 dias, trimestre, ano e intervalo personalizado de até 366 dias.
- Uma moeda por análise; padrão da empresa ou seleção explícita. Não há soma/conversão implícita de moedas.
- Comparação de KPIs com o intervalo imediatamente anterior de **igual duração**.
- Agrupamento diário, semanal, mensal ou automático, incluindo intervalos sem lançamentos.
- KPIs com consulta dos registros de origem em overlay paginado; filtro de empresa e moeda mantido nos detalhes.
- Gráfico de faturamento/despesas/recebimentos, aging, vencimentos futuros, esteira comercial, rankings, composição das despesas, estoque crítico e agenda.
- Pontos de atenção derivados dos dados: atraso, diferença entre vencimentos previstos, falta/reposição, custos ausentes e concentração de clientes.
- Visibilidade, ordem e largura dos widgets configuráveis. O layout atual é salvo **por usuário e empresa neste navegador**. Selecionar uma visão aplica seu layout-base; o botão Restaurar visão reaplica esse preset.
- Exportação CSV do snapshot analisado: empresa, período, moeda, comparação, posições atuais, séries, rankings e definições.
- Atualização manual ou automática a cada minuto enquanto a página está visível.
- PT-BR/inglês, claro/escuro e responsividade a partir de 320 px. Gráficos com tabela alternativa de valores; overlays com foco/Escape/retorno.

## Semântica dos indicadores

### Indicadores do período

| Indicador | Cálculo / data |
|---|---|
| Faturamento | Soma de `total` das cobranças emitidas, parciais, pagas ou vencidas; data de emissão |
| Recebimentos | Soma do ledger `erp_payments` válido, por `payment_date`, inclusive cobranças de períodos anteriores |
| Despesas emitidas | Obrigações abertas, parciais, pagas ou vencidas, pela emissão; não representa saída de caixa |
| Faturamento − despesas | Diferença entre os dois indicadores de emissão; não é lucro líquido, margem bruta ou saldo bancário |
| Ticket médio faturado | Faturamento / quantidade de cobranças válidas |
| Cobranças / clientes faturados | Quantidade de cobranças e clientes distintos no faturamento |
| Pedidos confirmados | Total dos pedidos válidos pela confirmação, com fallback para criação em legados |
| Orçamentos criados | Quantidade criada no período, incluindo rascunhos; estados atuais separados na esteira |
| Aceite de orçamentos | Aceitos / (aceitos + rejeitados) com decisão no período; não é conversão de coorte |
| Vendas por cliente | Top 8 por faturamento; participação calculada sobre todo o faturamento do período |
| Produtos/serviços | Top 8 por totais de linhas faturadas, sem impostos do cabeçalho; quantidades por item |
| Categorias de despesa | Despesas emitidas por categoria; top 7 + Outras reconciliam todo o total |
| Movimentações de estoque | Contagem por tipo no período, para produtos atualmente ativos/controlados na moeda |

Datas usam dias **UTC**. Cobranças usam `issue_date`, com fallback para `issued_at`, depois `created_at`; despesas usam `issue_date`, com fallback para criação. Decisões de orçamento usam `accepted_at`/`rejected_at`, com fallback para criação em legados.

Cobranças em rascunho/anuladas e documentos arquivados não entram no faturamento. Despesas em rascunho/canceladas não entram nas obrigações. Recebimentos estornados não entram no recebido válido. A análise reflete o estado válido atual dos registros, inclusive ao consultar datas passadas.

Na comparação, base zero é apresentada como **Sem base de comparação**, sem gerar crescimento infinito/fictício. Taxa de aceite varia em pontos percentuais. Para diferenças assinadas, a variação usa o valor absoluto da base anterior.

### Posição atual — independente do período selecionado

| Indicador | Cálculo |
|---|---|
| Contas a receber/pagar | Saldos positivos atuais de cobranças/despesas válidas de todas as datas |
| Vencidos | Saldo com vencimento anterior a hoje UTC; vencimento de hoje não está atrasado |
| Aging | A vencer/hoje, 1–7, 8–30, 31–60, 61–90, mais de 90 dias e sem vencimento |
| Próximos 30 dias | Saldos com vencimento de hoje até hoje + 29 dias, divididos em quatro janelas |
| Pedidos a faturar | Pedidos confirmados/em andamento/concluídos/parcialmente faturados menos cobranças válidas vinculadas na mesma moeda, limitado a zero por pedido |
| Propostas aguardando resposta | Orçamentos atualmente enviados; não são receita confirmada |
| Estoque ao custo cadastrado | Quantidade atual × custo atual de produtos ativos/controlados; não é custo médio/histórico |
| Sem estoque | Produtos com quantidade zero ou negativa, mesmo sem saldo inicial registrado |
| No ponto de reposição | Quantidade menor ou igual ao limite cadastrado; pode se sobrepor à contagem sem estoque |
| Sem custo | Produtos sem custo cadastrado são contados e excluídos da valorização, com aviso de cobertura |
| Agenda financeira | Primeiras 10 obrigações vencidas ou com vencimento até 30 dias; saldos sem data aparecem no aging |

Compromissos previstos não incluem saldos bancários nem saldo inicial. O histórico individual de pagamentos de saída ainda está no planejamento; o dashboard não fabrica uma série de pagamentos históricos a partir de `amount_paid` ou `paid_at`.

## Contrato e autorização

Requer **API e ERP v1.8.0**. Rotas novas:

```text
GET /erp/dashboard/analytics?from=2026-10-01&to=2026-10-22&currency=BRL&grain=auto
GET /erp/dashboard/details?from=2026-10-01&to=2026-10-22&currency=BRL&kind=invoices&page=1&limit=25
```

- Ambas exigem `erp.view.workspace` e `erp.view_financial_reports` no workspace informado por `x-workspace-id`.
- Perfis sem relatórios financeiros recebem estado específico na UI e **403** na API; não há consulta financeira automática nesse estado.
- Respostas incluem `workspaceId` e moeda; a UI confere o contexto retornado.
- Datas reais, ordem do intervalo, máximo de 366 dias, moeda e granularidade são validados.
- Tipos de detalhamento: `invoices`, `receipts`, `expenses`, `orders`, `receivables`, `payables`, `inventory`.
- Detalhes aceitam `overdue=true`, `stockRisk=all|low|out` e `recordId` UUID; página limitada a 100 registros.
- Consultas SQL parametrizadas, com tenant em cada origem e filhos associados aos pais já filtrados.
- Snapshot analítico lido em transação **repeatable read/read only**, sem escrita em GET.
- Somas/diferenças monetárias são calculadas em decimal no PostgreSQL e retornadas como strings; a apresentação de moeda preserva centavos com `bigint`. Conversão numérica dos gráficos é apenas visual.
- CSV mantém os valores decimais e protege rótulos contra fórmulas de planilha.
- `/erp/dashboard` legado continua disponível para clientes anteriores. Não há migração de schema nova nesta release.

## Verificação reproduzível

```sh
pnpm --filter @scalyns/erp-web test
pnpm --filter @scalyns/api test
pnpm test:erp:analytics
pnpm test:erp:financial
pnpm test:erp:release
```

As integrações usam PostgreSQL 16 descartável, migrações e seed reais, sem ler o `.env` da instalação. Os dois arquivos de integração são pulados no teste unitário normal e executados pelos comandos dedicados.

Cobertura analítica HTTP/PostgreSQL: datas de negócio/pagamento e limite inclusivo do período; janela anterior; reconciliação de saldos, aging e vencimentos; estados válidos e arquivamento; moedas/tenants; serviços/inativos e custos ausentes no estoque; detalhes e paginação; períodos vazios; categoria Outras; autorização financeira.

O teste de release usa API/ERP de produção, Workspace `v1.7.0` e CRM `v1.6.1`, com dados fictícios populados. `SCALYNS_TEST_CRM_RELEASE` permite escolher a versão CRM de compatibilidade. Para incluir o navegador, defina `SCALYNS_PLAYWRIGHT_MODULE` para o `index.mjs` de Playwright e `SCALYNS_CHROME_PATH` para o Chrome. `SCALYNS_SCREENSHOT_DIR` permite salvar capturas em diretório existente.

Resultado da entrega: **98 testes unitários API, 18 ERP, 7 domínio e 8 Workspace**; **8 testes analíticos HTTP/PostgreSQL** (principal + 7 cenários); **14 testes de integridade financeira**; **26 verificações de release com Chrome**. Build/typecheck/lint passaram; avisos de lint existentes em telas legadas estão fora dos novos componentes.

## Publicação

- [Release v1.8.0 e digests](../../releases/v1.8.0.md).
- [Composes e comandos de atualização](../../../deploy/scalyns-cloud/README.md).
- Implementação: `erp.dashboard.repository.ts`, `erp.dashboard.validators.ts`, `pages/dashboard-page.tsx`, `pages/dashboard/*` e contratos em `packages/erp-domain/src/dashboard.ts`.
