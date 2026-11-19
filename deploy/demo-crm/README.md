# Scalyns CRM demo — `demo.scalyns.cloud`

Self-service demo stack served at **https://demo.scalyns.cloud** on the shared VPS. Visitors submit
the demo form on scalyns.com and are dropped into a disposable CRM sandbox with mock data for 1 hour.

VPS directory convention: `~/scalyns/demo-crm/` (this folder).

## How it works

1. The site posts the lead to the n8n Worker (as usual) and then calls `POST /api/demo/access` with a
   Cloudflare Turnstile token.
2. The API returns a one-time URL (`/api/demo/start?token=...`, valid for `DEMO_TOKEN_MINUTES`). Opening
   it provisions a fresh workspace, seeds mock data (2 pipelines, ~70 leads, work requests, notes,
   dashboard) and starts a 1-hour session.
3. The CRM shows a countdown banner. When the session expires the user sees the demo-expired screen.
4. The worker runs the `demo-cleanup` job on every poll: expired workspaces and their files are deleted,
    stale tokens are pruned. `DEMO_MAX_ACTIVE` caps concurrent sessions.

## Restricted trial profile (v1.9.0)

Visitors now use a dedicated `demo` role. Administration, invitations, users/memberships/roles/teams,
extra workspaces, registration/password login and external connections/delivery are blocked by the
API, not just hidden in the web app. Existing owner-based demo sessions are restricted too. Normal
production owners retain their permissions when `DEMO_MODE` is disabled.

The demo uses the normal API/CRM images with `DEMO_MODE=true` and `DEMO_APP=crm`. The host-only
`scalyns.crm-demo.sid` cookie isolates it from other Scalyns installations. After upgrading, request
a new demo to enter using the new cookie. The worker must also receive `DEMO_MODE=true` so it runs
cleanup only. File uploads are limited to 5 MiB per file and 50 MiB per sandbox.

Update the compose file as well as the images, then run `docker compose pull && docker compose up -d`.

## Deploy

```bash
# On the VPS:
mkdir -p ~/scalyns/demo-crm && cd ~/scalyns/demo-crm
# copy docker-compose.yml and .env into this directory
docker compose pull
docker compose up -d
```

Required in `.env`:

- `POSTGRES_PASSWORD`, `CSRF_SECRET`, `SECRETS_ENCRYPTION_KEY` — strong random values.
- `INTERNAL_JOB_TOKEN` — random secret shared by api and worker.
- `TURNSTILE_SECRET` — Cloudflare Turnstile secret key matching the site widget sitekey
  (`0x4AAAAAACBtETYrmppk61_g`), the same secret used by the lead-gateway Worker.

> **Important:** `demo.scalyns.cloud` was previously served by the old manual demo stack
> (`deploy/clients/demo`, containers `scalyns_api_demo` etc.). Bring it down first so Traefik only has
> one router per host, and optionally remove its volumes for a clean database:
>
> ```bash
> # in the old stack directory:
> docker compose down          # keeps volumes
> docker compose down -v       # recommended: fresh demo database
> ```
>
> This stack reuses the same container names (`scalyns_postgres_demo`, `scalyns_api_demo`,
> `scalyns_crm_web_demo`) plus `scalyns_worker_demo`, so the replacement is a drop-in.

## Verify after deploy

```bash
curl -s https://demo.scalyns.cloud/api/health
curl -s -X POST https://demo.scalyns.cloud/api/demo/access \
  -H "content-type: application/json" \
  -d '{"email":"you@example.com","name":"You","turnstileToken":"<token>"}'
```

The second call needs a real Turnstile token; without `TURNSTILE_SECRET` configured the endpoint
returns `503 demo_not_configured` in production.

## Notes

- No SMTP configuration is needed: the demo never sends email.
- Google Calendar / Jobber / Meta integrations are disabled on purpose.
- Mock data is generated in USD by `seedDemoWorkspace` (`apps/api/src/modules/demo/demo.seed.ts`).
- Site side: `PUBLIC_DEMO_API_URL` in the astro project defaults to `https://demo.scalyns.cloud`.
