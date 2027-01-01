#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if [[ "$(id -u)" = 0 ]]; then
  echo "Jalankan MyTwin dengan akun pengguna biasa." >&2
  exit 1
fi
if ! node -e 'process.exit(require("node:sqlite").DatabaseSync ? 0 : 1)' >/dev/null 2>&1; then
  echo "Pasang Node.js 24 dengan node:sqlite." >&2
  exit 1
fi
if [[ ! -x target/release/mytwin || ! -d desktop/whatsapp/node_modules/web-push ]]; then
  echo "Worker atau dependensi belum tersedia. Ikuti README untuk instalasi dari sumber." >&2
  exit 1
fi
exec node desktop/whatsapp/web.js
