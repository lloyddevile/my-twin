#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OLLAMA_PID=""

cleanup() {
  if [[ -n "$OLLAMA_PID" ]] && kill -0 "$OLLAMA_PID" 2>/dev/null; then
    kill "$OLLAMA_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Perintah '$1' tidak ditemukan. $2" >&2
    exit 1
  fi
}

require_command curl "Pasang curl."
require_command ollama "Pasang Ollama terlebih dahulu."
require_command node "Pasang Node.js 22.13 atau lebih baru."
require_command npm "Pasang npm."
require_command cargo "Pasang Rust melalui rustup."
if ! node -e 'process.exit(require("node:sqlite").DatabaseSync ? 0 : 1)'; then
  echo "MyTwin memerlukan Node.js 22.13 atau lebih baru." >&2
  exit 1
fi

if ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "Memulai Ollama..."
  ollama serve >/tmp/mytwin-ollama.log 2>&1 &
  OLLAMA_PID=$!
fi

echo "Memeriksa layanan Ollama..."
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

if ! curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "Ollama tidak merespons. Lihat log: /tmp/mytwin-ollama.log" >&2
  exit 1
fi

if ! ollama list 2>/dev/null | awk 'NR > 1 {print $1}' | grep -Fxq "qwen2.5:1.5b"; then
  echo "Mengunduh model qwen2.5:1.5b..."
  ollama pull qwen2.5:1.5b
fi

WHATSAPP_DIR="$ROOT/desktop/whatsapp"
if [[ ! -d "$WHATSAPP_DIR/node_modules/@whiskeysockets/baileys" || ! -d "$WHATSAPP_DIR/node_modules/qrcode" || ! -d "$WHATSAPP_DIR/node_modules/luxon" || ! -d "$WHATSAPP_DIR/node_modules/web-push" ]]; then
  echo "Memasang dependensi WhatsApp..."
  (cd "$WHATSAPP_DIR" && npm ci --ignore-scripts)
fi

if ! pkg-config --exists gtk+-3.0 webkit2gtk-4.1 2>/dev/null; then
  echo "Dependensi desktop belum lengkap." >&2
  echo "Pasang dengan:" >&2
  echo "sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libgtk-3-dev" >&2
  exit 1
fi

echo "Menjalankan MyTwin..."
cd "$ROOT"
cargo run -j 2 --manifest-path desktop/Cargo.toml
