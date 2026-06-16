$ErrorActionPreference = "Stop"

$backupRoot = "D:\临时备份"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$edgeUserData = Join-Path $env:LOCALAPPDATA "Microsoft\Edge\User Data"

if (-not (Test-Path -LiteralPath $edgeUserData)) {
  throw "未找到 Edge 用户数据目录：$edgeUserData"
}

New-Item -ItemType Directory -Force -Path $backupRoot | Out-Null

$bookmarkFiles = Get-ChildItem -LiteralPath $edgeUserData -Recurse -File -Filter "Bookmarks" -ErrorAction SilentlyContinue

foreach ($file in $bookmarkFiles) {
  $profileName = Split-Path -Leaf (Split-Path -Parent $file.FullName)
  $targetName = "EdgeBookmarks-$profileName-$timestamp.json"
  $targetPath = Join-Path $backupRoot $targetName
  Copy-Item -LiteralPath $file.FullName -Destination $targetPath -Force
  Write-Host "已备份：$targetPath"
}

if (-not $bookmarkFiles) {
  Write-Host "没有找到 Bookmarks 文件。"
}
