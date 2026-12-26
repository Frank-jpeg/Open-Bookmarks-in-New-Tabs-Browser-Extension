#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(jq -r '.version' "$ROOT_DIR/manifest.json")"
OUTPUT="${1:-$ROOT_DIR/dist/open-bookmarks-new-tabs-$VERSION-direct-install.zip}"

mkdir -p "$(dirname "$OUTPUT")"
rm -f "$OUTPUT"

(
  cd "$ROOT_DIR"
  zip -r "$OUTPUT" . \
    -x '.git/*' \
    -x '_metadata/*' \
    -x 'dist/*' \
    -x 'scripts/*' \
    -x 'tests/*' \
    -x '.gitignore' \
    -x '*.crx' \
    -x '*.pem' \
    -x '*.log' \
    -x '.DS_Store' \
    -x '*/.DS_Store' \
    -x '._*' \
    -x '*/._*'
)

unzip -t "$OUTPUT"
echo "$OUTPUT"
