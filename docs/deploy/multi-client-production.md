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
matheushygino/scalyns-api:v1.6.1
matheushygino/scalyns-crm-web:v1.6.1
matheushygino/scalyns-erp-web:v1.8.0
```

For the internal Workspace + CRM + ERP and dedicated ERP deployments, use the
[v1.8.0 deployment guide](../../deploy/scalyns-cloud/README.md): API/worker and ERP **`v1.8.0`**,
Workspace `v1.7.0`, with the existing CRM `v1.6.1`. The ERP analytical dashboard requires API
`v1.8.0` as well as the new web image. The dedicated client CRM releases above remain on their own manifests.

Release notes:

- CRM `v1.0.0` (visibility model, private attachments, Google Calendar sync, kanban performance,
  administration): [`docs/releases/v1.0.0.md`](../releases/v1.0.0.md)
- CRM `v1.0.1` (Google Calendar configurable from the Integrations UI):
  [`docs/releases/v1.0.1.md`](../releases/v1.0.1.md)
- CRM `v1.0.2` (dark mode for the CRM): [`docs/releases/v1.0.2.md`](../releases/v1.0.2.md)
- CRM `v1.0.3` (pipeline redesign, KPI header, classification fix):
  [`docs/releases/v1.0.3.md`](../releases/v1.0.3.md)
- CRM `v1.0.4` (visible tags, styled won confirmation, Work Requests polish):
  [`docs/releases/v1.0.4.md`](../releases/v1.0.4.md)
- CRM `v1.0.5` (self-service demo: sandbox provisioning, demo banner/expiry screen, cleanup worker;
  API `v1.0.3`): [`docs/releases/v1.0.5.md`](../releases/v1.0.5.md)
- CRM `v1.1.0` (App Marketplace: catalog, detail pages, tutorials and connection management):
  [`docs/releases/v1.1.0.md`](../releases/v1.1.0.md)
- CRM `v1.1.1` (hotfix: v1.1.0 image shipped with a local API base URL — use v1.1.1):
  [`docs/releases/v1.1.1.md`](../releases/v1.1.1.md)
- CRM `v1.2.0` (Email Marketing redesign: dashboard, wizard, visual builder, reports and real scheduling;
  API `v1.1.0`): [`docs/releases/v1.2.0.md`](../releases/v1.2.0.md)
- CRM `v1.3.0` (SMS Marketing redesign, worker SMS queue, version alignment API + CRM):
  [`docs/releases/v1.3.0.md`](../releases/v1.3.0.md)
- CRM `v1.4.0` (contact/lead pickers in Email and SMS campaigns):
  [`docs/releases/v1.4.0.md`](../releases/v1.4.0.md)
- CRM `v1.5.0` (automations redesign, run history and in-app guides):
  [`docs/releases/v1.5.0.md`](../releases/v1.5.0.md)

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

deploy/demo-crm/docker-compose.yml
deploy/demo-crm/.env.example
deploy/demo-crm/README.md          # self-service demo stack for demo.scalyns.cloud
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
INTERNAL_JOB_TOKEN=<generated>
PLATFORM_SMTP_HOST=email.contrap.org
PLATFORM_SMTP_PORT=587
PLATFORM_SMTP_SECURE=false
PLATFORM_SMTP_USERNAME=support@scalyns.cloud
PLATFORM_SMTP_PASSWORD=<mailbox-password>
```

Important: never change `SECRETS_ENCRYPTION_KEY` after users connect email accounts. It encrypts stored SMTP/IMAP passwords.

## Background worker (required for automation)

Every stack must run the `scalyns_worker` service (same `scalyns-api` image, command
`pnpm --filter @scalyns/worker start`, internal network only). It calls the authenticated internal jobs on
every poll (`WORKER_POLL_INTERVAL_MS`, default 5 minutes):

```text
/internal/jobs/jobber-sync    periodic Jobber sync
/internal/jobs/calendar-sync Google Calendar sync and push watches
/internal/jobs/email-queue    scheduled email campaigns + delivery queue (v1.2.0+)
/internal/jobs/demo-cleanup   demo workspace cleanup (no-op outside DEMO_MODE)
```

Without the worker, scheduled email campaigns never dispatch (only the first 25 recipients of an immediate
send are processed inline), Google Calendar sync never runs, and Jobber only syncs through the manual button.
The API and the worker must share the same `INTERNAL_JOB_TOKEN`.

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

## Upgrading all environments (demo mirrors production)

The demo stack uses the **exact same published images** as the client stacks. When a release is
published, upgrade every stack in the same pass so the demo never drifts from production:

```bash
sh deploy/upgrade-crm-web.sh v1.1.1
```

The script rewrites the pinned `scalyns-crm-web` tag in every stack, updates
`SCALYNS_CRM_WEB_IMAGE` when the internal stack overrides it via `.env`, pulls the image and recreates
the containers. Verify each domain after (the served hash must match the release):

```bash
curl -s https://demo.scalyns.cloud/ | grep -o 'assets/index-[^"]*'
curl -s https://crm.scalyns.cloud/ | grep -o 'assets/index-[^"]*'
curl -s https://crm.jsmcleaningsolutions.com/ | grep -o 'assets/index-[^"]*'
curl -s https://crm.fsconstructionandremodeling.com/ | grep -o 'assets/index-[^"]*'
curl -s https://crm.eb-servicos.com/ | grep -o 'assets/index-[^"]*'
```

Expected for `v1.1.1`: `assets/index-4BGHg2bU.js`. If a domain still serves an old bundle after the
upgrade, hard refresh the browser, then check `docker compose ps` and
`docker inspect <container> --format '{{.Config.Image}}'` in that stack.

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

`demo.scalyns.cloud` runs the self-service demo stack (`deploy/demo-crm`, `DEMO_MODE=true`).

- The demo uses the same published images as production. Always upgrade demo and client stacks
  together with the script above so the demo remains a mirror of the real CRM.
- Each visitor gets an isolated workspace seeded with mock data (USD, two pipelines) for 1 hour;
  expired workspaces and their files are deleted by the worker (`demo-cleanup`).
- The site form captures the lead through the n8n Worker before redirecting to the demo; when the demo
  is unavailable, the visitor goes to `/thanks`.
- Concurrency is capped by `DEMO_MAX_ACTIVE` (default 20); `DEMO_SESSION_MINUTES=60`.
- Required demo env: `TURNSTILE_SECRET`, `INTERNAL_JOB_TOKEN`, `POSTGRES_PASSWORD`, `CSRF_SECRET`,
  `SECRETS_ENCRYPTION_KEY` (see `deploy/demo-crm/README.md`).

## Backups

Before onboarding real users, add daily Postgres backups per environment.

Minimum command pattern:

```bash
docker exec scalyns_postgres_<slug> pg_dump -U scalyns scalyns_workspace_platform > backup-<slug>-$(date +%F).sql
```

Recommended next step: automate backups with retention and offsite upload.
