#!/usr/bin/env sh
# Upgrades the CRM web image on every VPS stack so production and the demo stay on the same build.
#
# Usage (on the VPS, from any directory):
#   sh upgrade-crm-web.sh v1.1.1
#
# Optionally restrict the stacks (space-separated directories):
#   SCALYNS_DIRS="$HOME/scalyns/web-demo-crm $HOME/scalyns/jsm-crm" sh upgrade-crm-web.sh v1.1.1
#
# The script:
#   1. finds every directory under $HOME/scalyns with a compose file using scalyns-crm-web;
#   2. rewrites the pinned tag in those compose files;
#   3. updates SCALYNS_CRM_WEB_IMAGE in .env when that override is used;
#   4. pulls the new image, recreates containers and prints next verification steps.

set -eu

TAG="${1:-}"
if [ -z "$TAG" ]; then
  echo "usage: sh upgrade-crm-web.sh <tag>   (example: v1.1.1)" >&2
  exit 1
fi

IMAGE="matheushygino/scalyns-crm-web:${TAG}"

if [ -n "${SCALYNS_DIRS:-}" ]; then
  DIRS="$SCALYNS_DIRS"
else
  DIRS="$(find "$HOME/scalyns" -maxdepth 4 -name 'docker-compose*.yml' -exec grep -l 'scalyns-crm-web' {} \; 2>/dev/null | xargs -r -n1 dirname | sort -u)"
fi

if [ -z "$DIRS" ]; then
  echo "No stacks found under $HOME/scalyns. Set SCALYNS_DIRS explicitly." >&2
  exit 1
fi

for dir in $DIRS; do
  if [ ! -f "$dir/docker-compose.yml" ] && [ -z "$(ls "$dir"/docker-compose*.yml 2>/dev/null)" ]; then
    echo "skip: $dir (no compose file)"
    continue
  fi

  echo "== $dir =="
  cd "$dir"

  for file in docker-compose*.yml; do
    sed -i -E "s#(matheushygino/scalyns-crm-web:)[A-Za-z0-9._-]+#\1${TAG}#g" "$file"
  done

  if [ -f .env ] && grep -q '^SCALYNS_CRM_WEB_IMAGE=' .env; then
    sed -i -E "s#^SCALYNS_CRM_WEB_IMAGE=.*#SCALYNS_CRM_WEB_IMAGE=${IMAGE}#" .env
    echo "updated SCALYNS_CRM_WEB_IMAGE in .env"
  fi

  docker compose pull
  docker compose up -d
done

echo
echo "Done: every stack found now references ${IMAGE}."
echo "Verify each domain (hard refresh the browser afterwards):"
echo "  curl -s https://<domain>/ | grep -o 'assets/index-[^\"]*'"
echo "For v1.1.1 the expected served bundle is index-4BGHg2bU.js."
