#!/usr/bin/env bash
# Delete local kitunga-*.dump.age files older than BACKUP_RETENTION_DAYS (default 14).
# Does not delete remote S3 objects; configure a bucket lifecycle separately.
set -euo pipefail
umask 077
case $- in *x*) printf 'Refusing to run with xtrace (secrets would leak)\n' >&2; exit 1 ;; esac
: "${BACKUP_DIR:?Set a private backup directory}"
retention_days="${BACKUP_RETENTION_DAYS:-14}"
[[ "$retention_days" =~ ^[1-9][0-9]*$ ]]
test -d "$BACKUP_DIR"
backup_dir=$(cd -- "$BACKUP_DIR" && pwd -P)
case "$backup_dir" in
  / | /root | /home | /var) printf 'Refusing to prune a system directory\n' >&2; exit 1 ;;
esac
deleted=0
kept=0
while IFS= read -r -d '' file; do
  rm -f -- "$file"
  deleted=$((deleted + 1))
done < <(find "$backup_dir" -maxdepth 1 -type f -name 'kitunga-*.dump.age' -mtime +"$retention_days" -print0)
while IFS= read -r -d '' file; do
  kept=$((kept + 1))
done < <(find "$backup_dir" -maxdepth 1 -type f -name 'kitunga-*.dump.age' -print0)
printf 'Local retention %s days: deleted %s, remaining %s\n' "$retention_days" "$deleted" "$kept"
