#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
OUTPUT="$ROOT/build/homebrew-release"
PACKAGE="$OUTPUT/package"
ARCHIVE="$OUTPUT/starshot-macos.zip"

rm -rf "$OUTPUT"
mkdir -p "$PACKAGE"

cargo build --locked --release --bin starshot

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
cp "$ROOT/target/release/starshot" "$PACKAGE/bin/starshot-native"

find "$PACKAGE" -name '.DS_Store' -delete
(cd "$PACKAGE" && /usr/bin/zip -qry "$ARCHIVE" . -y)

SHA256="$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')"
URL="https://github.com/rockstarsunlimited/starshot/releases/download/v${VERSION}/starshot-macos.zip"
sed \
  -e "s|@VERSION@|$VERSION|g" \
  -e "s|@URL@|$URL|g" \
  -e "s|@SHA256@|$SHA256|g" \
  "$ROOT/packaging/homebrew/starshot.rb.in" > "$OUTPUT/starshot.rb"

brew style "$OUTPUT/starshot.rb"
echo "$ARCHIVE"
echo "$SHA256"
