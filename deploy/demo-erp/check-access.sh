#!/bin/sh
# Read-only diagnostics. Does not print secrets, change configuration or create demos.
set -u
erp_api="${1:-scalyns_api_erp_demo}"
crm_api="${2:-scalyns_api_demo}"

secret_fingerprint() {
  docker exec "$1" node -e 'const s=(process.env.TURNSTILE_SECRET||"").trim(); console.log(s ? require("node:crypto").createHash("sha256").update(s).digest("hex") : "missing")'
}

printf '\nERP API image:\n'
docker inspect --format '{{.Config.Image}}' "$erp_api" || exit 1
docker exec "$erp_api" node -e 'let origin="invalid-url";try{origin=new URL(process.env.PUBLIC_APP_URL||"").origin}catch{};console.log(JSON.stringify({demoMode:process.env.DEMO_MODE, demoApp:process.env.DEMO_APP||"crm", publicOrigin:origin, turnstileConfigured:Boolean((process.env.TURNSTILE_SECRET||"").trim())},null,2))' || exit 1

erp_key="$(secret_fingerprint "$erp_api")" || exit 1
crm_key="$(secret_fingerprint "$crm_api")" || exit 1
if [ "$erp_key" = missing ] || [ "$crm_key" = missing ]; then
  printf '\nTURNSTILE_SECRET: absent in one or both API containers.\n'
elif [ "$erp_key" = "$crm_key" ]; then
  printf '\nTURNSTILE_SECRET: ERP and CRM use the same value (secret not displayed).\n'
else
  printf '\nTURNSTILE_SECRET: ERP and CRM use DIFFERENT values (secrets not displayed).\n'
  printf 'Set the ERP API secret to the secret of the SAME Cloudflare widget used by the CRM form, then recreate the ERP API container.\n'
fi
unset erp_key crm_key

printf '\nERP HTTPS and public demo configuration:\n'
if curl --fail --silent --show-error --connect-timeout 5 --max-time 15 https://erp-demo.scalyns.cloud/api/demo/config; then
  printf '\nHTTPS request succeeded with certificate verification enabled.\n'
else
  printf '\nHTTPS/config check failed. Check the certificate for erp-demo.scalyns.cloud and the Traefik ACME logs (resolver mytlschallenge).\n'
fi
printf '\nAfter an access failure, inspect the ERP API logs for: Demo Turnstile verification failed\n'
printf 'API v1.9.1+ records reason/errorCodes/requestId without tokens, visitor details or secrets.\n'
