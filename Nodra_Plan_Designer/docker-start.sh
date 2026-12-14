#!/bin/sh
set -eu

account=${NODRA_SSH_USER:?Set NODRA_SSH_USER}
case "$account" in
    root|node|'') exit 1 ;;
esac
if ! id "$account" >/dev/null 2>&1; then
    useradd --badname -m -s /bin/bash -G sudo "$account"
fi
password=$(cat /run/secrets/ssh_password)
test -n "$password"
printf '%s:%s\n' "$account" "$password" | chpasswd
unset password

chown "$account" /workspace
repo=/workspace/Nodra
if [ ! -d "$repo/.git" ]; then
    runuser -u "$account" -- git clone --single-branch --filter=blob:none --sparse https://github.com/danial-shamiri/Nodra.git "$repo"
fi
runuser -u "$account" -- git -C "$repo" sparse-checkout set Nodra_Plan_Designer

mkdir -p /run/sshd /workspace/ssh
chmod 700 /workspace/ssh
if [ ! -f /workspace/ssh/host_ed25519 ]; then
    ssh-keygen -q -t ed25519 -N '' -f /workspace/ssh/host_ed25519
fi
/usr/sbin/sshd -h /workspace/ssh/host_ed25519 -o PermitRootLogin=no -o PasswordAuthentication=yes -o "AllowUsers=$account"
exec runuser -u node -- node "$repo/Nodra_Plan_Designer/02-tools/serve.cjs"
