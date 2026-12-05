#!/usr/bin/env bash
# =============================================================================
# backup.sh — Manual on-demand backup to S3-compatible storage
# Usage: ./scripts/backup.sh [--upload]
# =============================================================================
set -euo pipefail

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="${BACKUP_DIR:-/tmp/backups}"
BACKUP_FILE="${BACKUP_DIR}/workforce_${TIMESTAMP}.sql.gz"

: "${POSTGRES_HOST:?POSTGRES_HOST required}"
: "${POSTGRES_USER:?POSTGRES_USER required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD required}"
: "${POSTGRES_DB:?POSTGRES_DB required}"

mkdir -p "$BACKUP_DIR"

echo "[backup] Starting dump of ${POSTGRES_DB} at ${TIMESTAMP}"

PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
    -h "$POSTGRES_HOST" \
    -U "$POSTGRES_USER" \
    -d "$POSTGRES_DB" \
    --schema=public \
    --no-owner \
    --no-acl \
    --blobs \
    --compress=6 \
    --format=custom \
    | gzip -6 > "$BACKUP_FILE"

SIZE=$(du -sh "$BACKUP_FILE" | cut -f1)
echo "[backup] Dump complete: $BACKUP_FILE ($SIZE)"

if [[ "${1:-}" == "--upload" ]]; then
    : "${S3_BUCKET:?S3_BUCKET required for upload}"
    : "${S3_ACCESS_KEY:?S3_ACCESS_KEY required for upload}"
    : "${S3_SECRET_KEY:?S3_SECRET_KEY required for upload}"

    S3_KEY="backups/postgres/$(basename "$BACKUP_FILE")"

    AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY" \
    AWS_SECRET_ACCESS_KEY="$S3_SECRET_KEY" \
    aws s3 cp "$BACKUP_FILE" "s3://${S3_BUCKET}/${S3_KEY}" \
        ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} \
        --region "${S3_REGION:-auto}" \
        --storage-class STANDARD_IA

    echo "[backup] Uploaded to s3://${S3_BUCKET}/${S3_KEY}"
    rm -f "$BACKUP_FILE"
fi

echo "[backup] Done."
