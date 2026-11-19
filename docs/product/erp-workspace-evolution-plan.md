# Evolução do ERP e do Workspace

Planejamento aprovado em 20/10/2026. Execução incremental: Matheus + agente.

## Decisões de produto

- O CRM atual é a referência de UI/UX do ecossistema.
- O Workspace já existe e está publicado. Sua evolução é principalmente de experiência visual, navegação e continuidade de acesso.
- Preservar a implantação assistida e a arquitetura/deployments documentados em `scalyns-workspace-vision.md` e `client-deployments.md`.
- ERP horizontal para pequenas empresas de serviços, comércio e operações híbridas.
- Brasil e Estados Unidos atendidos no lançamento, com cobertura regional explícita.
- Emissão fiscal brasileira real via integração especializada.
- Gestão financeira e integração contábil; contabilidade nativa completa é uma evolução de escopo própria.
- Cada marco entrega uma jornada verificável, documentação e evidência de funcionamento.

## Progresso

| Marco | Entrega | Situação |
|---|---|---|
| 0 | Diagnóstico de código/documentação e referências de mercado | Concluído; configuração/imagens conferidas na release v1.7.0 |
| 1 | Shell, ícones, tema e estados semânticos compartilhados a partir do CRM | Implementado, validado e publicado nas imagens v1.7.0 |
| 2 | UI/UX do Workspace e continuidade de seleção/acesso | Implementado, validado e publicado nas imagens v1.7.0 |
| 3 | Shell, navegação, contexto e cadastros do ERP | Estrutura, Clientes, Fornecedores e Catálogo migrados e validados; navegação de registros e telas operacionais seguem nas jornadas integradas |
| 4 | Integridade financeira e operacional do ERP | Em andamento: cálculos, edição de documentos/despesas, transações, guardas e concorrência validados; histórico de saídas, idempotência e autorização são a continuidade |
| 5 | Vendas e serviços de ponta a ponta | Pendente |
| 6 | Compras e estoque integrado | Pendente |
| 7 | Financeiro e conciliação | Pendente |
| 8 | Fiscal/tributação e pagamentos BR/EUA | Pendente |
| 9 | Relatórios, integração contábil e migração | Pendente |
| 10 | Piloto assistido e lançamento | Pendente |

Implementado localmente não significa publicado. A fundação visual está detalhada em [workspace-ui-foundation.md](../platform/workspace-ui-foundation.md) e a entrega do ERP em [ui-foundation.md](../apps/erp/ui-foundation.md).

Release [v1.7.0](../releases/v1.7.0.md): API/worker, Workspace e ERP publicados, com o CRM v1.6.0 validado na combinação integrada. Composes e [comandos de instalação/atualização](../../deploy/scalyns-cloud/README.md) preparados para o Workspace existente e ERP standalone. Verificação com imagens reais incluiu primeiro proprietário, SSO, sessões isoladas, reinício preservando pagamentos e workers. A aplicação na VPS segue os comandos de deploy; os marcos funcionais seguintes continuam conforme a tabela.

Release [v1.8.0](../releases/v1.8.0.md): [dashboard analítico do ERP](../apps/erp/analytical-dashboard.md) publicado com API/ERP coordenados. Quatro visões, períodos/moedas, comparação, métricas por datas de negócio, posições atuais explícitas, gráficos/aging/vencimentos, rankings/estoque, drilldowns autorizados, layout pessoal e exportação CSV. Validado com PostgreSQL e 26 verificações de release com Chrome; permanece a continuidade operacional/fiscal do planejamento.

## Referências utilizadas

As referências externas orientam capacidades e jornadas. A aparência parte do CRM da Scalyns.

