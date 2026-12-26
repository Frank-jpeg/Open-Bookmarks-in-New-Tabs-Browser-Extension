const MARKER_USERNAME = 'mario';
const LEGACY_MARKER_USERNAMES = ['obntlocal'];
const FAKE_DOWNLOAD_URL = 'data:application/octet-stream,safe-bookmark-new-tab';

const STORAGE = {
  enabled: 'enabled',
  backup: 'bookmarkBackup',
  legacyRepairBackup: 'legacyRepairBackup',
  lastResult: 'lastResult'
};

const mutedBookmarkIds = new Set();
const mutedTabIds = new Set();
let pendingApplyTimer = null;

chrome.runtime.onInstalled.addListener(async () => {
  await ensureDefaults();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDefaults();
  await cleanupFakeDownloads();
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.downloads.onCreated.addListener(handleDownloadCreated);
chrome.bookmarks.onCreated.addListener(() => scheduleApplyAll(10000));
chrome.bookmarks.onRemoved.addListener((id) => removeBackupForBookmark(id));
chrome.bookmarks.onChanged.addListener((id, changeInfo) => {
  if (!changeInfo.url || mutedBookmarkIds.has(id)) return;
  markChangedBookmark(id, changeInfo.url);
});
chrome.tabs.onUpdated.addListener(handleUncaughtMarkedNavigation);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((response) => sendResponse({ ok: true, ...response }))
    .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
  return true;
});

setupKeepAlive();
ensureDefaults();
cleanupFakeDownloads();

async function handleMessage(message) {
  switch (message?.type) {
    case 'GET_STATUS':
      return { status: await getStatus() };
    case 'SET_ENABLED':
      return { status: await setEnabled(Boolean(message.enabled)) };
    case 'APPLY_ALL':
      await applyAllBookmarks();
      return { status: await getStatus() };
    case 'RESTORE_OWN':
      await restoreOwnMarkedBookmarks();
      return { status: await getStatus() };
    case 'REPAIR_LEGACY':
      await repairLegacyLeftovers();
      return { status: await getStatus() };
    case 'DOWNLOAD_BACKUP':
      await downloadBookmarkBackup();
      return { status: await getStatus() };
    default:
      throw new Error('Unknown message type');
  }
}

async function ensureDefaults() {
  const data = await chrome.storage.local.get({
    [STORAGE.enabled]: false,
    [STORAGE.backup]: {},
    [STORAGE.legacyRepairBackup]: [],
    [STORAGE.lastResult]: null
  });
  await chrome.storage.local.set(data);
}

