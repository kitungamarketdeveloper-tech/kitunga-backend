#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Set a private backup directory}"
: "${BACKUP_RECIPIENT:?Set age public recipient}"
command -v age >/dev/null
mkdir -p -- "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
tmp=$(mktemp "$BACKUP_DIR/.kitunga-$stamp.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
docker compose exec -T postgres sh -ec 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-acl' | age -r "$BACKUP_RECIPIENT" -o "$tmp"
test -s "$tmp"
final="$BACKUP_DIR/kitunga-$stamp.dump.age"
ln -- "$tmp" "$final"
printf 'Encrypted backup created: %s\n' "$final"
