#!/bin/sh
set -eu
umask 077
project=/workspace/Nodra/Nodra_Plan_Designer
if [ -n "$(ls -A "$project" 2>/dev/null)" ] || [ -n "$(ls -A /keys)" ]; then
  echo "Existing installation detected. Use start, not install." >&2
  exit 1
fi
for key in postgres app camera; do
  openssl rand -hex 32 > "/keys/$key"
done
chown 70:70 /keys/postgres /backups
chown node:node /keys/app /keys/camera
if [ -s /input.pub ]; then
  ssh-keygen -l -f /input.pub >/dev/null
  cp /input.pub /keys/authorized_keys
  ssh-keygen -q -t ed25519 -N '' -f /keys/ssh_host_ed25519_key
fi
umask 022
mkdir -p "$project/04-maps/Plans"
cd /src
cp -R dist server 05-container-management "$project/"
mkdir -p "$project/02-tools"
cp 02-tools/*.cjs "$project/02-tools/"
cp 04-maps/Plans/backup.json "$project/04-maps/Plans/"
cp docker-start.sh compose.yaml package*.json "$project/"
cd "$project"
sed -i 's/\r$//' docker-start.sh server/*.sh 05-container-management/*.sh
chown -R d.shamiri:d.shamiri /workspace/Nodra
runuser -u d.shamiri -- npm ci --omit=dev --no-audit --no-fund
touch /workspace/.ready
