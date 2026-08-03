#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUTPUT="$ROOT/build/linux-release"
PACKAGE="$OUTPUT/package"
ARCHIVE="$OUTPUT/starshot-linux-x86_64.tar.gz"

rm -rf "$OUTPUT"
mkdir -p "$PACKAGE/build"

cargo build --locked --release --bin starshot
worker-build --release

cp -R -P \
  "$ROOT/bin" \
  "$ROOT/scripts" \
  "$ROOT/src" \
  "$ROOT/node_modules" \
  "$PACKAGE/"
cp \
  "$ROOT/.env.schema" \
  "$ROOT/Cargo.lock" \
  "$ROOT/Cargo.toml" \
  "$ROOT/LICENSE" \
  "$ROOT/README.md" \
  "$ROOT/package.json" \
  "$ROOT/wrangler.toml" \
  "$PACKAGE/"
cp "$ROOT/build/index.js" "$PACKAGE/build/index.js"
cp "$ROOT/target/release/starshot" "$PACKAGE/bin/starshot-native"
touch "$PACKAGE/starshot-prebuilt-worker.marker"

tar -C "$PACKAGE" -czf "$ARCHIVE" .
echo "$ARCHIVE"
sha256sum "$ARCHIVE"
