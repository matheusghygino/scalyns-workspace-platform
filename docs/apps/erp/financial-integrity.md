# Entrega — Cálculos e preservação financeira

Estado: implementado, validado e publicado nas imagens [v1.7.0](../../releases/v1.7.0.md). Primeira entrega do marco 4 do [planejamento aprovado](../../product/erp-workspace-evolution-plan.md), em continuidade ao [ADR-010](./decisions/ADR-010-erp-financial-integrity.md).

## Regra compartilhada de dinheiro

`packages/erp-domain` é um módulo TypeScript puro consumido pela API e pela prévia do orçamento.

- Aritmética em centavos inteiros (`bigint`); persistência e respostas continuam usando decimais em strings.
- Precisão monetária efetiva de até duas casas, conforme os campos atuais `NUMERIC(14,2)`. Frações reais de centavo são rejeitadas, sem arredondar silenciosamente o preço recebido.
- Valores até `999999999999.99`, com verificação de limite por linha e por documento antes da escrita.
- Quantidade positiva inteira, conforme o schema atual, com limite do inteiro PostgreSQL. A migração de quantidades fracionárias permanece planejada.
- Desconto fixo aplicado uma vez sobre o subtotal da linha ou desconto percentual entre 0 e 100, com até duas casas. Os dois modos não podem ser positivos simultaneamente.
- Percentual usa arredondamento **half-up por linha**. Subtotal, desconto e total do documento somam os mesmos centavos das linhas persistidas.
- Impostos continuam no campo de snapshot existente; a criação atual usa zero. Motores/adapters fiscais são a frente regional posterior.

Exemplo de arredondamento: três linhas de `0.05` com desconto de 10% têm desconto `0.01` e total `0.04` por linha. O cabeçalho registra subtotal `0.15`, descontos `0.03` e total `0.12`.

## Documentos comerciais

- Criar orçamento/pedido/cobrança grava cabeçalho, linhas e auditoria na mesma transação.
- Linhas usam um cálculo único, corrigindo a divergência anterior entre cabeçalho e desconto percentual de pedidos/cobranças.
- Editar orçamento/pedido em rascunho substitui linhas e recalcula todos os totais atomicamente.
- PATCH de metadados preserva valores e linhas quando o campo é omitido.
- Trocar a moeda de um orçamento exige informar as linhas e preços explicitamente; não há conversão cambial implícita.
- IDs de cliente/itens/pedido são validados no contexto da empresa antes da gravação.
- Transições, edições e arquivamentos tomam bloqueio do registro e verificam o estado dentro da transação.
- Enviar/aceitar orçamento, confirmar/cumprir pedido, emitir cobrança e converter orçamento validam o snapshot financeiro antes de prosseguir.
- Dados legados inconsistentes retornam `document_totals_inconsistent`. A operação não reescreve automaticamente o histórico.
- Conversões concorrentes do mesmo orçamento geram somente um pedido; a segunda tentativa é rejeitada pelo estado convertido.

### Numeração

O esquema existente ORC/PED/INV foi preservado. A geração usa bloqueio transacional por empresa/tipo e lê a sequência inteira, corrigindo o corte de dígitos de ORC/PED depois de 009999.

A configuração completa de prefixos/próximos números e constraints para históricos legados continua no planejamento. O bloqueio atual serializa os caminhos de criação/conversão da API; ele não é uma reserva de número nem uma chave de idempotência.

## Despesas parcialmente pagas

Uma despesa de `100.00` com `40.00` pagos:

| Edição | Resultado |
|---|---|
| Alterar notas, reenviando valor `100.00` | Pago `40.00`, saldo `60.00`, status parcial |
| Aumentar total para `150.00` | Pago `40.00`, saldo `110.00` |
| Reduzir total para `40.00` | Pago `40.00`, saldo zero, status pago |
| Reduzir total abaixo de `40.00` | Rejeitado sem alteração |

- `amountPaid` nunca é zerado pelo repositório de edição.
- Moeda, método e referência existentes não podem ser alterados pela edição após pagamento; rascunho também não é um estado permitido nesse caso.
- `paidAt` e os dados existentes são preservados. Novos pagamentos usam o comando próprio de pagamento.
- Pagamento e edição bloqueiam a mesma despesa, evitando perda do acumulado em concorrência.
- Somente despesas abertas/parciais/vencidas podem receber pagamento; rascunhos não recebem.
- Pagamentos acima do saldo são rejeitados dentro da transação.
- Despesas com pagamentos não podem ser canceladas ou arquivadas sem a compensação apropriada.
- Cancelar uma obrigação sem pagamentos preserva o valor original e zera o saldo exigível.
- Auditoria recebe os valores anteriores/novos e o acumulado/saldo, na mesma transação da operação.

O histórico individual de pagamentos de saída e seus estornos é a próxima entrega. Nesta etapa, a despesa ainda contém acumulados e dados do último pagamento, além da auditoria das novas operações.

## Cobranças e recebimentos

- Recebimentos exigem cobrança emitida, parcial ou vencida, nunca um rascunho.
- O bloqueio da cobrança serializa recebimentos e estornos concorrentes.
- O valor pago é derivado da soma dos recebimentos com status válido, usando o agregado decimal do banco.
- Estorno preserva o recebimento com status `void` e recompõe saldo/status da cobrança.
- Anulação exige ausência de recebimentos válidos e mantém o total original, com saldo exigível zero.
- DELETE de cobrança passa pelo serviço: somente rascunho sem pagamentos pode ser arquivado; documentos emitidos/pagos não desaparecem dos relatórios por essa rota.
- Auditoria de recebimento identifica o registro do pagamento e sua cobrança.

Isso protege o saldo em concorrência. A deduplicação de reenvios por chave de comando continua sendo uma frente própria de idempotência.

