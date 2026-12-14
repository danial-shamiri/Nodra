#!/bin/sh
set -eu
mkdir -p /run/sshd
chpasswd -e < /keys/ssh-account
/usr/sbin/sshd -h /keys/ssh_host_ed25519_key -h /keys/ssh_host_rsa_key -h /keys/ssh_host_ecdsa_key -o PermitRootLogin=no -o PasswordAuthentication=yes -o AllowUsers=d.shamiri
exec runuser -u node -- node 02-tools/serve.cjs