function setupKeepAlive() {
  chrome.alarms.create('safe-bookmark-new-tab-keepalive', { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener(() => {});
  setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
}

async function setEnabled(enabled) {
  await chrome.storage.local.set({ [STORAGE.enabled]: enabled });
  if (enabled) {
    await applyAllBookmarks();
  } else {
    await restoreOwnMarkedBookmarks();
  }
  return getStatus();
}

async function applyAllBookmarks() {
  const backup = await loadBackup();
  const result = createResult('apply');

  await iterateBookmarkNodes(async (node) => {
    const outcome = await markBookmark(node, backup);
    result[outcome] = (result[outcome] || 0) + 1;
  });

  await chrome.storage.local.set({
    [STORAGE.backup]: backup,
    [STORAGE.lastResult]: { ...result, at: Date.now() }
  });
}

async function markChangedBookmark(id, url) {
  const enabled = await loadEnabled();
  if (!enabled) return;

  const bookmark = await getBookmarkById(id);
  if (!bookmark?.url) return;

  const backup = await loadBackup();
  await markBookmark({ ...bookmark, url }, backup);
  await chrome.storage.local.set({ [STORAGE.backup]: backup });
}

async function markBookmark(node, backup) {
  const alreadyOriginal = undoOwnMarkedUrl(node.url);
  if (alreadyOriginal) {
    if (!backup[node.id]) {
      backup[node.id] = makeBackupEntry(node, alreadyOriginal, node.url);
    }
    const desiredMarkedUrl = createMarkedUrl(alreadyOriginal);
    if (desiredMarkedUrl && desiredMarkedUrl !== node.url) {
      backup[node.id] = makeBackupEntry(node, alreadyOriginal, desiredMarkedUrl);
      await updateBookmarkUrl(node.id, desiredMarkedUrl);
      return 'migrated';
    }
    return 'alreadyMarked';
  }

  const markedUrl = createMarkedUrl(node.url);
  if (!markedUrl) return 'skipped';

  backup[node.id] = makeBackupEntry(node, node.url, markedUrl);
  await updateBookmarkUrl(node.id, markedUrl);
  return 'marked';
}

async function restoreOwnMarkedBookmarks() {
  const backup = await loadBackup();
  const nextBackup = {};
  const result = createResult('restore');

  await iterateBookmarkNodes(async (node) => {
    const unmarkedUrl = undoOwnMarkedUrl(node.url);
    if (!unmarkedUrl) {
      result.untouched += 1;
      return;
    }

    const originalUrl = backup[node.id]?.originalUrl || unmarkedUrl;
    try {
      await updateBookmarkUrl(node.id, originalUrl);
      result.restored += 1;
    } catch {
      nextBackup[node.id] = backup[node.id] || makeBackupEntry(node, originalUrl, node.url);
      result.failed += 1;
    }
  });

  await chrome.storage.local.set({
    [STORAGE.backup]: nextBackup,
    [STORAGE.lastResult]: { ...result, at: Date.now() }
  });
}

async function repairLegacyLeftovers() {
  const legacyBackup = await loadLegacyRepairBackup();
  const result = createResult('legacyRepair');

  await iterateBookmarkNodes(async (node) => {
    const originalUrl = getLegacyOriginalUrl(node.url);
    if (!originalUrl) {
      result.untouched += 1;
      return;
    }

    legacyBackup.push({
      id: node.id,
      title: node.title || '',
      repairedFrom: node.url,
      repairedTo: originalUrl,
      at: Date.now()
    });

    try {
      await updateBookmarkUrl(node.id, originalUrl);
      result.repaired += 1;
    } catch {
      result.failed += 1;
    }
  });

  await chrome.storage.local.set({
    [STORAGE.legacyRepairBackup]: legacyBackup.slice(-1000),
    [STORAGE.lastResult]: { ...result, at: Date.now() }
  });
}

async function getStatus() {
  const [enabled, backup, legacyRepairBackup] = await Promise.all([
    loadEnabled(),
    loadBackup(),
    loadLegacyRepairBackup()
  ]);

  const status = {
    enabled,
    total: 0,
    markable: 0,
    ownMarked: 0,
    legacyLeftovers: 0,
    skipped: 0,
    backupEntries: Object.keys(backup).length,
    legacyRepairEntries: legacyRepairBackup.length,
    lastResult: null
  };

  await iterateBookmarkNodes(async (node) => {
    status.total += 1;
    if (undoOwnMarkedUrl(node.url)) {
      status.ownMarked += 1;
    } else if (getLegacyOriginalUrl(node.url)) {
      status.legacyLeftovers += 1;
    } else if (createMarkedUrl(node.url)) {
      status.markable += 1;
    } else {
      status.skipped += 1;
    }
  });

  const data = await chrome.storage.local.get({ [STORAGE.lastResult]: null });
  status.lastResult = data[STORAGE.lastResult];
  return status;
}

async function handleDownloadCreated(downloadItem) {
  const navigationUrl =
    getNavigationUrl(downloadItem.url) ||
    getNavigationUrl(downloadItem.finalUrl);

  if (!navigationUrl && !isFakeDownload(downloadItem)) return;

  await safeRemoveDownload(downloadItem.id);
  if (navigationUrl) await chrome.tabs.create({ url: navigationUrl });
}

function isFakeDownload(downloadItem) {
  return downloadItem.url === FAKE_DOWNLOAD_URL ||
    downloadItem.finalUrl === FAKE_DOWNLOAD_URL;
}

async function cleanupFakeDownloads() {
  try {
    const matches = await Promise.all([
      chrome.downloads.search({ url: FAKE_DOWNLOAD_URL }),
      chrome.downloads.search({ finalUrl: FAKE_DOWNLOAD_URL })
    ]);
    const ids = new Set(matches.flat().filter(isFakeDownload).map((item) => item.id));
    for (const id of ids) await safeRemoveDownload(id);
  } catch (error) {
    console.warn('[新标签页打开书签] 无法查找残留假下载', error);
  }
}

function handleUncaughtMarkedNavigation(tabId, changeInfo, tab) {
  if (mutedTabIds.has(tabId)) return;
  const url = changeInfo.url || tab?.url;
  const navigationUrl = getNavigationUrl(url);
  if (!navigationUrl) return;

  mutedTabIds.add(tabId);
  chrome.tabs.update(tabId, { url: navigationUrl }, () => {
    setTimeout(() => mutedTabIds.delete(tabId), 100);
  });
}

async function safeRemoveDownload(downloadId) {
  try {
    await chrome.downloads.cancel(downloadId);
  } catch (error) {
    console.warn('[新标签页打开书签] 无法取消假下载', downloadId, error);
  }
  try {
    // cancel() resolves after the download reaches a terminal state. A tiny
    // data URL may have completed first, so inspect it before erasing its ID.
    const [item] = await chrome.downloads.search({ id: downloadId });
    if (!item) return;
    if (item.state === 'in_progress') {
      throw new Error('Fake download is still in progress');
    }
    if (item.state === 'complete' && item.exists !== false) {
      await chrome.downloads.removeFile(downloadId);
    }
    // Keep the record when file removal fails so the next startup can retry.
    await chrome.downloads.erase({ id: downloadId });
  } catch (error) {
    console.warn('[新标签页打开书签] 无法清理假下载', downloadId, error);
  }
}

function createMarkedUrl(url) {
  const urlObject = tryCreateUrl(url);
  if (!urlObject) return null;
  if (!['http:', 'https:'].includes(urlObject.protocol)) return null;
  if (urlObject.username || urlObject.password) return null;

  urlObject.username = MARKER_USERNAME;
  return urlObject.href === url ? null : urlObject.href;
}

function getNavigationUrl(url) {
  const originalUrl = undoOwnMarkedUrl(url);
  if (!originalUrl) return null;
  return originalUrl;
}

function undoOwnMarkedUrl(url) {
  const urlObject = tryCreateUrl(url);
  if (!urlObject) return null;
  if (urlObject.password) return null;
  if (!getAllowedMarkerUsernames().includes(urlObject.username)) return null;

  urlObject.username = '';
  return urlObject.href;
}

function getLegacyOriginalUrl(url) {
  const urlObject = tryCreateUrl(url);
  if (!urlObject) return null;

  if (urlObject.hostname === 'bookmarks-evz.pages.dev') {
    const nestedUrl = urlObject.searchParams.get('url');
    if (nestedUrl && tryCreateUrl(nestedUrl)) return clearLegacyUsername(nestedUrl);
  }

  if (urlObject.username === 'newtab' && !urlObject.password) {
    urlObject.username = '';
    return urlObject.href;
  }

  return null;
}

function clearLegacyUsername(url) {
  const urlObject = tryCreateUrl(url);
  if (!urlObject) return url;
  if (urlObject.username === 'newtab' && !urlObject.password) urlObject.username = '';
  return urlObject.href;
}

function tryCreateUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

async function iterateBookmarkNodes(callback) {
  const tree = await chrome.bookmarks.getTree();
  await walk(tree);

  async function walk(nodes) {
    for (const node of nodes || []) {
      if (node.url) {
        await callback(node);
      }
      if (node.children) {
        await walk(node.children);
      }
    }
  }
}

async function updateBookmarkUrl(id, url) {
  mutedBookmarkIds.add(id);
  try {
    await chrome.bookmarks.update(id, { url });
  } finally {
    setTimeout(() => mutedBookmarkIds.delete(id), 100);
  }
}

async function getBookmarkById(id) {
  try {
    const bookmarks = await chrome.bookmarks.get(id);
    return bookmarks[0];
  } catch {
    return null;
  }
}

async function removeBackupForBookmark(id) {
  const [backup, legacyRepairBackup] = await Promise.all([
    loadBackup(),
    loadLegacyRepairBackup()
  ]);

  delete backup[id];
  const filteredLegacyBackup = legacyRepairBackup.filter((entry) => entry.id !== id);
  await chrome.storage.local.set({
    [STORAGE.backup]: backup,
    [STORAGE.legacyRepairBackup]: filteredLegacyBackup
  });
}

function scheduleApplyAll(delayMs) {
  clearTimeout(pendingApplyTimer);
  pendingApplyTimer = setTimeout(async () => {
    if (await loadEnabled()) await applyAllBookmarks();
  }, delayMs);
}

async function downloadBookmarkBackup() {
  const payload = {
    exportedAt: new Date().toISOString(),
    markerUsername: MARKER_USERNAME,
    status: await getStatus(),
    tree: await chrome.bookmarks.getTree(),
    storage: await chrome.storage.local.get(null)
  };

  const json = JSON.stringify(payload, null, 2);
  const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  await chrome.downloads.download({
    url: dataUrl,
    filename: `safe-bookmark-new-tab/bookmarks-backup-${timestamp}.json`,
    saveAs: true
  });
}

async function loadEnabled() {
  const data = await chrome.storage.local.get({ [STORAGE.enabled]: false });
  return Boolean(data[STORAGE.enabled]);
}

async function loadBackup() {
  const data = await chrome.storage.local.get({ [STORAGE.backup]: {} });
  return data[STORAGE.backup] || {};
}

async function loadLegacyRepairBackup() {
  const data = await chrome.storage.local.get({ [STORAGE.legacyRepairBackup]: [] });
  return data[STORAGE.legacyRepairBackup] || [];
}

function makeBackupEntry(node, originalUrl, markedUrl) {
  return {
    title: node.title || '',
    originalUrl,
    markedUrl,
    updatedAt: Date.now()
  };
}

function createResult(type) {
  return {
    type,
    marked: 0,
    alreadyMarked: 0,
    migrated: 0,
    skipped: 0,
    restored: 0,
    repaired: 0,
    untouched: 0,
    failed: 0
  };
}

function getAllowedMarkerUsernames() {
  return Array.from(new Set([
    MARKER_USERNAME,
    ...LEGACY_MARKER_USERNAMES
  ]));
}
