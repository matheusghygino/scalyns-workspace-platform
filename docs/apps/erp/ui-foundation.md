# ERP — Fundação de UI/UX e cadastros

Estado: implementado e validado localmente. Parte do marco 3 do [planejamento aprovado](../../product/erp-workspace-evolution-plan.md).

## Estrutura do aplicativo

- `AppShell`, ícones, preferências e tokens compartilhados com o CRM.
- Destinos agrupados em Início, Cadastros, Vendas, Operações, Financeiro e Administração.
- Sidebar recolhível, menu mobile com foco contido e atalhos de navegação.
- Página e empresa em URL; refresh e histórico do navegador preservados.
- Empresa explícita do launcher prevalece sobre preferências locais/sessão.
- Contexto e habilitação do ERP confirmados antes de carregar dados de negócio.
- Login standalone de conta existente; retorno ao Workspace via `VITE_PLATFORM_URL`.
- Estado de permissão aplicado a deep links e menus, sem inferir elevação de escopo.
- Páginas carregadas sob demanda, com boundary por página/empresa.

O destino legado `payments` abre Cobranças, onde estão as ações existentes de recebimento, em vez de uma página vazia.

## Cadastro de clientes

### Componentes e interação

- Cabeçalho, cards, campos, filtros, badges, paginação, alertas e overlays da biblioteca compartilhada.
- Tabela com rolagem local no desktop e cards no mobile.
- Busca com debounce, cancelamento e controle de revisão para descartar respostas obsoletas.
- Erro de carregamento com retry; ausência de dados e filtro sem correspondência são estados distintos.
- Contadores não apresentam zero durante carregamento/falha.
- Editor, detalhe e confirmação de arquivamento com foco contido, Escape e retorno de foco.
- Editor com nome inicialmente focado, rodapé de ações fixo e rolagem interna.
- Perfil somente de leitura consulta dados sem ações de criar, editar ou arquivar.

### Escritas

- Criação, edição e arquivamento condicionados a `erp.manage_customers` na UI; a API mantém a autorização das operações.
- Formulário preservado após falha; erros compreensíveis e traduzíveis, sem payload técnico na tela.
- Submissão concorrente bloqueada; fechar pelo fundo/Escape fica suspenso durante salvamento.
- Campos vazios enviados explicitamente como `""`, que é a operação de limpeza já aceita pelo validator/repositório.
- IDs de vínculo CRM também são enviados explicitamente, inclusive ao remover ou trocar o tipo do cliente.
- Busca de organização/contato CRM com debounce/cancelamento. Falha ou falta de acesso ao CRM não impede salvar o cliente sem novo vínculo.
- Resumo financeiro indisponível é apresentado como tal, sem zeros fixos parecendo saldos reais.

Nenhuma migração de banco foi introduzida nesta etapa.

## Fornecedores e Catálogo

A etapa seguinte foi implementada e validada: Clientes e Fornecedores usam `PartyRecordsPage`; Catálogo usa o mesmo ciclo de leitura, paginação, ações, confirmação e feedback. Os três cadastros utilizam componentes semânticos, sem o mapeamento de estilos legado.

O Catálogo inclui modos de SKU independentes, confirmação de disponibilidade antes da escrita, categorias em overlays aninhados e preservação de campos opcionais vazios no contrato da API. Detalhes e evidências: [vendors-catalog-ui.md](./vendors-catalog-ui.md).

## Verificação

- Builds de CRM, Workspace e ERP com a nova biblioteca UI.
- Typecheck dos três frontends, UI e API.
- Lint da nova tela de Clientes e arquivos de fundação sem erros/avisos.
- 11 testes do ERP: 6 de navegação e 5 de payload/formatação do Catálogo; os 8 testes de modelo do Workspace também permanecem na base.
- 91 testes da API, incluindo 3 regressões dos campos opcionais do Catálogo.
- 38 cenários de navegador combinando Workspace, CRM e ERP, com frontends reais e API simulada.
- Smoke HTTP com API real e PostgreSQL descartável: migrações/seeds, Fornecedores, campos opcionais, SKU, categorias e isolamento por empresa.
- Inspeção de capturas desktop/mobile e claro/escuro.

Os cenários incluem contexto de empresa, URLs, permissões, login, convites, troca de tema/idioma, edição/limpeza de cliente, falha/retry, pesquisa fora de ordem, leitura restrita e foco em tela de 320 px. A lista completa está no [registro da fundação compartilhada](../../platform/workspace-ui-foundation.md).

O smoke com API/banco reais foi executado em ambiente isolado. A homologação e o smoke do deployment de destino permanecem etapas da publicação.

## Continuidade

1. A primeira entrega de cálculos/edições/transações do marco 4 foi implementada: [financial-integrity.md](./financial-integrity.md). Histórico de saídas, idempotência e autorização continuam nessa frente.
2. Integrar URLs de registros às jornadas comerciais/operacionais; hoje a navegação por página/empresa já é endereçável.
3. Migrar as demais telas, removendo o CSS transitório `.erp-legacy-content` conforme deixam de usar classes legadas.

Orçamentos e Despesas também passaram a usar os componentes compartilhados durante a entrega financeira; o registro complementar contém os 46 cenários atuais de navegador e a suíte HTTP/PostgreSQL reprodutível.
