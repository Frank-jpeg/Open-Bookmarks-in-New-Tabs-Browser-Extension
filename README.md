# 新标签页打开书签

[![一键下载安装包](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD-%E6%9C%80%E6%96%B0%E5%AE%89%E8%A3%85%E5%8C%85-2ea44f?style=for-the-badge)](https://github.com/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension/releases/latest/download/open-bookmarks-new-tabs-direct-install.zip)
[![版本](https://img.shields.io/github/v/release/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension?style=for-the-badge)](https://github.com/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension/releases/latest)

这是一个本地版 Chrome/Edge MV3 扩展，用来让原生收藏夹左键在新标签打开。

> **想直接用？** 点上面「下载安装包」拿到 zip，打开 `edge://extensions/`（或 `chrome://extensions/`）→ 打开「开发人员模式」→ 把 zip 直接拖进去。
> **不要点 Code → Download ZIP**，那是源码包，不能直接拖入安装。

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

### 0.4.1 下载残留修复

- 下载事件只返回假下载的 `data:` URL 时，也会取消并清理，不额外打开标签页。
- 假下载抢先完成时，先删除文件，再删除下载记录。清理失败会保留记录并输出错误，启动时重试。
- 启动时只清理 URL 与本扩展假下载完全一致的残留，不处理普通下载和书签备份。已被旧版删除下载记录的文件需手动移到废纸篓。

验证下载处理逻辑：`node --test tests/downloads.test.cjs`。

## 安装

### 直接拖入 zip

1. 下载安装包：[open-bookmarks-new-tabs-direct-install.zip](https://github.com/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension/releases/latest/download/open-bookmarks-new-tabs-direct-install.zip)（也可以去 [Releases](https://github.com/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension/releases/latest) 下载带版本号的 zip）。
2. 打开 `edge://extensions/` 或 `chrome://extensions/`。
3. 打开“开发人员模式”。
4. 把 zip 文件直接拖进扩展页。
5. 安装成功后，打开扩展选项页，点“启用”。

这种方式会让浏览器把扩展复制到自己的 `UnpackedExtensions` 目录。安装成功后，原 zip 可以删除；不要手动删除浏览器配置目录里的扩展文件夹。

### 加载源码文件夹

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

选项页可以从 `version.json` 检查 GitHub 上的版本，并下载可直接拖入扩展页的 zip。

下载后拖入 `edge://extensions/` 即可安装新版。

## 打包

运行下面的命令会生成可直接拖入扩展页的 zip：

```bash
./scripts/build-direct-install-zip.sh
```

## 发版

```bash
./scripts/publish-release.sh
```

会重新打包并创建 `v<版本>` 的 GitHub Release，同时上传两份资产：带版本号的 zip，以及固定文件名 `open-bookmarks-new-tabs-direct-install.zip`。README 顶部的下载按钮指向固定文件名的 latest 链接，所以发版时两份都要上传（脚本已处理）。

## UI 资产

图标源文件为 `icon-source.svg`，扩展使用 `icon-16.png`、`icon-32.png`、`icon-48.png`、`icon-128.png`。
