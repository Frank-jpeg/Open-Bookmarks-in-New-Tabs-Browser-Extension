# 新标签页打开书签

这是一个本地版 Chrome/Edge MV3 扩展，用来让原生收藏夹左键在新标签打开。

## 设计

- 不使用外部中转站。
- 不注入内容脚本。
- 不做统计上报。
- 启用时只改写可处理的 `http/https` 收藏夹。
- 停用时恢复本扩展改写过的收藏夹。
- 特殊协议、带用户名或密码的网址会跳过。
- 提供旧扩展 `newtab@` / `bookmarks-evz.pages.dev` 残留修复。

## 原理

浏览器没有“收藏夹左键点击事件”。本扩展启用后会把可处理收藏夹改写成：

```text
https://mario@example.com/
```

点击收藏夹时，`declarativeNetRequest` 捕获 `mario@` 导航并重定向为一个假下载。后台脚本捕获下载事件后立即取消下载，再用 `chrome.tabs.create` 打开原网址。

默认前缀是 `mario`。旧版本留下的 `obntlocal@` 会在重新接管时迁移为 `mario@`。

## 安装

1. 打开 `edge://extensions/` 或 `chrome://extensions/`。
2. 打开“开发人员模式”。
3. 选择“加载解压缩的扩展”。
4. 选择本文件夹。
5. 打开扩展选项页，点“启用”。

## 卸载前

先打开扩展选项页，点“停用并恢复”。确认“已接管”为 `0` 后再卸载。

## 可选备份

运行 `backup-edge-bookmarks.ps1` 可以把 Edge 各配置档的原始 `Bookmarks` 文件复制到 `D:\临时备份`。

## GitHub 更新

选项页可以从 `version.json` 检查 GitHub 上的版本，并下载仓库 zip。

下载后解压覆盖本地扩展文件夹，再到 `edge://extensions/` 点本扩展的刷新按钮。

## UI 资产

图标源文件为 `icon-source.svg`，扩展使用 `icon-16.png`、`icon-32.png`、`icon-48.png`、`icon-128.png`。
