#!/usr/bin/env bash
# Upload one age-encrypted dump to a dedicated Contabo backup bucket.
# Distinct from S3_MEDIA_BUCKET / S3_KYC_BUCKET. Nest does not read these variables.
# Required: BACKUP_FILE, BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID,
# BACKUP_S3_SECRET_ACCESS_KEY, BACKUP_S3_REGION.
set -euo pipefail
umask 077
case $- in *x*) printf 'Refusing to run with xtrace (secrets would leak)\n' >&2; exit 1 ;; esac
: "${BACKUP_FILE:?Set encrypted .age backup path}"
: "${BACKUP_S3_ENDPOINT:?Set Contabo Object Storage HTTPS endpoint}"
: "${BACKUP_S3_BUCKET:?Set dedicated backup bucket}"
: "${BACKUP_S3_ACCESS_KEY_ID:?Set backup-only access key}"
: "${BACKUP_S3_SECRET_ACCESS_KEY:?Set backup-only secret}"
: "${BACKUP_S3_REGION:?Set Contabo signing region}"
command -v aws >/dev/null
test -f "$BACKUP_FILE"
test -s "$BACKUP_FILE"
[[ "$BACKUP_FILE" == *.age ]]
[[ "$BACKUP_S3_ENDPOINT" == https://* ]]
[[ "$BACKUP_S3_BUCKET" != */* ]]
if [[ -n "${S3_MEDIA_BUCKET:-}" && "$BACKUP_S3_BUCKET" == "$S3_MEDIA_BUCKET" ]]; then
  printf 'BACKUP_S3_BUCKET must be distinct from S3_MEDIA_BUCKET\n' >&2
  exit 1
fi
if [[ -n "${S3_KYC_BUCKET:-}" && "$BACKUP_S3_BUCKET" == "$S3_KYC_BUCKET" ]]; then
  printf 'BACKUP_S3_BUCKET must be distinct from S3_KYC_BUCKET\n' >&2
  exit 1
fi
key=$(basename -- "$BACKUP_FILE")
[[ "$key" == kitunga-*.dump.age ]]
cfg=$(mktemp)
trap 'rm -f -- "$cfg"' EXIT
cat >"$cfg" <<EOF
[default]
region = ${BACKUP_S3_REGION}
s3 =
  addressing_style = path
EOF
export AWS_CONFIG_FILE="$cfg"
export AWS_SHARED_CREDENTIALS_FILE=/dev/null
export AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="$BACKUP_S3_REGION"
export AWS_EC2_METADATA_DISABLED=true
export AWS_PAGER=""
export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED
unset AWS_SESSION_TOKEN AWS_PROFILE AWS_DEBUG AWS_ACCESS_KEY_ID_FILE
aws s3 cp "$BACKUP_FILE" "s3://${BACKUP_S3_BUCKET}/${key}" --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors --no-progress
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
printf 'Uploaded encrypted backup object %s\n' "$key"
