const elements = {
  summary: document.querySelector('#summary'),
  toggle: document.querySelector('#toggle'),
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
  message: document.querySelector('#message')
};

let currentStatus = null;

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
  await runAction(() => sendMessage({ type: 'REPAIR_LEGACY' }), '已修复旧扩展残留');
});
elements.downloadBackup.addEventListener('click', async () => {
  await runAction(() => sendMessage({ type: 'DOWNLOAD_BACKUP' }), '已开始导出备份');
});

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

function render(status) {
  currentStatus = status;

  elements.total.textContent = status.total;
  elements.markable.textContent = status.markable;
  elements.ownMarked.textContent = status.ownMarked;
  elements.legacyLeftovers.textContent = status.legacyLeftovers;
  elements.skipped.textContent = status.skipped;

  elements.toggle.textContent = status.enabled ? '停用并恢复' : '启用';
  elements.toggle.classList.toggle('off', status.enabled);
  elements.summary.textContent = status.enabled
    ? `已启用，当前接管 ${status.ownMarked} 个收藏夹。`
    : `未启用，当前发现 ${status.legacyLeftovers} 个旧扩展残留。`;
}

function setBusy(isBusy) {
  [
    elements.toggle,
    elements.refresh,
    elements.apply,
    elements.restore,
    elements.repairLegacy,
    elements.downloadBackup
  ].forEach((button) => {
    button.disabled = isBusy;
  });
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}
