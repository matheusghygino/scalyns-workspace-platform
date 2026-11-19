#!/bin/sh
set -eu

# JSON serialization also escapes quotes/newlines in public URLs. Never export
# the complete environment: the browser receives only these four allowlisted keys.
{
  printf 'window.__SCALYNS_CONFIG__ = '
  jq -cn 'env | {
    apiUrl: .SCALYNS_API_URL,
    platformUrl: .SCALYNS_PLATFORM_URL,
    crmUrl: .SCALYNS_CRM_URL,
    erpUrl: .SCALYNS_ERP_URL
  } | with_entries(select(.value != null))'
  printf ';\n'
} > /usr/share/nginx/html/runtime-config.js
