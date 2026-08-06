# JSM Production Deploy

## Target

- CRM URL: `https://crm.jsmcleaningsolutions.com`
- Web app: `/`
- API: `/api`
- Reverse proxy: Traefik on external Docker network `edge`
- TLS certresolver: `mytlschallenge`
- Database: new private PostgreSQL container for Scalyns

## Image Strategy

Recommended production flow:

1. Build images locally or in CI.
2. Push versioned images to a registry such as GitHub Container Registry or Docker Hub.
3. On the VPS, deploy using `docker compose pull && docker compose up -d`.

This is preferable to building on the VPS because it gives reproducible releases, faster deploys, and easier rollback.

Example image names:

```txt
matheushygino/scalyns-api:v0.2.16
matheushygino/scalyns-crm-web:v0.2.16
```

Fast first deploy alternative:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

This builds on the VPS from source. It works, but is less clean for long-term operations.

## VPS Files

Copy these files to the deployment directory on the VPS:

```txt
docker-compose.prod.yml
.env.production
```

If building on the VPS, the whole repository must also be present.

Create `.env.production` from `.env.production.example` and set strong values:

```txt
POSTGRES_PASSWORD=<long random password>
CSRF_SECRET=<long random secret>
SECRETS_ENCRYPTION_KEY=<different long random secret>
TRUSTED_ORIGINS=https://crm.jsmcleaningsolutions.com
PUBLIC_APP_URL=https://crm.jsmcleaningsolutions.com
PLATFORM_EMAIL_FROM=support@scalyns.cloud
PLATFORM_EMAIL_FROM_NAME=Scalyns Support
PLATFORM_EMAIL_REPLY_TO=support@scalyns.cloud
PLATFORM_SMTP_HOST=mail.scalyns.cloud
PLATFORM_SMTP_PORT=465
PLATFORM_SMTP_SECURE=true
PLATFORM_SMTP_USERNAME=support@scalyns.cloud
PLATFORM_SMTP_PASSWORD=<mailcow mailbox password>
VITE_API_URL=/api
```

If using registry images, also set:

```txt
SCALYNS_API_IMAGE=matheushygino/scalyns-api:v0.2.16
SCALYNS_CRM_WEB_IMAGE=matheushygino/scalyns-crm-web:v0.2.16
SCALYNS_ERP_WEB_IMAGE=matheushygino/scalyns-erp-web:<tag>
ERP_HOST=erp.clientdomain.com
```

## Build And Push Images

Current Docker Hub release:

```bash
docker pull matheushygino/scalyns-api:v0.2.16
docker pull matheushygino/scalyns-crm-web:v0.2.16
```

Published manifests:

```text
matheushygino/scalyns-api:v0.2.16
sha256:196d706a26aaff873c779a8b40f1139f4ba7cc393dd5ee4cd0601302a0302bea

matheushygino/scalyns-crm-web:v0.2.16
sha256:c79d60a2fb68a9c7bf3921b2f0f1e903e9477b0795a3c520d5760c1518f6d4bb
```

## Deploy

On the VPS:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml pull
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

If building on the VPS:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

## Checks

```bash
curl -I https://crm.jsmcleaningsolutions.com
curl https://crm.jsmcleaningsolutions.com/api/health
docker logs --tail 100 scalyns_api
docker logs --tail 100 scalyns_crm_web
```

Expected API health response:

```json
{"status":"ok","service":"scalyns-api"}
```

## Notes

- PostgreSQL is not exposed publicly.
- API and Postgres communicate over the private `scalyns_internal` network.
- Traefik routes `/api` to the API and strips the `/api` prefix.
- The CRM frontend uses `VITE_API_URL=/api` in production.
- `COOKIE_SECURE=true` is set in production.
- `CSRF_SECRET` is required in production.
- `SECRETS_ENCRYPTION_KEY` is required in production and is used to encrypt SMTP/IMAP passwords before storage.
- `PLATFORM_SMTP_*` powers platform transactional email such as user invitations and is separate from workspace CRM email accounts.
- Auth endpoints have a basic per-IP rate limit controlled by `AUTH_RATE_LIMIT_MAX` and `AUTH_RATE_LIMIT_WINDOW_MS`.
- JSON request bodies are limited by `MAX_JSON_BODY_BYTES`.
- The API service runs database migrations and core seeds before starting. This is acceptable for the first single-instance deployment; move migrations to a one-off release job before scaling API replicas.
