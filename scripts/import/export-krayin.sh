#!/usr/bin/env bash
set -euo pipefail

DB_CONTAINER=krayin_db_jsm
DB_NAME=krayin_jsm
DB_USER=root
DB_PASS=root_jsm_password
OUT_DIR=/root/scalyns/jsm/krayin-export

mkdir -p "$OUT_DIR"

echo ""
echo "=== Krayin Export ==="
echo "Database: $DB_NAME"
echo "Output:   $OUT_DIR"
echo ""

export_tables() {
  local TARGET=$1
  shift
  local TABLES=("$@")
  for TABLE in "${TABLES[@]}"; do
    echo "  -> $TABLE"
    docker exec -i "$DB_CONTAINER" mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" \
      --batch -e "SELECT * FROM $TABLE" 2>/dev/null \
      > "$OUT_DIR/$TABLE.tsv"
  done
}

export_tables "main" \
  leads \
  persons \
  organizations \
  lead_pipelines \
  lead_stages \
  lead_pipeline_stages \
  lead_sources \
  lead_types \
  lead_tags \
  tags \
  users

echo ""
echo "Done. Files in $OUT_DIR:"
ls -lh "$OUT_DIR"/*.tsv 2>/dev/null | awk '{print "  " $NF "  (" $5 ")"}'
echo ""
echo "Copy to local machine with:"
echo "  scp -r root@72.60.173.109:$OUT_DIR ./krayin-export"
