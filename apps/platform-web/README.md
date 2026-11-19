# Scalyns Workspace

Portal existente da plataforma: autenticação, seleção de empresa e acesso aos aplicativos habilitados. A implantação continua assistida, conforme a [visão de produto](../../docs/product/scalyns-workspace-vision.md).

## Experiência atual

- Shell compartilhado com o CRM: sidebar recolhível, navegação mobile, área de conteúdo e overlays.
- Login, configuração do primeiro proprietário e aceite de convite.
- Empresas: selecionar, criar, renomear e arquivar, respeitando o acesso resolvido pelo servidor.
- Launcher de CRM/ERP condicionado à habilitação e às permissões do usuário.
- PT-BR/inglês sem recarregar ou apagar formulários.
- Temas claro, escuro e sistema; compatibilidade com a preferência local legada do CRM.
- Estados separados de carregamento, ausência de dados, falha de rede, sessão expirada e acesso negado.

## Desenvolvimento

```sh
pnpm --filter @scalyns/platform-web... build
pnpm --filter @scalyns/platform-web dev
```

O Vite usa a porta 3000. Configure as variáveis públicas para o ambiente utilizado:

| Variável | Uso |
|---|---|
| `VITE_API_URL` | Endereço da API; padrão `/api`, atendido pelo proxy do deployment. Para Vite sem proxy, use o endereço da API acessível pelo navegador. |
| `VITE_CRM_URL` | URL do CRM desta instalação, incorporada durante o build. |
| `VITE_ERP_URL` | URL do ERP desta instalação, incorporada durante o build. |

No desenvolvimento, endereços de produto ausentes usam as portas existentes 3001/3002. Em produção, um endereço ausente ou inválido aparece como configuração pendente, sem gerar link para localhost ou para o próprio portal.

Os links preservam caminhos, parâmetros e fragmentos configurados e acrescentam o `workspaceId` selecionado.

Nas imagens publicadas, `SCALYNS_API_URL`, `SCALYNS_CRM_URL` e `SCALYNS_ERP_URL` podem ser definidos no ambiente do container. São lidos na inicialização via `/runtime-config.js` e têm prioridade sobre os `VITE_*` incorporados no build. [Compose do Workspace existente e comandos de atualização](../../deploy/scalyns-cloud/README.md).

## Contrato de acesso

`GET /workspaces/:id/apps`, com `x-workspace-id`, retorna os aplicativos habilitados e o contexto do usuário:

```ts
{
  apps: Array<{ id: string; appKey: string; status: string }>;
  context: {
    workspaceId: string;
    isAdmin: boolean;
    roleKey?: string;
    permissions: string[];
  };
}
```

A UI valida que o contexto corresponde à empresa solicitada. As ações administrativas continuam protegidas na API. A apresentação do launcher não substitui a autorização dos próprios produtos.

**Atualização coordenada:** esta entrega do portal requer a API com o campo `context` acima. Publicar a API correspondente antes ou junto do portal. Instalações antigas recebem uma mensagem de contexto indisponível em vez de permissões presumidas.

## Verificação

```sh
pnpm --filter @scalyns/platform-web test
pnpm --filter @scalyns/platform-web typecheck
pnpm --filter @scalyns/platform-web lint
pnpm --filter @scalyns/platform-web... build
```

Os testes do modelo verificam seleção de empresa, links de produto e regras de apresentação administrativa. Os cenários de navegador executados nesta entrega estão descritos no [registro da fundação visual](../../docs/platform/workspace-ui-foundation.md).

## Continuidade

- [Planejamento aprovado e progresso](../../docs/product/erp-workspace-evolution-plan.md)
- [Responsabilidades do portal e dos shells](../../docs/platform/03-branding-and-app-shell.md)
