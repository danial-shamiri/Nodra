#!/bin/sh
set -eu
mkdir -p /run/sshd
if [ -n "${PLAN_EXPORT_DIR:-}" ]; then
  install -d -m 700 -o node -g node "$PLAN_EXPORT_DIR"
fi
if [ -s /keys/ssh-account ]; then
  chpasswd -e < /keys/ssh-account
  /usr/sbin/sshd -h /keys/ssh_host_ed25519_key -h /keys/ssh_host_rsa_key -h /keys/ssh_host_ecdsa_key -o PermitRootLogin=no -o PasswordAuthentication=yes -o AllowUsers=d.shamiri
elif [ -s /keys/authorized_keys ]; then
  install -d -m 700 -o d.shamiri -g d.shamiri /home/d.shamiri/.ssh
  install -m 600 -o d.shamiri -g d.shamiri /keys/authorized_keys /home/d.shamiri/.ssh/authorized_keys
  /usr/sbin/sshd -h /keys/ssh_host_ed25519_key -o PermitRootLogin=no -o PasswordAuthentication=no -o AllowUsers=d.shamiri
fi
exec runuser -u node -- node 02-tools/serve.cjs
