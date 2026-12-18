#!/usr/bin/env bash
# Host-side encrypted PostgreSQL dump. Nest does not read these variables.
# Required: BACKUP_DIR (private directory outside the repo), BACKUP_RECIPIENT (age public key).
set -euo pipefail
umask 077
case $- in *x*) printf 'Refusing to run with xtrace (secrets would leak)\n' >&2; exit 1 ;; esac
: "${BACKUP_DIR:?Set a private backup directory}"
: "${BACKUP_RECIPIENT:?Set age public recipient}"
command -v age >/dev/null
command -v docker >/dev/null
mkdir -p -- "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
tmp=$(mktemp "$BACKUP_DIR/.kitunga-$stamp.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
# Exclude PostGIS image schemas (tiger/topology): they already exist on postgis/postgis restore targets.
docker compose exec -T postgres sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-acl --exclude-schema=tiger --exclude-schema=tiger_data --exclude-schema=topology' | age -r "$BACKUP_RECIPIENT" -o "$tmp"
test -s "$tmp"
final="$BACKUP_DIR/kitunga-$stamp.dump.age"
ln -- "$tmp" "$final"
printf 'Encrypted backup created: %s\n' "$final"
