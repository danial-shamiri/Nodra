#!/bin/sh
set -eu
umask 077
export PGPASSWORD="$(cat /keys/postgres)"
while true; do
  target="/backups/nodra-$(date -u +%F-%H%M%S).dump"
  pg_dump -h db -U postgres -d nodra_plan_designer -Fc -f "$target.tmp"
  pg_restore --list "$target.tmp" >/dev/null
  mv "$target.tmp" "$target"
  find /backups -name 'nodra-*.dump' -mtime +7 -delete
  sleep 86400
done
