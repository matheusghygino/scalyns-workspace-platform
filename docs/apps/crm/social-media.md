# Social media no CRM

O módulo de redes sociais permite conectar várias contas de vários clientes, criar e aprovar publicações, agendar, publicar, acompanhar comentários e avaliações. O MVP usa a Meta Graph API (Instagram Business e Páginas do Facebook). A arquitetura já separa provedor, conta, publicação e engajamento para receber Google Business, YouTube, TikTok e LinkedIn em fases seguintes.

## Superfície do produto

- **Visão geral** (`/social`): saúde das contas, próximas publicações, fila de aprovação e engajamento recente.
- **Publicações** (`/social-posts`): lista e calendário, composer com mídia, prévia, múltiplas contas, rascunho, aprovação, agendamento, publicação e retry.
- **Comentários e avaliações** (`/social-inbox`): inbox unificado, resposta pública, resolução/ignorância, atribuição, conversão em lead e vínculo com o CRM.
- **Contas e clientes** (`/social-accounts`): conexão OAuth da Meta, descoberta de Páginas e contas Instagram, mapeamento para organizações/clientes, teste, pausa e desconexão.

Os itens de navegação usam as permissões `social.*` e ficam ocultos no modo demonstração.

## Arquitetura

```
CRM Web (pages/social)
  → API /social/*
    → Meta Graph API
    → S3/R2/MinIO (mídia pública)
    → PostgreSQL (contas, posts, engajamento, jobs)
    → Webhook Meta (comentários) → evento persistido → fila
  → Worker (/internal/jobs/social-publish-queue e /social-sync-queue)
```

O módulo não reutiliza `connector_configs` porque o Integration Hub atual assume uma conta por provedor. A conexão social tem um modelo próprio, com uma autorização OAuth que pode revelar N Páginas e N contas Instagram, além de permitir várias autorizações Meta no mesmo workspace.

### Tabelas

- `social_clients`: agrupador de cliente, com `organization_id` opcional.
- `social_connections`: autorização OAuth por provedor/usuário; tokens criptografados.
- `social_accounts`: conta individual (`instagram_business` ou `facebook_page`), vinculada ao cliente e à conexão.
- `social_media_assets`: uploads de imagem/vídeo.
- `social_posts`, `social_post_targets`, `social_post_media`: conteúdo, destinos por conta e mídia ordenada.
- `social_engagement_items`, `social_engagement_replies`: comentários/avaliações e respostas.
- `social_jobs`: fila persistente com lease, tentativas e idempotência.
- `social_webhook_events`: recebimento durável de webhooks com deduplicação.
- `social_oauth_states`, `social_account_discoveries`: OAuth com state de uso único e descoberta de contas antes do vínculo.
- `social_sync_states`: cursores de sincronização por conta.

A migração é gerada em `packages/db/migrations` e cria apenas as tabelas do módulo.

## Configuração

```env
SOCIAL_ENABLED=true
SOCIAL_META_ENABLED=true
META_SOCIAL_APP_ID=
META_SOCIAL_APP_SECRET=
META_SOCIAL_REDIRECT_URI=https://crm.exemplo.com/api/social/oauth/meta/callback
META_WEBHOOK_VERIFY_TOKEN=
```

`META_SOCIAL_APP_ID` e `META_SOCIAL_APP_SECRET` usam `META_APP_ID`/`META_APP_SECRET` como fallback. Em desenvolvimento o callback padrão é `http://localhost:4000/social/oauth/meta/callback`; em produção derive do domínio público (`/api/social/oauth/meta/callback`).

### Meta App Review

1. Criar um app do tipo Business no Meta for Developers.
2. Adicionar Facebook Login e configurar o redirect URI acima.
3. Solicitar as permissões:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_read_user_content`
   - `pages_manage_posts`
   - `pages_manage_engagement`
   - `instagram_basic`
   - `instagram_content_publish`
   - `instagram_manage_comments`
4. Concluir a verificação de negócio, publicar política de privacidade/termos e enviar screencasts por permissão.
5. Configurar o webhook:
   - URL: `https://crm.exemplo.com/api/social/webhooks/meta`
   - Verify token: `META_WEBHOOK_VERIFY_TOKEN`
   - Assinar os campos de Página (`feed`) e Instagram (`comments`).