## Indicadores e datas

- Despesas abertas incluem obrigações parcialmente pagas e vencidas.
- Pendências/vencimentos excluem rascunhos e cancelados/anulados.
- Vencimento é comparado por **dia UTC** na base atual, sem considerar o próprio dia como atrasado. Fuso por empresa é uma evolução explícita.
- Formulários usam `issueDate`, não `createdAt`, para a data de emissão.
- A apresentação das datas de negócio mantém o dia no Brasil/EUA, sem deslocamento pela conversão de meia-noite UTC para o navegador.
- Consolidação multimoeda e a semântica completa dos demais relatórios ainda pertencem às frentes de financeiro/relatórios do planejamento.

## UI/UX

- Orçamentos e Despesas usam componentes, filtros, paginação e overlays compartilhados, deixando o adaptador CSS legado.
- Prévia do orçamento calcula por `@scalyns/erp-domain`, igual à API. Inclui modos explícitos de desconto e linhas livres.
- A moeda é escolhida antes de adicionar linhas; preços do catálogo em outra moeda não são copiados como se houvesse conversão automática.
- O comando de envio atual aparece como **Marcar como enviado**, refletindo a transição de status existente. Entrega de PDF/e-mail continua no escopo de vendas.
- Edição de despesa informa o já pago e protege os dados financeiros existentes; falha preserva o rascunho.
- Pagamentos têm formulário próprio, valor limitado ao saldo e bloqueio de submissão pendente.
- Ações respeitam as capacidades da interface e as guardas da API. A revisão completa de escopos `self/team` e campos financeiros continua no marco 4.

## Testes reprodutíveis

```sh
pnpm --filter @scalyns/erp-domain test
pnpm --filter @scalyns/erp-web test
pnpm --filter @scalyns/api test
pnpm test:erp:financial
```

O último comando compila a API e dependências e executa `erp.financial.integration.test.ts` com PostgreSQL 16 descartável via Docker. Porta aleatória em loopback, armazenamento temporário do container, migrações/seeds existentes e credenciais fictícias; o ambiente é removido ao final. O banco configurado para a instalação não é utilizado.

Na suíte unitária normal, esse arquivo é pulado quando não existe a variável específica de teste. O comando dedicado fornece essa variável e executa a cobertura real.

### Resultado da validação

- **7 testes do domínio financeiro**: centavos, arredondamento, desconto fixo/percentual, limites e entradas inválidas.
- **14 testes do frontend ERP**: navegação, Catálogo e payload/datas de despesas.
- **93 testes unitários da API** passaram; 1 integração foi pulada nessa execução normal e executada pelo comando dedicado.
- **14 testes da suíte HTTP/PostgreSQL** passaram: teste principal e 13 cenários abaixo.
- **46 cenários de navegador** passaram, com frontends reais e API simulada, incluindo regressões de CRM/Workspace/Cadastros e 8 cenários financeiros novos.
- Builds da API e do ERP, typecheck dos três frontends/UI/domínio/API, lint dos arquivos alterados e importação nativa da API compilada passaram.
- Capturas desktop/mobile e temas foram inspecionadas.

### Cobertura HTTP/PostgreSQL

1. Totais de linhas/cabeçalhos iguais em orçamento, pedido e cobrança.
2. Edição de orçamento/pedido recalcula todos os valores e não relabela moeda implicitamente.
3. Edição de despesa preserva pagamentos, metadados e limites de redução.
4. Pagamentos/edições simultâneos preservam o acumulado da despesa.
5. Recebimentos simultâneos respeitam o saldo e a soma do ledger.
6. Estornos preservam o recebimento e recompõem o saldo exato.
7. Rascunhos não recebem; cancelamento/arquivamento não oculta valores pagos.
8. Conversão concorrente gera um único pedido e rejeita snapshot inconsistente.
9. Numeração atravessa 009999 e permanece distinta em criações concorrentes.
10. Falha induzida ao inserir linha reverte cabeçalho, substituições e auditoria.
11. Falha induzida na auditoria reverte edição de despesa parcialmente paga.
12. Indicadores excluem rascunhos/cancelados e não tratam o vencimento de hoje como atrasado.
13. Referências de cliente/item/pedido de outra empresa não criam documentos.

### Novos cenários no navegador

- Prévia com três linhas pequenas e arredondamento por linha.
- Desconto fixo mantém o modo escolhido; frações reais de centavo impedem submissão.
- Ação de orçamento usa a empresa exibida mesmo após troca da sessão por outra aba.
- Edição parcial preserva dados de pagamento e emissão.
- Rejeição por pagamento concorrente preserva o rascunho para correção.
- Formulário de pagamento não duplica escrita pendente.
- Perfis somente de leitura não apresentam mutações financeiras.
- Editores financeiros em 320 px mantêm foco e não causam overflow global.

## Publicação e continuidade

- API e frontend `v1.7.0` publicados com `packages/erp-domain` compilado. Os builds completos da API/ERP incluem a dependência compartilhada.
- A release usa `Dockerfile.api.prod`, sem depender da base antiga do Dockerfile derivado `api.prebuilt`.
- [Composes e comandos de instalação/atualização](../../../deploy/scalyns-cloud/README.md), com mesma imagem ERP nos dois modos e sessão isolada do standalone.
- Nenhuma migração de schema foi adicionada. Dados históricos não foram recalculados em lote.
- A leitura do histórico é preservada; inconsistências existentes precisam de reconciliação antes de novas transições financeiras.
- Próximas prioridades: pagamentos individuais/estornos de despesas, idempotência por comando, autorização financeira, constraints/reconciliação de legados, quantidades fracionárias e integração das jornadas operacionais/fiscais.
