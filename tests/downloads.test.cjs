const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const fakeUrl = 'data:application/octet-stream,safe-bookmark-new-tab';
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(setImmediate);
};

async function harness(initialItems = [], faults = {}) {
  const items = new Map();
  const files = new Set();
  const calls = [];
  const tabs = [];
  const warnings = [];
  const event = () => ({ addListener() {} });
  const seed = (item) => {
    items.set(item.id, { ...item });
    if (item.exists) files.add(item.id);
  };
  initialItems.forEach(seed);
  const downloads = {
    onCreated: event(),
    async cancel(id) {
      calls.push(['cancel', id]);
      if (faults.cancel) throw new Error('Cancel failed');
      const item = items.get(id);
      if (item?.state === 'in_progress') {
        item.state = 'interrupted';
        item.exists = false;
        files.delete(id);
      }
    },
    async search(query) {
      if (faults.search) throw new Error('Search failed');
      return [...items.values()].filter((item) =>
        Object.entries(query).every(([key, value]) => item[key] === value));
    },
    async removeFile(id) {
      calls.push(['removeFile', id]);
      if (faults.removeFile) throw new Error('File removal failed');
      const item = items.get(id);
      assert.ok(item, 'Download record must exist while removing the file');
      assert.equal(item.state, 'complete');
      files.delete(id);
      item.exists = false;
    },
    async erase({ id }) {
      calls.push(['erase', id]);
      assert.ok(!files.has(id), 'Erase must not leave a completed file behind');
      items.delete(id);
      return [id];
    }
  };
  const context = vm.createContext({
    URL, setTimeout() {}, clearTimeout() {}, setInterval() {},
    console: { warn: (...args) => warnings.push(args) },
    chrome: {
      runtime: {
        onInstalled: event(), onStartup: event(), onMessage: event(),
        getPlatformInfo() {}
      },
      action: { onClicked: event() },
      alarms: { create() {}, onAlarm: event() },
      bookmarks: {
        onCreated: event(), onRemoved: event(), onChanged: event()
      },
      tabs: {
        onUpdated: event(),
        async create(tab) { tabs.push(JSON.parse(JSON.stringify(tab))); }
      },
      downloads,
      storage: { local: { async get(defaults) { return defaults; }, async set() {} } }
    }
  });
  vm.runInContext(source, context);
  await flush();
  return { context, seed, items, files, calls, tabs, warnings };
}

test('data URL alone is cleaned without opening another tab', async () => {
  const h = await harness();
  const item = { id: 1, url: fakeUrl, finalUrl: fakeUrl, state: 'complete', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.deepEqual(h.calls, [['cancel', 1], ['removeFile', 1], ['erase', 1]]);
  assert.equal(h.files.size, 0);
  assert.equal(h.items.size, 0);
  assert.deepEqual(h.tabs, []);
});

test('marked original URL opens exactly one clean tab after cleanup', async () => {
  const h = await harness();
  const item = { id: 2, url: 'https://mario@example.com/a?q=1', finalUrl: fakeUrl,
    state: 'complete', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.deepEqual(h.tabs, [{ url: 'https://example.com/a?q=1' }]);
  assert.equal(h.files.size, 0);
});

test('legacy marker and an active download still work', async () => {
  const h = await harness();
  const item = { id: 3, url: 'https://obntlocal@example.com/',
    state: 'in_progress', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.deepEqual(h.calls, [['cancel', 3], ['erase', 3]]);
  assert.deepEqual(h.tabs, [{ url: 'https://example.com/' }]);
});

test('ordinary downloads and JSON bookmark backups are untouched', async () => {
  const h = await harness();
  for (const [id, url] of [[4, 'https://example.com/report.pdf'],
    [5, 'data:application/json;charset=utf-8,%7B%7D']]) {
    const item = { id, url, state: 'complete', exists: true };
    h.seed(item);
    await h.context.handleDownloadCreated(item);
  }
  assert.deepEqual(h.calls, []);
  assert.equal(h.files.size, 2);
  assert.deepEqual(h.tabs, []);
});

test('startup cleans exact fake URLs once, without reopening pages', async () => {
  const h = await harness([
    { id: 6, url: fakeUrl, finalUrl: fakeUrl, state: 'complete', exists: true },
    { id: 7, url: 'https://mario@example.com/', finalUrl: fakeUrl,
      state: 'complete', exists: true },
    { id: 8, url: fakeUrl + '-unrelated', state: 'complete', exists: true }
  ]);
  assert.deepEqual([...h.items.keys()], [8]);
  assert.deepEqual([...h.files], [8]);
  assert.deepEqual(h.tabs, []);
  assert.equal(h.calls.filter(([method, id]) => method === 'cancel' && id === 6).length, 1);
});

test('file removal failure retains its record and is retried later', async () => {
  const faults = { removeFile: true };
  const h = await harness([], faults);
  const item = { id: 9, url: fakeUrl, state: 'complete', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.equal(h.items.size, 1);
  assert.equal(h.files.size, 1);
  assert.equal(h.warnings.length, 1);
  assert.ok(!h.calls.some(([method]) => method === 'erase'));
  faults.removeFile = false;
  await h.context.cleanupFakeDownloads();
  assert.equal(h.items.size, 0);
  assert.equal(h.files.size, 0);
});

test('cancel failure does not prevent removing an already completed file', async () => {
  const h = await harness([], { cancel: true });
  const item = { id: 10, url: fakeUrl, state: 'complete', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.equal(h.files.size, 0);
  assert.equal(h.items.size, 0);
  assert.equal(h.warnings.length, 1);
});

test('an active download after cancel failure retains its record', async () => {
  const h = await harness([], { cancel: true });
  const item = { id: 11, url: fakeUrl, state: 'in_progress', exists: true };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  assert.deepEqual(h.calls, [['cancel', 11]]);
  assert.equal(h.items.size, 1);
  assert.equal(h.warnings.length, 2);
});

test('missing files and already erased records do not cause removeFile errors', async () => {
  const h = await harness();
  const item = { id: 12, url: fakeUrl, state: 'complete', exists: false };
  h.seed(item);
  await h.context.handleDownloadCreated(item);
  await h.context.handleDownloadCreated({ ...item, id: 13 });
  assert.deepEqual(h.calls, [['cancel', 12], ['erase', 12], ['cancel', 13]]);
  assert.deepEqual(h.warnings, []);
});
