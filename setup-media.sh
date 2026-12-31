#!/usr/bin/env bash
# Optional one-time installation. Uses a private build directory and no sudo.
set -euo pipefail
dest="$HOME/.local/share/mytwin"
mkdir -p "$dest"
build="$(mktemp -d)"
trap 'rm -rf -- "$build"' EXIT
cd "$build"
for tool in curl ffmpeg ffprobe ollama spd-say; do
  if ! command -v "$tool" >/dev/null; then
    echo "Pasang $tool terlebih dahulu." >&2
    exit 1
  fi
done
if [[ ! -x "$dest/whisper-cli" ]]; then
  curl -fsSL --retry 3 https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.8.2 -o source.tar.gz
  tar xzf source.tar.gz
  if ! command -v cmake >/dev/null; then
    python3 -m venv env
    env/bin/pip install cmake
    export PATH="$build/env/bin:$PATH"
  fi
  cmake -S whisper.cpp-1.8.2 -B out -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DGGML_NATIVE=OFF
  cmake --build out -j 2 --config Release --target whisper-cli
  install -m 755 out/bin/whisper-cli "$dest/whisper-cli"
fi
if [[ ! -f "$dest/ggml-tiny.bin" ]]; then
  curl -fsSL --retry 3 https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin -o ggml-tiny.bin
  echo 'bd577a113a864445d4c299885e0cb97d4ba92b5f  ggml-tiny.bin' | sha1sum -c -
  install -m 644 ggml-tiny.bin "$dest/ggml-tiny.bin"
fi
ollama show moondream >/dev/null 2>&1 || ollama pull moondream
echo "Whisper dan Moondream tersedia."
