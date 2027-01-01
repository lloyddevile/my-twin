#!/usr/bin/env python3
"""Package the committed server, never the active checkout's settings or sessions."""
from pathlib import Path
import platform
import subprocess
import sys
import tarfile
import tempfile

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "MyTwin-server.tar.gz"
if platform.system() != "Linux" or platform.machine() != "x86_64":
    raise SystemExit("Bangun paket ini di Linux x86-64.")

with tempfile.TemporaryDirectory(prefix="mytwin-build-") as work:
    files = Path(work)
    src = files / "MyTwin"
    src.mkdir()
    archive = files / "source.tar"
    paths = ["Cargo.toml", "Cargo.lock", "src", "docs", "deploy", "desktop/ui", "README.md",
             "android/README.md", "setup-media.sh", "desktop/whatsapp/package.json",
             "desktop/whatsapp/package-lock.json"]
    modules = ["assistant", "inbox", "journal", "knowledge", "media", "memory", "password",
               "personality", "policy", "providers", "push", "server", "web", "model-smoke"]
    paths.extend("desktop/whatsapp/" + module + ".js" for module in modules)
    subprocess.run(["git", "archive", "--format=tar", "-o", archive, "HEAD", "--", *paths],
                   cwd=root, check=True)
    subprocess.run(["tar", "-xf", archive, "-C", src], check=True)
    subprocess.run(["cargo", "build", "--locked", "--release", "--target-dir", files / "compiled"],
                   cwd=src, check=True)
    binary = src / "target/release/mytwin"
    binary.parent.mkdir(parents=True)
    subprocess.run(["install", "-m", "755", files / "compiled/release/mytwin", binary], check=True)
    subprocess.run(["npm", "ci", "--ignore-scripts", "--omit=dev", "--no-fund", "--no-audit",
                    "--prefer-offline"], cwd=src / "desktop/whatsapp", check=True)
    (src / "VERSI.txt").write_bytes(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root))
    with tarfile.open(target, "x:gz", compresslevel=5) as output:
        output.add(src, arcname="MyTwin")
print(target)
