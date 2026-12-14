#!/bin/sh
set -eu
umask 077
trap 'exit 0' TERM INT
export PGPASSWORD="$(cat /keys/postgres)"
while true; do
  target="/backups/nodra-$(date -u +%F-%H%M%S)-$(mktemp -u XXXXXX).dump"
  pg_dump -h db -U postgres -d nodra_plan_designer -Fc -f "$target.tmp"
  pg_restore --list "$target.tmp" >/dev/null
  mv "$target.tmp" "$target"
  echo "Verified backup: $target"
  if [ "${1:-}" = "--once" ]; then exit 0; fi
  find /backups -name 'nodra-*.dump' -mtime +7 -delete
  sleep 86400 &
  wait $!
done