6. Configurar Deauthorize Callback: `https://crm.exemplo.com/api/social/webhooks/meta/deauthorize`.
7. Configurar Data Deletion Request URL: `https://crm.exemplo.com/api/social/webhooks/meta/data-deletion`. O endpoint valida `signed_request`, remove tokens e comentários do usuário nas contas afetadas e devolve uma URL de status.
8. Enquanto o app estiver em Development Mode, use contas e Páginas de teste com usuários administradores do app.

### Mídia

Para produção, use um bucket S3/R2/MinIO com leitura pública ou CDN:

```env
SOCIAL_MEDIA_STORAGE=s3
SOCIAL_MEDIA_S3_ENDPOINT=
SOCIAL_MEDIA_S3_REGION=
SOCIAL_MEDIA_S3_BUCKET=
SOCIAL_MEDIA_S3_ACCESS_KEY_ID=
SOCIAL_MEDIA_S3_SECRET_ACCESS_KEY=
SOCIAL_MEDIA_S3_FORCE_PATH_STYLE=true
SOCIAL_MEDIA_PUBLIC_BASE_URL=https://media.exemplo.com
```

Instagram e Google Business exigem que a Meta/Google consiga baixar a mídia por URL pública. O adaptador local serve URLs assinadas por 7 dias e é destinado apenas a desenvolvimento ou instalações pequenas com API publicamente acessível. O limite padrão por arquivo é 200 MB (`SOCIAL_MEDIA_MAX_BYTES`).

## Fluxo de publicação

1. O usuário cria um rascunho com cliente, contas de destino e mídia.
2. O rascunho é enviado para aprovação; quem criou não pode aprovar (segregação).
3. Após aprovação, um usuário autorizado agenda. O sistema cria um job idempotente por destino.
4. O worker reserva o job, publica na Meta e grava `external_post_id`, permalink e status.
5. Falhas transitórias usam retry com backoff. Instagram usa o `creation_id` do container para reconciliação antes de repetir.
6. O status do post é derivado dos destinos (`partially_published` quando misto).

## Engajamento

- Webhooks Meta são verificados com `X-Hub-Signature-256`, persistidos antes do ACK e deduplicados.
- Um polling de segurança por conta complementa os webhooks e busca comentários recentes e avaliações do Facebook.
- Responder comentários usa `POST /{comment-id}/comments` (Facebook) ou `/{comment-id}/replies` (Instagram).
- Respostas a avaliações do Facebook dependem da disponibilidade da Pages API. Quando a Meta rejeitar a chamada, o CRM exibe o erro e mantém o item para tratamento no Facebook.

## Permissões

- `social.accounts.read.workspace`
- `social.accounts.manage.workspace` (owner/admin; conectar, testar, pausar, desconectar)
- `social.clients.read.workspace`
- `social.clients.manage.workspace`
- `social.posts.read/create/update/approve/schedule/publish/cancel.workspace`
- `social.engagement.read/reply/assign.workspace`

Todas as ações administrativas geram `audit_logs`. Tokens nunca são devolvidos ao browser, e consultas sempre validam o workspace.

## Operação

- Worker: lanes independentes `social-publish-queue` e `social-sync-queue`.
- Migração/seed:
  - `pnpm --filter @scalyns/db db:generate`
  - `pnpm db:migrate`
  - `pnpm db:seed`
- Verificação:
  - `pnpm typecheck`
  - `pnpm lint`

## Limitações atuais

- Apenas Meta (Instagram + Facebook Pages). Google Business, YouTube, TikTok e LinkedIn ainda não estão implementados.
- Avaliações do Instagram não existem; o inbox do MVP cobre comentários de IG/FB e reviews do Facebook.
- Histórias e Reels possuem validações específicas de mídia e podem exigir ajuste conforme a versão da API da Meta.
- Não há aprovação por cliente externo; a aprovação é feita por um membro do workspace com permissão.
- O worker precisa estar ativo para agendamentos e sincronização.
