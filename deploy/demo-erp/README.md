# Scalyns ERP demo — erp-demo.scalyns.cloud

Self-service, isolated ERP sandbox on the same VPS/Traefik as the CRM demo. Repository folder:
`deploy/demo-erp`; suggested VPS folder: `~/scalyns/demo-erp/`.

## Visitor experience

1. `/erp` or `/en/erp` on scalyns.com captures the lead, then calls
   `https://erp-demo.scalyns.cloud/api/demo/access` with a fresh Turnstile token and `locale`.
2. The returned single-use URL is valid for 15 minutes. Redemption creates a private sample company
   and starts the 60-minute session. Portuguese uses BRL; English uses USD.
3. The ERP displays a countdown. Expired/ended sessions return to the product-specific demo request.
4. The worker deletes expired company data, temporary users/sessions and unused tokens.

The seed includes customers, vendors, products/services, inventory history, quotes, orders,
invoices/receipts and expenses across current/previous periods. Payments are bookkeeping examples,
not real transfers or fiscal documents.

## Limits enforced by the API

- Dedicated `demo` role, never owner/admin; administration and ERP settings are unavailable.
- No invitations, member/role/team management, account registration/password login, extra workspaces
  or switching outside the assigned sandbox.
- Only ERP endpoints and the necessary session/workspace endpoints are available.
- No external connections or message delivery. The worker runs cleanup only.
- Capacity is checked atomically on entry (20 active sessions by default).
- Unique host-only cookie `scalyns.erp-demo.sid`, separate from production and CRM.
- Normal images are used; `DEMO_MODE=true` and `DEMO_APP=erp` activate the restrictions.

## Deploy

1. Create DNS **CNAME `erp-demo` → `server.scalyns.cloud`** in the `scalyns.cloud` zone.
2. Copy `docker-compose.yml` and `.env.example` to `~/scalyns/demo-erp/` on the existing VPS.
3. Copy `.env.example` to `.env`. Replace the database, CSRF, encryption and worker placeholders with
   independently generated secrets (for example `openssl rand -hex 32`). Use the same Turnstile
   secret matching the marketing site's widget; do not put it in the Astro public variables.
4. In that folder:

```bash
docker compose config --quiet
docker compose pull
docker compose up -d
docker compose ps
curl -fsS https://erp-demo.scalyns.cloud/api/health
curl -fsS https://erp-demo.scalyns.cloud/api/demo/config
```

The existing external `edge` network, HTTPS entrypoint `websecure` and certificate resolver
`mytlschallenge` are reused. Database, containers, routers and volume names are ERP-demo specific.
No initial owner needs creating. Migrations and permission seeds run on API startup.

The config response must identify `enabled: true`, `appKey: erp`. Opening the domain directly must
show the demo-request screen. Test the real form after the site is published.

## Marketing site

Project: `C:\Users\Matheus\Documents\dev\astro\scalyns`.

```dotenv
PUBLIC_DEMO_API_URL=https://demo.scalyns.cloud
PUBLIC_ERP_DEMO_API_URL=https://erp-demo.scalyns.cloud
```

These are public origins resolved at build time; defaults already use these values. Deploy the
ERP stack, then build/publish the Astro site (`npm ci && npm run build`). Both PT/EN product pages,
navigation, home showcase and sitemap include the ERP.

## Checks

For `captcha_failed`, secret-key comparison and HTTPS diagnostics, see
[`demo-access-troubleshooting.md`](../../docs/deploy/demo-access-troubleshooting.md) and run
`sh check-access.sh` on the VPS. The script is read-only and never prints secrets.

`pnpm test:demo` provisions both products against disposable PostgreSQL and checks financial seed
reconciliation, one-time links, capacity, restrictions (including legacy owner demos), expiry and
complete cleanup. Optional browser coverage is documented in `docs/releases/v1.9.0.md`.
