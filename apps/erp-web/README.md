# Scalyns ERP

ERP existente da plataforma, utilizável no Workspace e em instalações standalone. A evolução segue o [planejamento aprovado](../../docs/product/erp-workspace-evolution-plan.md).

## Estrutura atual

- Shell, temas, idioma e navegação mobile compartilhados com CRM/Workspace.
- URL `?page=customers&workspaceId=...`, preservada no refresh/histórico.
- Páginas existentes carregadas sob demanda e separadas pelo contexto da empresa.
- Login direto de conta existente, logout e estados específicos de carregamento, falha e acesso negado.
- Configuração do primeiro proprietário/empresa em uma instalação standalone nova; a API bloqueia novo bootstrap após a primeira empresa.
- Menus e deep links condicionados às permissões exigidas atualmente pela API.
- Clientes e Fornecedores com a mesma base de listagem, filtros, paginação, criação, edição, consulta e arquivamento usando componentes compartilhados.
- Catálogo com o mesmo padrão, modos de SKU automático/manual, validação cancelável e gerenciamento de categorias em overlays.
- Escritas condicionadas às permissões do domínio; falhas preservam formulários e oferecem recuperação.
- Orçamentos com edição de rascunho, prévia de valores compartilhada com a API e desconto fixo/percentual por linha.
- Despesas com edição de pagamentos parciais preservada, dados de pagamento protegidos e registro de novos pagamentos em formulário próprio.
- Dashboard analítico com quatro visões, filtros de período/moeda, comparação, gráficos, aging, rankings, estoque crítico, detalhes de KPIs, exportação CSV e widgets pessoais.

## Desenvolvimento e verificação

```sh
pnpm --filter @scalyns/erp-web... build
pnpm --filter @scalyns/erp-web dev
pnpm --filter @scalyns/erp-web typecheck
pnpm --filter @scalyns/erp-web test
pnpm --filter @scalyns/erp-domain test
pnpm test:erp:financial
pnpm test:erp:analytics
pnpm test:erp:release
```

Vite usa a porta 3002. `VITE_API_URL` é incorporada no build; o padrão `/api` depende do proxy da instalação. Para desenvolvimento sem proxy, configure a URL da API acessível pelo navegador.

`VITE_PLATFORM_URL` configura o link de retorno ao Workspace no build. Nas imagens publicadas, `SCALYNS_API_URL` e `SCALYNS_PLATFORM_URL` configuram essas URLs no início do container via `/runtime-config.js`, com prioridade sobre os valores de build. Retorno vazio desativa o link no standalone.

## Contexto e publicação

Esta versão requer a API que retorna `context` em `GET /workspaces/:id/apps`, com o workspace e permissões resolvidos pelo servidor. Atualize essa API antes ou junto do frontend.

A API desta entrega também preserva a limpeza explícita de `salesPrice`, `costPrice` e `reorderPoint`: `""` vira ausência de valor no banco, enquanto zero continua zero. Essa distinção é utilizada pelo editor do Catálogo.

API e frontend compartilham `@scalyns/erp-domain`. Valores monetários e percentuais aceitam precisão efetiva de até duas casas; descontos percentuais são arredondados por linha. A suíte `pnpm test:erp:financial` requer Docker e cria/remove um PostgreSQL descartável, sem usar o banco configurado na instalação.

A empresa solicitada explicitamente tem prioridade sobre sessão/storage. Uma empresa indisponível não é substituída silenciosamente por outra. As requisições de domínio usam `x-workspace-id` explícito.

O gate do frontend reflete o contrato atual da API: leituras gerais usam `erp.view.workspace`, dashboard analítico/relatórios exigem também `erp.view_financial_reports` e configurações usam `erp.manage_settings`. O dashboard requer API v1.8.0, com endpoints próprios e valores separados por moeda. O alinhamento completo de escopos `self/team` faz parte do marco de integridade/autorização.

## Registro de entrega

- [Imagens v1.8.0, composes e comandos de deploy](../../deploy/scalyns-cloud/README.md).
- [Dashboard analítico: indicadores, semântica e testes](../../docs/apps/erp/analytical-dashboard.md).
- [Fundação de UI/UX e cadastros do ERP](../../docs/apps/erp/ui-foundation.md).
- [Migração de Fornecedores e Catálogo](../../docs/apps/erp/vendors-catalog-ui.md).
- [Integridade financeira: cálculos, edições e concorrência](../../docs/apps/erp/financial-integrity.md).
