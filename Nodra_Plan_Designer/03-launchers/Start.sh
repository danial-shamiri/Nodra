#!/bin/sh
set -eu
cd -P -- "$(dirname -- "$0")/.."
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac
runtime="./02-tools/runtime/linux-$arch/node"
[ -x "$runtime" ] || chmod +x "$runtime"
exec "$runtime" ./02-tools/serve.cjs --open
