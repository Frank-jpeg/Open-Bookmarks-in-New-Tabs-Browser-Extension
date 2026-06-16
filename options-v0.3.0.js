const UPDATE_MANIFEST_URL =
  'https://raw.githubusercontent.com/Frank-jpeg/Open-Bookmarks-in-New-Tabs-Browser-Extension/main/version.json';

const elements = {
  summary: document.querySelector('#summary'),
  toggle: document.querySelector('#toggle'),
  stateDot: document.querySelector('#stateDot'),
  stateText: document.querySelector('#stateText'),
  total: document.querySelector('#total'),
  markable: document.querySelector('#markable'),
  ownMarked: document.querySelector('#ownMarked'),
  legacyLeftovers: document.querySelector('#legacyLeftovers'),
  skipped: document.querySelector('#skipped'),
  refresh: document.querySelector('#refresh'),
  apply: document.querySelector('#apply'),
  restore: document.querySelector('#restore'),
  repairLegacy: document.querySelector('#repairLegacy'),
  downloadBackup: document.querySelector('#downloadBackup'),
  currentVersion: document.querySelector('#currentVersion'),
  updateStatus: document.querySelector('#updateStatus'),
  checkUpdate: document.querySelector('#checkUpdate'),
  downloadUpdate: document.querySelector('#downloadUpdate'),
  message: document.querySelector('#message')
};

let currentStatus = null;
let pendingUpdate = null;

elements.currentVersion.textContent = chrome.runtime.getManifest().version;
elements.refresh.addEventListener('click', () => refresh('已刷新'));
elements.toggle.addEventListener('click', async () => {
  if (!currentStatus) return;
  const enabled = !currentStatus.enabled;
  await runAction(
    () => sendMessage({ type: 'SET_ENABLED', enabled }),
    enabled ? '已启用' : '已停用并恢复'
  );
});
elements.apply.addEventListener('click', async () => {
  await runAction(() => sendMessage({ type: 'APPLY_ALL' }), '已重新接管');
});
elements.restore.addEventListener('click', async () => {
  if (!confirm('确定恢复本扩展改写过的收藏夹网址？')) return;
  await runAction(() => sendMessage({ type: 'RESTORE_OWN' }), '已恢复原网址');
});
elements.repairLegacy.addEventListener('click', async () => {
  if (!confirm('确定修复旧扩展留下的 newtab@ / bookmarks-evz.pages.dev 地址？')) return;
  await runAction(() => sendMessage({ type: 'REPAIR_LEGACY' }), '已修复旧残留');
});
elements.downloadBackup.addEventListener('click', async () => {
  await runAction(() => sendMessage({ type: 'DOWNLOAD_BACKUP' }), '已开始导出备份');
});
elements.checkUpdate.addEventListener('click', checkForUpdates);
elements.downloadUpdate.addEventListener('click', downloadPendingUpdate);

refresh();

async function refresh(message = '') {
  await runAction(() => sendMessage({ type: 'GET_STATUS' }), message, false);
}

async function runAction(action, successMessage, disableButtons = true) {
  setBusy(disableButtons);
  elements.message.textContent = '';

  try {
    const response = await action();
    if (!response.ok) throw new Error(response.error || '操作失败');
    render(response.status);
    elements.message.textContent = successMessage || '';
  } catch (error) {
    elements.message.textContent = String(error?.message || error);
  } finally {
    setBusy(false);
  }
}

async function checkForUpdates() {
  setBusy(true);
  elements.updateStatus.textContent = '正在检查...';
  elements.message.textContent = '';
  pendingUpdate = null;
  elements.downloadUpdate.disabled = true;

  try {
    const response = await fetch(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, {
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(`GitHub 返回 ${response.status}`);

    const updateInfo = await response.json();
    validateUpdateInfo(updateInfo);

    const currentVersion = chrome.runtime.getManifest().version;
    if (compareVersions(updateInfo.version, currentVersion) > 0) {
      pendingUpdate = updateInfo;
      elements.updateStatus.textContent = `发现新版 ${updateInfo.version}`;
      elements.downloadUpdate.disabled = false;
    } else {
      elements.updateStatus.textContent = `当前已是最新版 ${currentVersion}`;
    }
  } catch (error) {
    elements.updateStatus.textContent = `检查失败：${String(error?.message || error)}`;
  } finally {
    setBusy(false);
  }
}

async function downloadPendingUpdate() {
  if (!pendingUpdate) return;

  setBusy(true);
  elements.message.textContent = '';

  try {
    await chrome.downloads.download({
      url: pendingUpdate.downloadUrl,
      filename: pendingUpdate.filename || `safe-bookmark-new-tab-${pendingUpdate.version}.zip`,
      saveAs: true
    });
    elements.message.textContent = '已开始下载新版 zip';
  } catch (error) {
    elements.message.textContent = `下载失败：${String(error?.message || error)}`;
  } finally {
    setBusy(false);
    elements.downloadUpdate.disabled = !pendingUpdate;
  }
}

function render(status) {
  currentStatus = status;

  elements.total.textContent = status.total;
  elements.markable.textContent = status.markable;
  elements.ownMarked.textContent = status.ownMarked;
  elements.legacyLeftovers.textContent = status.legacyLeftovers;
  elements.skipped.textContent = status.skipped;

  elements.toggle.textContent = status.enabled ? '停用并恢复' : '启用';
  elements.toggle.classList.toggle('off', status.enabled);
  elements.stateDot.classList.toggle('enabled', status.enabled);
  elements.stateText.textContent = status.enabled ? '已启用' : '未启用';
  elements.summary.textContent = status.enabled
    ? `当前接管 ${status.ownMarked} 个收藏夹。`
    : `发现 ${status.legacyLeftovers} 个旧扩展残留。`;
}

function setBusy(isBusy) {
  [
    elements.toggle,
    elements.refresh,
    elements.apply,
    elements.restore,
    elements.repairLegacy,
    elements.downloadBackup,
    elements.checkUpdate
  ].forEach((button) => {
    button.disabled = isBusy;
  });

  elements.downloadUpdate.disabled = isBusy || !pendingUpdate;
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}

function validateUpdateInfo(updateInfo) {
  if (!updateInfo || typeof updateInfo !== 'object') {
    throw new Error('更新清单格式错误');
  }
  if (!isVersion(updateInfo.version)) {
    throw new Error('更新清单缺少有效版本号');
  }
  if (!isHttpsUrl(updateInfo.downloadUrl)) {
    throw new Error('更新清单缺少有效下载地址');
  }
}

function compareVersions(a, b) {
  const left = normalizeVersion(a);
  const right = normalizeVersion(b);
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff;
  }

  return 0;
}

function normalizeVersion(version) {
  return String(version)
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
}

function isVersion(value) {
  return /^v?\d+(?:\.\d+){0,3}$/.test(String(value || '').trim());
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
