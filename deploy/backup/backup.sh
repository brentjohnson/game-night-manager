#!/bin/sh
# Nightly logical backup of the database. Restore with:
#   docker compose exec -T postgres pg_restore -U gnm -d gnm --clean --if-exists < gnm-<timestamp>.dump
set -eu
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

while true; do
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  file="/backups/gnm-${ts}.dump"
  if pg_dump --format=custom --file="${file}.partial"; then
    mv "${file}.partial" "${file}"
    echo "backup ok: ${file} ($(du -h "${file}" | cut -f1))"
  else
    rm -f "${file}.partial"
    echo "backup FAILED at ${ts}" >&2
  fi
  find /backups -name 'gnm-*.dump' -mtime "+${KEEP_DAYS}" -delete
  sleep 86400
done
