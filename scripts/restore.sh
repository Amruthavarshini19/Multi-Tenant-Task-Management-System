#!/bin/sh
# Restores a backup made by backup.sh into the running Postgres container.
#   ./scripts/restore.sh backups/taskmanager-20261218-020000.dump
# WARNING: replaces the current contents of the database.
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <backup.dump>"; exit 1; }
[ -f "$1" ] || { echo "no such file: $1"; exit 1; }
printf "This will REPLACE the current database with %s. Type 'restore' to continue: " "$1"
read -r answer
[ "$answer" = "restore" ] || { echo "cancelled"; exit 1; }

docker compose stop backend
docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$1"
docker compose start backend
echo "Restored $1"
