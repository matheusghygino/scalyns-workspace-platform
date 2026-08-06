# Multi-client production deploy

This document covers the next production environments:

- FS Construction: `https://crm.fsconstructionandremodeling.com`
- EB Servicos: `https://crm.eb-servicos.com`
- Scalyns demo: `https://demo.scalyns.cloud`

All environments use dedicated containers, dedicated Postgres volumes, and the shared external Traefik network `edge`.

## Apps

This workspace supports multiple independent apps per client:

| App | Docker Image | Profile Required |
|-----|-------------|-----------------|
| CRM | `matheushygino/scalyns-crm-web` | Default |
| ERP | `matheushygino/scalyns-erp-web` | `with-erp` |

Each app can be deployed standalone on its own subdomain or alongside other apps in the same stack.

### Standalone CRM Deploy

```yaml
services:
  scalyns_postgres: ...
  scalyns_api: ...
  scalyns_crm_web: ...
```

### CRM + ERP Deploy

```yaml
services:
  scalyns_postgres: ...
  scalyns_api: ...
  scalyns_crm_web: ...
  scalyns_erp_web:
    profiles: ["with-erp"]
```

### Standalone ERP Deploy

```yaml
services:
  scalyns_postgres: ...
  scalyns_api: ...
  scalyns_erp_web: ...
```

## Current Images

```text
matheushygino/scalyns-api:v0.2.6
matheushygino/scalyns-crm-web:v0.2.6
matheushygino/scalyns-erp-web: (upcoming)
```

Published manifests:

```text
matheushygino/scalyns-api:v0.2.6
sha256:e7525814f28202e5581ef325444e05a711be8fb850476214ed261d828cdaec1e

matheushygino/scalyns-crm-web:v0.2.6
sha256:6ae15613813433cd2e5598718abea34fae200867cb5e70e4dd88943cb3a063eb
```

Pull and deploy:

```bash
docker compose pull
docker compose up -d
```

## Local Files

```text
deploy/clients/fs-construction/docker-compose.yml
deploy/clients/fs-construction/.env.example
deploy/clients/fs-construction/create-owner-curl.txt

deploy/clients/eb-servicos/docker-compose.yml
deploy/clients/eb-servicos/.env.example
deploy/clients/eb-servicos/create-owner-curl.txt

deploy/clients/demo/docker-compose.yml
deploy/clients/demo/.env.example
deploy/clients/demo/create-owner-curl.txt
```

## DNS

Create `A` records pointing to the VPS IP `72.60.173.109`:

```text
crm.fsconstructionandremodeling.com  A  72.60.173.109
crm.eb-servicos.com                  A  72.60.173.109
demo.scalyns.cloud                   A  72.60.173.109
```

Confirm the FS domain before deploying. If the correct host is not `crm.fsconstructionandremodeling.com`, replace it in its compose file in `TRUSTED_ORIGINS`, `PUBLIC_APP_URL`, and every Traefik `Host(...)` rule.

## VPS Layout

Use this structure:

```text
~/scalyns/fs-construction-crm/
~/scalyns/eb-servicos-crm/
~/scalyns/demo-crm/
```

Each directory needs:

```text
docker-compose.yml
.env
```

## Generate Secrets

Run on the VPS for each environment and paste values into its `.env` file:

```bash
openssl rand -base64 24
```

Required `.env` keys:

```env
POSTGRES_PASSWORD=<generated>
CSRF_SECRET=<generated>
SECRETS_ENCRYPTION_KEY=<generated>
PLATFORM_SMTP_HOST=email.contrap.org
PLATFORM_SMTP_PORT=587
PLATFORM_SMTP_SECURE=false
PLATFORM_SMTP_USERNAME=support@scalyns.cloud
PLATFORM_SMTP_PASSWORD=<mailbox-password>
```

Important: never change `SECRETS_ENCRYPTION_KEY` after users connect email accounts. It encrypts stored SMTP/IMAP passwords.

## Deploy Commands

For each environment:

```bash
docker compose pull
docker compose up -d
docker compose ps
docker logs --tail 100 scalyns_api_<slug>
```

Slugs:

```text
fs
eb
demo
```

Health checks:

```bash
curl https://crm.fsconstructionandremodeling.com/api/health
curl https://crm.eb-servicos.com/api/health
curl https://demo.scalyns.cloud/api/health
```

If DNS is not propagated, force the VPS IP:

```bash
curl --resolve crm.fsconstructionandremodeling.com:443:72.60.173.109 https://crm.fsconstructionandremodeling.com/api/health
curl --resolve crm.eb-servicos.com:443:72.60.173.109 https://crm.eb-servicos.com/api/health
curl --resolve demo.scalyns.cloud:443:72.60.173.109 https://demo.scalyns.cloud/api/health
```

## Bootstrap Owners

Use each `create-owner-curl.txt`, replace `CHANGE_ME_STRONG_PASSWORD`, then run it once.

Owners:

```text
FS Construction
Owner: Fernando Silva <fs12construction@gmail.com>
Workspace: FS Construction

EB Servicos
Owner: Evellyn <contato@eb-servicos.com>
Workspace: Eb Servicos

Demo
Owner: Matheus Hygino <matheus.hygino@scalyns.com>
Workspace: CRM Scalyns
```

After the first owner logs in for FS and EB, invite `matheus.hygino@scalyns.com` as Admin from `Settings > Users`.

## Post-deploy Checklist

- Domain opens CRM login page.
- `GET /api/health` returns API health JSON.
- Owner can login.
- `Settings > Users` can send invitation email.
- `matheus.hygino@scalyns.com` is admin on FS and EB.
- Default pipeline exists.
- Email account can be connected and tested if the client already has mailbox credentials.
- Send one test email.
- Sync inbox if IMAP is configured.

## Demo Operating Model

Use `demo.scalyns.cloud` as assisted demo/trial only.

Recommended for now:

- Do not publish a permanent public demo password.
- Add a site CTA: `Request demo access`.
- Create/invite each lead manually.
- Reset demo data periodically or keep it as a curated demo workspace.

## Backups

Before onboarding real users, add daily Postgres backups per environment.

Minimum command pattern:

```bash
docker exec scalyns_postgres_<slug> pg_dump -U scalyns scalyns_workspace_platform > backup-<slug>-$(date +%F).sql
```

Recommended next step: automate backups with retention and offsite upload.
