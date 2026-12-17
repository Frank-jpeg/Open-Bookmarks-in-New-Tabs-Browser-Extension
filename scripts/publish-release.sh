#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(jq -r '.version' "$ROOT_DIR/manifest.json")"
TAG="v$VERSION"
REPO="Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension"
ZIP="$ROOT_DIR/dist/open-bookmarks-new-tabs-$VERSION-direct-install.zip"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

"$ROOT_DIR/scripts/build-direct-install-zip.sh" >/dev/null

# 固定文件名：README 下载按钮指向 releases/latest/download/open-bookmarks-new-tabs-direct-install.zip
FIXED="$TMP_DIR/open-bookmarks-new-tabs-direct-install.zip"
cp "$ZIP" "$FIXED"

gh release create "$TAG" "$ZIP" "$FIXED" \
  -R "$REPO" \
  --title "$TAG" \
  --notes "1. 下载下方任意一个 zip 附件（内容相同）。2. 打开 edge://extensions/ 或 chrome://extensions/，开启开发人员模式。3. 把 zip 直接拖进扩展页。4. 打开扩展选项页，点启用。不要点仓库页的 Code → Download ZIP（那是源码包）。"

echo "Released $TAG: https://github.com/$REPO/releases/tag/$TAG"
