# Entrega 1 — Fundação visual e Workspace

Data: 20/10/2026. Estado: implementado e validado localmente; publicação depende da preparação da release.

Parte do [planejamento aprovado de ERP e Workspace](../product/erp-workspace-evolution-plan.md).

## O que foi entregue

### Fundação compartilhada

- `packages/ui/src/app-shell.tsx`: extração do padrão operacional do CRM em shell configurável por aplicativo.
- Sidebar 256/80 px com persistência, grupos, header/mobile overlay, atalhos inferiores, safe areas e rolagem independente do conteúdo.
- `AppIcon`: vocabulário de ícones compartilhado, preservando os ícones existentes do CRM.
- `theme.ts`: claro/escuro/sistema, acompanhamento do sistema, sincronização entre abas da mesma origem e leitura da chave legada `scalyns.crm.theme`.
- Chave atual de tema: `scalyns.theme`. A preferência continua local ao navegador/origem.
- Tokens semânticos de foreground/borda para alertas e badges nos dois temas.
- O CRM consome o shell e o controlador de tema compartilhados através das interfaces já utilizadas pelas suas páginas.
- ERP e Workspace compartilham os controles de aparência/idioma. A paginação aceita textos localizados, e seus controles possuem IDs independentes.

### Workspace existente

- Login e configuração inicial com apresentação atualizada e mensagens PT-BR/EN.
- Aceite do parâmetro `?invitation=...` no portal, utilizando o endpoint de convite existente.
- Telas de aplicativos e empresas com URLs `?page=apps` e `?page=workspaces`.
- Seleção, criação, renomeação e arquivamento usando os endpoints existentes.
- Ações administrativas condicionadas ao contexto efetivo de acesso.
- Launcher de CRM/ERP condicionado a apps habilitados e permissões do usuário.
- Endereços configurados preservados, incluindo caminho/query/hash; empresa adicionada com `URLSearchParams`.
- Ausência de URL de produção apresentada como configuração pendente.
- Erros de carregamento separados de lista vazia e com opção de repetir.
- Formulários preservados ao alterar idioma ou quando uma mutação falha.
- Diagnóstico técnico retirado da navegação cotidiana.

## Continuidade de contexto

1. Consultar sessão e empresas ativas disponíveis ao usuário.
2. Priorizar empresa explicitamente solicitada pela URL.
3. Se a URL solicita empresa indisponível, mostrar o erro sem abrir outra empresa silenciosamente.
4. Sem solicitação explícita, usar uma preferência válida ou a empresa atual/primeira disponível.
5. Confirmar a troca pela API antes de apresentar o novo contexto.
6. Consultar apps com `x-workspace-id` explícito e validar o contexto retornado.
7. Bloquear links durante a troca e descartar o contexto anterior.
8. Montar links com o ID selecionado. O ERP valida essa empresa antes de carregar suas páginas, inclusive quando a sessão ou o storage apontam para outra empresa.

O endpoint existente `GET /workspaces/:id/apps` agora acrescenta `context` com `workspaceId`, `isAdmin`, `roleKey` e `permissions`, obtidos por `requireWorkspace`. A lista `apps` mantém seu formato.

## Preparação da publicação

- Publicar a API com esse contexto antes ou junto do novo portal.
- Recompilar CRM, ERP e Workspace com a nova biblioteca UI.
- Utilizar os hosts, manifest e imagens correspondentes à instalação em uso.
- Conferir `VITE_API_URL`, `VITE_CRM_URL` e `VITE_ERP_URL` no build do portal.
- Conferir `VITE_PLATFORM_URL` no build do ERP para habilitar o retorno ao Workspace. O login direto de conta existente funciona também no ERP standalone.
- Executar smoke de login, seleção/troca de empresa, launcher, convite e logout no ambiente de destino.
- Esta entrega não adiciona migrações de banco.

## Verificações executadas

- Build do Workspace e dependências compartilhadas.
- Builds do CRM e do ERP.
- Typecheck de UI, Workspace, CRM, ERP e API.
- Lint dos arquivos da fundação/Workspace e da nova tela de Clientes sem erros ou avisos. As páginas legadas do ERP ainda têm avisos de hooks preexistentes, tratados à medida que migram.
- 8 testes do modelo de contexto, URLs e apresentação administrativa do Workspace.
- 6 testes de navegação, resolução de empresa e apresentação de acesso do ERP.
- 88 testes da API, incluindo isolamento de workspace e políticas de acesso existentes.

### Navegador — Chrome headless, API simulada

Os 24 cenários iniciais abaixo foram repetidos com sucesso na entrega de Fornecedores/Catálogo, que ampliou a validação para 38 cenários. O registro complementar inclui também 91 testes da API e smoke com PostgreSQL real: [vendors-catalog-ui.md](../apps/erp/vendors-catalog-ui.md).

Os cenários de navegador usam os frontends reais servidos pelo Vite, com respostas da API simuladas e dados fictícios:

1. Empresa da URL prevalece sobre sessão/storage; preservação dos parâmetros dos aplicativos.
2. Troca bloqueia links antigos e aplica permissões da nova empresa.
3. Renomeação com empresa explícita e CSRF.
4. Alteração imediata do tema e acompanhamento de `prefers-color-scheme`.
5. Falha dos apps distinta de lista vazia e recuperação por retry.
6. Empresa indisponível na URL não abre outra empresa.
7. Erros de login traduzidos e formulário preservado durante troca de idioma.
8. Aceite de convite pelo portal e remoção do token da URL após sucesso.
9. Criação/arquivamento e seleção de empresa remanescente.
10. Sessão/CSRF expirados retornam ao login.
11. Navegação mobile, contenção/retorno de foco, Escape, tema legado e ausência de overflow horizontal.
12. CRM com shell compartilhado, persistência da sidebar, tema legado e menu mobile.
13. ERP prioriza a empresa do launcher e envia esse contexto nas leituras de domínio.
14. Navegação do ERP preserva página/empresa no refresh, histórico e retorno ao Workspace.
15. Detalhe de cliente distingue ausência de resumo financeiro de saldo zero.
16. Menu mobile do ERP abre destinos existentes sem overflow global.
17. Empresa indisponível ou ERP desabilitado bloqueiam o carregamento das páginas de negócio.
18. Login direto de conta existente no ERP standalone.
19. Deep link de relatórios respeita a permissão de relatórios financeiros.
20. Edição de cliente limpa campos/vínculos e preserva formulário durante troca de idioma.
21. Falha de salvamento preserva o cadastro e permite retry sem duplicar uma escrita pendente.
22. Busca de clientes descarta resposta antiga; filtro sem resultados pode ser limpo.
23. Perfil de leitura não apresenta criar/editar/arquivar, inclusive no detalhe.
24. Editor mobile de cliente mantém foco, cabe em tela estreita e restaura foco ao fechar.

Capturas de desktop/mobile e temas foram inspecionadas. Nenhuma exceção não tratada apareceu nesses cenários.

Essa verificação não substitui homologação com banco/API reais nem o smoke do deployment publicado.
