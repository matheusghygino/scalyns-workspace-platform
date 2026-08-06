# Client Deployments

## Deployment Model

Current model: dedicated deployment per customer.

Each customer has:

- Dedicated Postgres container and volume.
- Dedicated API container.
- Dedicated CRM web container.
- Dedicated domain/subdomain.
- Dedicated `.env` secrets.

All deployments use Traefik on the external network `edge`.

## Current Image Version

```text
matheushygino/scalyns-api:v0.2.6
matheushygino/scalyns-crm-web:v0.2.6
```

Latest published manifests:

```text
API: sha256:e7525814f28202e5581ef325444e05a711be8fb850476214ed261d828cdaec1e
CRM web: sha256:6ae15613813433cd2e5598718abea34fae200867cb5e70e4dd88943cb3a063eb
```

## Environments

### JSM Cleaning Solutions

```text
URL: https://crm.jsmcleaningsolutions.com
Containers:
- scalyns_postgres_jsm
- scalyns_api_jsm
- scalyns_crm_web_jsm
```

### FS Construction and Remodeling

```text
URL: https://crm.fsconstructionandremodeling.com
Workspace: FS Construction
Owner: Fernando Silva <fs12construction@gmail.com>
Admin: Matheus Hygino <matheus.hygino@scalyns.com>
Containers:
- scalyns_postgres_fs
- scalyns_api_fs
- scalyns_crm_web_fs
```

### EB Servicos de Limpeza

```text
URL: https://crm.eb-servicos.com
Workspace: Eb Servicos
Owner: Evellyn <contato@eb-servicos.com>
Admin: Matheus Hygino <matheus.hygino@scalyns.com>
Containers:
- scalyns_postgres_eb
- scalyns_api_eb
- scalyns_crm_web_eb
```

### Scalyns Demo

```text
URL: https://demo.scalyns.cloud
Workspace: CRM Scalyns
Owner: Matheus Hygino <matheus.hygino@scalyns.com>
Containers:
- scalyns_postgres_demo
- scalyns_api_demo
- scalyns_crm_web_demo
```

## VPS Directory Convention

```text
~/scalyns/jsm-crm/
~/scalyns/fs-construction-crm/
~/scalyns/eb-servicos-crm/
~/scalyns/demo-crm/
```

## Required Environment Variables

Each deployment needs:

```env
POSTGRES_PASSWORD=<generated>
CSRF_SECRET=<generated>
SECRETS_ENCRYPTION_KEY=<generated>
PLATFORM_SMTP_HOST=email.contrap.org
PLATFORM_SMTP_PORT=587
PLATFORM_SMTP_SECURE=false
PLATFORM_SMTP_USERNAME=support@scalyns.cloud
PLATFORM_SMTP_PASSWORD=<support-mailbox-password>
```

Use `openssl rand -hex 32` to generate secrets.

Never change `SECRETS_ENCRYPTION_KEY` after a workspace connects email accounts.

## Deployment Checklist

- DNS `A` record points to VPS.
- `docker-compose.yml` copied to VPS environment directory.
- `.env` created with strong secrets.
- `docker compose pull` runs successfully.
- `docker compose up -d` starts all services.
- API health works.
- Owner bootstrap succeeds.
- Owner can login.
- Matheus admin invite sent and accepted where applicable.
- User invitation email works.
- Email account connection works if mailbox credentials are available.
- Inbox sync works if IMAP is configured.

## Upgrade Checklist

For each environment:

```bash
docker compose pull
docker compose up -d
docker logs --tail 100 scalyns_api_<slug>
curl https://<domain>/api/health
```

## Backup Requirement

Backups are a high-priority next operational task.

Minimum daily backup command pattern:

```bash
docker exec scalyns_postgres_<slug> pg_dump -U scalyns scalyns_workspace_platform > backup-<slug>-$(date +%F).sql
```

Recommended next improvement:

- Daily cron per environment.
- 7 daily backups.
- 4 weekly backups.
- Offsite copy to S3/Backblaze/Wasabi.
- Restore test documentation.