| Referência | Aplicação |
|---|---|
| [Omie](https://www.omie.com.br/) | Continuidade entre vendas, serviços, financeiro, fiscal e contador |
| [Conta Azul](https://contaazul.com/) | Clareza de caixa, conciliação, vencimentos e resultado |
| [Bling](https://www.bling.com.br/) | Compra, estoque, venda, separação e faturamento |
| [Odoo](https://www.odoo.com/app/accounting) | Domínios integrados e rastreabilidade de operações |
| [Zoho Books](https://www.zoho.com/us/books/) | PMEs de serviços, recorrência e localização americana |
| [Xero](https://www.xero.com/us/accounting-software/) | Rotina bancária, colaboração com contador e cobrança |
| [Business Central](https://www.microsoft.com/en-us/dynamics-365/products/business-central) | Experiência por função e configuração orientada |
| [Zoho One](https://www.zoho.com/one/) | Continuidade de contexto e acesso entre aplicativos |

## Contrato de experiência

- Mesmo shell operacional: sidebar 256/80 px, breakpoint desktop de 1024 px, header mobile de 64 px, rolagem do conteúdo e safe areas.
- Mesma hierarquia de cabeçalhos, ações, filtros, tabelas, cards e formulários.
- Overlays com contenção de foco, Escape e retorno de foco.
- Estados distintos: carregando, vazio, falha, acesso negado e configuração pendente.
- PT-BR/inglês e claro/escuro/sistema, preservando formulários durante mudanças de preferência.
- Idioma, país, moeda e fuso são conceitos independentes.
- Contexto de empresa explícito em links e requests; preferências locais não autorizam acesso.
- Ações de emitir, receber, estornar e movimentar estoque seguem regras de domínio próprias.

Referências internas: layout do CRM; Contatos para cadastros; Pipeline/Solicitações para operação; Configurações para administração; E-mail Marketing para processos guiados; Integrações para conexão e diagnóstico.

## Marco 3: ERP — experiência base

1. Adotar `AppShell`, tokens e primitivas compartilhadas.
2. Organizar os destinos existentes por domínio, com navegação mobile completa.
3. Tornar página/registro endereçáveis e preservar contexto no histórico/refresh.
4. Corrigir a resolução do `workspaceId` recebido pelo launcher, incluindo permissões do contexto solicitado.
5. Diferenciar sessão expirada, falta de acesso e falha de carregamento.
6. Migrar clientes, fornecedores e catálogo para os padrões de listagem/formulários do CRM.
7. Trocar resumos financeiros fictícios por dados reais ou estado de indisponibilidade.
8. Validar temas e idiomas nas páginas migradas; concluir a navegação antes de expor novas ações.

Arquivos iniciais: `apps/erp-web/src/app.tsx`, páginas de customers/vendors/items, `packages/ui`, SDK e rotas ERP pertinentes.

Aceite: seleção correta de empresa, navegação por URL e mobile, cadastros utilizáveis e apresentação coerente com o CRM.

### Progresso desta etapa

- Shell compartilhado aplicado ao ERP, com destinos agrupados e navegação mobile.
- Páginas endereçáveis, histórico/refresh e prioridade da empresa explicitamente recebida no link.
- Contexto do ERP validado pelo endpoint existente de aplicativos; estados de acesso, sessão e falha separados.
- Login de conta existente no ERP standalone e retorno ao Workspace por URL configurada.
- Cabeçalhos de Dashboard, Clientes, Fornecedores e Catálogo padronizados.
- Clientes migrado para cards, campos, filtros, paginação, overlays e feedback compartilhados.
- Criação, edição e arquivamento de clientes apresentados conforme `erp.manage_customers`.
- Clientes e Fornecedores agora usam a mesma implementação de cadastro, com contratos próprios de cada domínio e ações condicionadas a `erp.manage_customers`/`erp.manage_vendors`.
- Catálogo migrado para componentes compartilhados, incluindo edição/consulta/arquivamento, modos de SKU, sugestões e gerenciamento de categorias.
- SKUs manuais são verificados antes da escrita; prévias automáticas são separadas do código final gerado no salvamento.
- Campos opcionais de preço/custo e reposição preservam a limpeza explícita; a API distingue `""` de zero.
- Limpeza de campos/vínculos na edição, preservação do formulário após falha e proteção contra submissão duplicada.
- Leitura com debounce, cancelamento e descarte de respostas obsoletas.
- Resumos financeiros fictícios de clientes/fornecedores substituídos por indisponibilidade explícita.
- Validação ampliada para 38 cenários de navegador, 11 testes do ERP, 91 testes da API e smoke HTTP com PostgreSQL isolado, migrações e seeds existentes. Registro: [Fornecedores e Catálogo](../apps/erp/vendors-catalog-ui.md).

### Continuidade imediata

1. Completar o histórico individual de pagamentos de despesas e seus estornos, seguido de idempotência por chave de comando.
2. Alinhar os escopos de acesso do ERP e a proteção de campos financeiros/custos na API.
3. Concluir links endereçáveis de registros conforme as jornadas CRM–ERP e operacionais forem integradas; as páginas já são endereçáveis.
4. Continuar a migração de Dashboard e telas operacionais/financeiras, removendo o CSS transitório `.erp-legacy-content` à medida que migram.

## Marco 4: integridade do ERP

### Primeira entrega implementada

- `@scalyns/erp-domain` compartilha a política de centavos e cálculo por linha entre API e prévia do orçamento.
- Orçamentos, pedidos e cobranças usam a mesma rotina; cabeçalhos somam os valores das linhas persistidas.
- Edição de pedidos recalcula subtotal/desconto/total e substitui linhas na mesma transação.
- Edição de despesas preserva o acumulado pago, a referência, o método e a data dos pagamentos existentes.
- Total da despesa não pode cair abaixo do já pago; moeda e dados de pagamento ficam protegidos após pagamento.
- Criação, conversão, alterações e auditoria financeira são transacionais, com bloqueio de linhas nas mutações concorrentes.
- Recebimentos usam a soma dos registros válidos; estornos preservam o registro e recompõem o saldo.
- Cancelamentos/arquivamentos não podem ocultar pagamentos; cobranças emitidas não passam pelo DELETE de rascunho.
- Numeração atual ORC/PED/INV serializada por empresa/tipo, incluindo a passagem de 009999 para 010000.
- Orçamentos e Despesas migrados para o padrão compartilhado de UI, com prévia fiel, formulários preservados e empresa explícita nas ações.
- Indicadores pendentes/vencidos excluem rascunhos e cancelados; vencimento é comparado por dia UTC, sem marcar o próprio dia como atrasado.
- Validação: 7 testes do domínio, 14 do frontend ERP, 93 testes unitários da API, 14 testes na suíte HTTP/PostgreSQL isolada e 46 cenários de navegador.

Registro e comando reprodutível: [financial-integrity.md](../apps/erp/financial-integrity.md), `pnpm test:erp:financial`.

### Continuidade do marco

- Histórico individual/compensações de pagamentos de saída; a despesa ainda mantém o acumulado e dados do último pagamento.
- Idempotência por chave de comando: bloqueio concorrente e proteção do saldo não representam deduplicação de reenvios.
- Escopos/perfis ERP e proteção de custos/dados financeiros na API.
- Atomicidade e reversões do estoque, integração de faturamentos parciais e créditos/reembolsos.
- Auditoria/reconciliação de dados legados, constraints adicionais e aplicação completa das configurações de numeração.
- Migração de quantidade fracionária e fusos empresariais; os campos de linhas atuais ainda armazenam quantidade inteira.

Os achados originais que orientam esta frente eram:

- Totais de cabeçalho e linhas divergem no desconto percentual de pedidos/cobranças.
- Edição de pedido não recalcula adequadamente os totais.
- Edição de despesa pode zerar pagamentos parciais existentes.
- Transições/cancelamentos não têm todas as guardas de ciclo de vida.
- Criação, conversão, numeração e estoque exigem atomicidade, concorrência e idempotência.
- Recebimentos precisam proteger o saldo contra solicitações simultâneas/repetidas.
- Referências entre documentos e CRM devem validar tenant e autorização.
- Escopos/perfis ERP e proteção de custos/dados financeiros precisam ser alinhados.

Entregas técnicas:

- Política única de dinheiro, quantidade decimal, desconto, imposto e arredondamento.
- Comandos de negócio transacionais; sequências e constraints seguras.
- Movimentações financeiras e de estoque individuais, com compensações vinculadas.
- Contratos de API/SDK e estados tipados.
- Reconciliação dos dados existentes antes de endurecer constraints ou alterar históricos.

## Escopo funcional da V1 ERP

| Domínio | Entregas |
|---|---|
| Cadastros | Clientes/fornecedores regionais, endereços estruturados, condições comerciais, importação e deduplicação |
| Catálogo | Produtos/serviços, categorias, unidades, quantidades fracionárias, preço, custo e classificação tributária |
| Vendas | Orçamento, revisão, PDF/envio, aceite registrado, pedido, entrega/execução, faturamento parcial/total e cancelamento |
| Serviços | Execução/ordem de serviço, contrato simples, recorrência e despesas vinculadas |
| Compras | Pedido, recebimento parcial/total, documento do fornecedor, obrigação e devolução |
| Estoque | Depósitos simples, reservas, entrega/baixa, transferências, inventário, custo médio e alertas |
| Recebíveis | Cobranças, parcelas, vencimentos, recebimentos, créditos, estornos e reembolsos |
| Pagáveis | Obrigações, parcelas, pagamentos individuais, categorias, anexos e estornos |
| Tesouraria | Contas/caixas, saldos iniciais, transferências, extratos OFX/CSV e conciliação |
| Fiscal/tributação | NF-e/NFS-e via provedor no Brasil; determinação e registro de sales tax nos EUA |
| Relatórios | Caixa realizado/projetado, aging, vendas, despesas, margem, estoque e resultado gerencial |
| Contabilidade | Pacote rastreável de dados/documentos e layouts validados na implantação; conectores conforme sistemas utilizados |

### Jornadas de aceite

1. Produto: cliente → orçamento → pedido → reserva → entrega → cobrança/documento aplicável → recebimento → conciliação.
2. Serviço: cliente → proposta/contrato → execução → cobrança avulsa/recorrente → documento aplicável → recebimento → resultado.
3. Compra: fornecedor → pedido → recebimento → estoque/custo → obrigação → pagamento → conciliação.
4. Correção: origem → devolução/crédito/estorno → recomposição de estoque/financeiro → histórico preservado.

## Localização e integrações

- País e dados empresariais definidos na implantação; idioma por usuário.
- Moeda-base BRL ou USD por empresa. Consolidação/câmbio completo é uma expansão explícita; preservar valores históricos em outras moedas.
- Datas de vencimento como datas de negócio; timestamps e agendamentos com fuso.
- Brasil: CPF/CNPJ, incluindo [CNPJ alfanumérico](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/cnpj-alfanumerico), inscrições/classificações pertinentes e cobertura fiscal homologada.
- Versionar leiautes/tributos conforme [Reforma Tributária do Consumo](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria-do-consumo) e [documentação NFS-e](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica).
- EUA: identificação/endereço regional, sales tax por local/item/registros/nexus e isenções aplicáveis.
- Cobrança operacional, documento fiscal e processamento do pagamento têm estados próprios.
- Candidatos para prova de conceito: [Focus NF-e](https://focusnfe.com.br/doc/), [Asaas](https://docs.asaas.com/docs/visao-geral), [Stripe ACH](https://docs.stripe.com/payments/ach-direct-debit) e [Stripe Tax](https://docs.stripe.com/tax/supported-countries/united-states).
- Validar cobertura, custo por empresa/documento/operação, credenciamento, sandbox, webhooks, consulta e reprocessamento antes de contratar o fornecedor.
- Webhooks deduplicados, efeitos externos recuperáveis e correlação por empresa/documento.

## Integração CRM–ERP

- CRM possui relacionamento, contatos e oportunidades.
- ERP possui dados comerciais/fiscais do cliente, pedidos, cobranças e movimentações.
- Core/Workspace possui empresa, sessão e acesso aos aplicativos.
- A oportunidade cria/vincula cliente e orçamento sem duplicação.
- Documentos preservam origem comercial e snapshots relevantes.
- Resumos e deep links respeitam permissões e empresa em ambos os produtos.
- Confirmar uma venda não implica emitir documento, receber ou baixar estoque automaticamente sem a regra de negócio correspondente.

## Gate de lançamento

- Jornadas centrais completas pela UI, incluindo exceções e compensações.
- Linhas, documentos, pagamentos e saldos reconciliados.
- Retry não duplica efeitos; concorrência preserva invariantes.
- Testes negativos entre empresas, papéis e referências CRM–ERP.
- Homologação de serviços/comércio em Brasil e EUA dentro da cobertura publicada.
- Relatórios contábeis/gerenciais com semântica explícita e exportação conferida.
- Migração nova e atualização, backup/restauração de banco e arquivos, observabilidade e suporte.
- Regressão das jornadas do CRM após mudanças compartilhadas.
- Piloto assistido cobrindo serviços e comércio nos dois países.

## Expansões após a V1

Sincronização bancária, aprovações, orçamento empresarial, projetos/horas/medições, rentabilidade por contrato, marketplaces/logística, kits/lotes/séries/validade, câmbio/consolidação, WMS/produção/PDV e automações de ERP.
