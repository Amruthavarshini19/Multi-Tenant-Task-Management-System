#!/bin/sh
# Runs inside the "backup" container: dumps Postgres every BACKUP_INTERVAL_HOURS
# into /backups and deletes dumps older than BACKUP_KEEP_DAYS.
set -eu
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
mkdir -p /backups

while true; do
  stamp="$(date -u +%Y%m%d-%H%M%S)"
  file="/backups/${PGDATABASE}-${stamp}.dump"
  echo "[backup] $(date -u) writing ${file}"
  if pg_dump --format=custom --no-owner --file="${file}.partial"; then
    mv "${file}.partial" "${file}"
    echo "[backup] done ($(du -h "${file}" | cut -f1))"
  else
    rm -f "${file}.partial"
    echo "[backup] FAILED" >&2
  fi
  find /backups -name "${PGDATABASE}-*.dump" -mtime +"${KEEP_DAYS}" -print -delete | sed 's/^/[backup] removed old /'
  sleep "$((INTERVAL_HOURS * 3600))"
done
