#!/usr/bin/env bash
# Isolated restore of an age-encrypted pg_dump. Never writes to production.
# Required: BACKUP_FILE, BACKUP_IDENTITY_FILE, RESTORE_CONFIRM=ISOLATED_RESTORE_ONLY.
set -euo pipefail
umask 077
case $- in *x*) printf 'Refusing to run with xtrace (secrets would leak)\n' >&2; exit 1 ;; esac
: "${RESTORE_CONFIRM:?Confirm isolated restore}"
[[ "$RESTORE_CONFIRM" == ISOLATED_RESTORE_ONLY ]]
: "${BACKUP_FILE:?Set encrypted backup path}"
: "${BACKUP_IDENTITY_FILE:?Set age identity path}"
command -v age >/dev/null
command -v docker >/dev/null
command -v openssl >/dev/null
test -f "$BACKUP_FILE"
test -s "$BACKUP_FILE"
test -f "$BACKUP_IDENTITY_FILE"
name="kitunga-restore-$(date +%s)-$$"
secret=$(openssl rand -hex 32)
trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true' EXIT
POSTGRES_PASSWORD="$secret" docker run -d --name "$name" --network none -e POSTGRES_PASSWORD -e POSTGRES_DB=restore postgis/postgis:16-3.4 >/dev/null
unset secret
for ((i=0;i<60;i++)); do
  if docker exec "$name" pg_isready -U postgres -d restore >/dev/null 2>&1; then break; fi
  sleep 2
done
docker exec "$name" pg_isready -U postgres -d restore >/dev/null
# --clean --if-exists tolerates objects the PostGIS image already created (extensions/schemas).
age -d -i "$BACKUP_IDENTITY_FILE" "$BACKUP_FILE" | docker exec -i "$name" pg_restore -U postgres -d restore --exit-on-error --single-transaction --no-owner --no-acl --clean --if-exists
docker exec "$name" psql -U postgres -d restore -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM public._prisma_migrations;' -c 'SELECT PostGIS_Version();'
printf 'Isolated restore completed. Verify business-level integrity separately.\n'
