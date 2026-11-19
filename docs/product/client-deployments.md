# Client Deployments

## Deployment Model

Current model: dedicated deployment per customer.

Each customer has:

- Dedicated Postgres container and volume.
- Dedicated API container.
- Dedicated CRM web container.
- Dedicated worker container (same API image; runs Jobber/Calendar/Email schedulers).
- Dedicated domain/subdomain.
- Dedicated `.env` secrets.

All deployments use Traefik on the external network `edge`.

## Current Image Version

```text
matheushygino/scalyns-api:v1.6.1
matheushygino/scalyns-crm-web:v1.6.1
```

Latest published manifests:

```text
API: sha256:5537aea79d3fe8f8fcca51dff71749124c3067bc6e5d609c69a3340a8e0ea75e
CRM web: sha256:f6d709709c94c33d72117d3a25a1caee87fe35d9596db30f0afea94921a964dd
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

### Scalyns Demo (self-service)

```text
URL: https://demo.scalyns.cloud
Type: self-service demo sandbox (no owner account; each visitor gets a disposable 1-hour
      workspace seeded with mock data, removed automatically by the worker)
Stack: deploy/demo-crm/ (docker-compose.yml + .env, see its README)
Containers:
- scalyns_postgres_demo
- scalyns_api_demo
- scalyns_worker_demo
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
INTERNAL_JOB_TOKEN=<generated>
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

After upgrading, confirm the served bundle changed (the demo and the client stacks must run the same
image; on the VPS use `sh deploy/upgrade-crm-web.sh <tag>` to upgrade all stacks in one pass):

```bash
curl -s https://<domain>/ | grep -o 'assets/index-[^"]*'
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
