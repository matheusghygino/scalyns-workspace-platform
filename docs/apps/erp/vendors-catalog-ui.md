# Entrega — Fornecedores e Catálogo

Estado: implementado e validado localmente, seguindo o [planejamento aprovado](../../product/erp-workspace-evolution-plan.md). Publicação deve coordenar a API e o frontend correspondentes.

## Base de cadastros

- Clientes e Fornecedores utilizam `pages/party-records-page.tsx`, com campos e endpoints próprios de cada domínio.
- Listagens usam `use-erp-records.ts`: debounce, cancelamento, revisão de respostas, paginação e recuperação após erro.
- Filtros, tabela desktop, cards mobile, indicadores, paginação, edição, detalhe e arquivamento utilizam a biblioteca compartilhada.
- Formulários preservam seus dados após falhas, impedem escritas concorrentes e mantêm foco/rolagem em telas estreitas.
- Vínculos de organização/contato CRM usam um seletor comum, com leitura cancelável e erro explícito.
- Ações administrativas dos cadastros seguem `erp.manage_customers`, `erp.manage_vendors` e `erp.manage_items`.
- As três páginas migradas deixam de usar o CSS transitório `.erp-legacy-content`.

## Fornecedores

- Criação, edição, consulta e arquivamento no padrão de Clientes.
- Dados de razão social, documento, e-mail, telefone, endereço, notas e tipo preservados.
- Limpeza de campos/vínculos enviada explicitamente, usando o contrato existente da API.
- Perfil somente de leitura não apresenta criar/editar/arquivar, inclusive no detalhe.
- Resumo financeiro indisponível não aparece como saldo zero.
- Falha de arquivamento mantém a confirmação aberta e permite retry.

## Catálogo

### Produtos e serviços

- Listagem, filtros por tipo/status, busca, cards mobile e paginação padronizados.
- Editor, detalhe e arquivamento com overlays compartilhados.
- Preços formatados segundo moeda e idioma; valor ausente é distinto de preço zero.
- Conversão para serviço desativa o controle de estoque e limpa o ponto de reposição.
- Campos opcionais, incluindo descrição, código de barras e categoria, podem ser apagados.
- A UI omite custos no detalhe sem `erp.manage_items` ou `erp.view_financial_reports`. A segregação desses campos na API continua na frente de autorização do marco 4.

### SKU

- Modo automático mantém a prévia separada do valor manual. A prévia é informativa; o payload envia `sku: ""` para o servidor gerar o código no salvamento.
- Falha ou atraso da prévia não bloqueia a geração automática nem substitui um código digitado no modo manual.
- Código manual é normalizado, verificado com debounce/cancelamento e conferido novamente antes da escrita.
- A edição envia `excludeItemId` na conferência de disponibilidade.
- O bloqueio de submissão começa antes da verificação assíncrona de SKU.
- Conflito final retornado pela API preserva o rascunho e apresenta mensagem compreensível.
- Concorrência e numeração do servidor ainda seguem o tratamento de integridade planejado; esta entrega não transforma prévias em reservas.

### Categorias

- Sugestões nativas de teclado e entrada de nome, usando a busca existente da API.
- Gerenciador acessível pela página ou de dentro do editor, com overlays aninhados e retorno de foco.
- Busca, carregamento, ausência de dados, falha/retry, criação, renomeação e arquivamento explícitos.
- Falhas de escrita preservam o nome informado; mutações pendentes bloqueiam duplicações.
- Alterações na lista não apagam campos nem submetem o rascunho do item.
- O modelo existente salva categoria por nome no item. Renomear a lista não reclassifica itens já salvos; arquivar remove uma sugestão e preserva as classificações existentes. A UI explica esse comportamento.
- A busca existente da API retorna até 100 categorias por consulta; o gerenciador pesquisa no servidor.

## Correção de contrato na API

`erp.validators.ts` agora testa a string vazia antes da coerção numérica nos campos opcionais `salesPrice`, `costPrice` e `reorderPoint`.

| Entrada | Significado persistido |
|---|---|
| Campo omitido em PATCH | Preservar valor existente |
| `""` | Limpar para `NULL` |
| `0` ou `"0"` | Preservar zero explícito |

Números não finitos/negativos são rejeitados e o ponto de reposição permanece inteiro. Nenhuma migração de banco foi adicionada.

## Verificação executada

- Build da API e do ERP com suas dependências.
- Typecheck de API, UI, CRM, ERP e Workspace.
- Lint dos arquivos novos/alterados desta entrega sem erros/avisos.
- 91 testes da API passaram, incluindo 3 regressões de limpeza/zero/valores inválidos.
- 11 testes do ERP passaram, incluindo 5 novos cenários de payload do item, SKU, serviço e formatação.
- 38 cenários de Chrome headless com frontends reais e API simulada passaram, incluindo a regressão das jornadas anteriores.
- Capturas desktop/mobile em claro/escuro inspecionadas.

### Cenários adicionados no navegador

1. Limpeza de campos opcionais e vínculo CRM em fornecedor.
2. Fornecedor somente leitura, com consulta sem ações de escrita.
3. Busca de fornecedores fora de ordem e limpeza de filtros sem correspondência.
4. Falha/retry no arquivamento de fornecedor.
5. Item com preço zero, limpeza de opcionais e exclusão do próprio ID na conferência de SKU.
6. Prévia automática atrasada não substitui SKU manual.
7. Prévia indisponível não bloqueia geração automática no salvamento.
8. SKU duplicado/conflito final e bloqueio de submissões pendentes.
9. Conversão de produto para serviço limpa controle de estoque/reposição.
10. Criar, renomear e arquivar categoria em overlay aninhado preserva o rascunho e o foco.
11. Falha de categorias é distinta de lista vazia e preserva a entrada na escrita.
12. Catálogo somente leitura não expõe escrita, gerência de categorias ou custo sem concessão na UI.
13. Busca do Catálogo descarta respostas antigas e permite limpar filtros vazios.
14. Editores de Fornecedores/Catálogo em 320 px mantêm foco e não causam overflow global.

### Smoke real HTTP + PostgreSQL

Executado em PostgreSQL 16 descartável, com armazenamento temporário do container, migrações e seeds existentes e API real:

- Cadastro e edição de fornecedor com limpeza persistida de opcionais.
- Valores vazios de preço/custo/reposição persistidos como `NULL`; zero como `0.00`/`0`.
- Geração automática de códigos, duplicidade rejeitada, conferência por empresa e exclusão do item editado.
- Conversão de produto para serviço com estoque desativado.
- Criar, normalizar, renomear e arquivar categoria.
- IDs de registros de outra empresa não são resolvidos no contexto incorreto; SKU permanece restrito à empresa.

O ambiente descartável foi removido ao final. Smoke e homologação no deployment de destino continuam na etapa de publicação.

## Próxima prioridade

Integridade financeira: unificar cálculos de linhas/cabeçalhos, recalcular pedidos editados, preservar pagamentos parciais de despesas e completar guardas/compensações de ciclo de vida.
