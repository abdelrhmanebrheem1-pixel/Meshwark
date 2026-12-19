#!/bin/sh
set -eu
MODE="${1:-local}"
if [ "$MODE" = "remote" ]; then TARGET="--remote"; else TARGET="--local"; fi
for FILE in db/schema.sql db/002_schema.sql db/003_schema.sql db/004_schema.sql db/005_schema.sql db/006_schema.sql db/007_schema.sql db/008_poultry_market.sql; do
  echo "Applying $FILE ($MODE)"
  npx wrangler d1 execute meshwark "$TARGET" --file="$FILE"
done
