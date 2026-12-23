const test = require('node:test');
const assert = require('node:assert/strict');
const { createController } = require('../src/main/controller');
const { normalizeConfig, configFingerprint } = require('../src/shared/config');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const now = () => new Date(2026, 11, 23, 12, 0, 0);
const settings = { roots: ['C:\\kuliah'], authorMode: 'emails', emails: ['me@example.com'], alwaysOnTop: true, launchAtLogin: true };
const config = normalizeConfig(settings);
const fp = configFingerprint(config);
const makeResult = (fingerprint, days) => ({ version: 1, fingerprint, days, total: Object.values(days).reduce((a, b) => a + b, 0), repoCount: 1, failedRepos: [], scannedAt: now().toISOString(), gitAvailable: true });
const matchingCache = { ...makeResult(fp, { '2026-12-23': 2 }), total: 2 };

function memStore(initial = {}) {
  return {
    config: initial.config ?? null, cache: initial.cache ?? null, writes: 0, cacheWrites: [],
    async readConfig() { return this.config ? structuredClone(this.config) : null; },
    async writeConfig(c) { this.writes++; this.config = structuredClone(c); },
    async readCache() { return this.cache ? structuredClone(this.cache) : null; },
    async writeCache(r) { this.cacheWrites.push(structuredClone(r)); this.cache = structuredClone(r); },
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function make(deps = {}) {
  return createController({
    store: deps.store ?? memStore(),
    scan: deps.scan ?? (async (cfg) => makeResult(configFingerprint(cfg), { '2026-12-23': 2 })),
    detectEmails: deps.detectEmails ?? (async () => []),
    defaultRoots: deps.defaultRoots ?? [],
    now,
    onUpdate: deps.onUpdate ?? (() => {}),
  });
}

test('pertama jalan tanpa email global: butuh settings dan tidak scan', async () => {
  const store = memStore();
  const c = make({ store, defaultRoots: ['C:\\kuliah'], scan: async () => { throw new Error('tidak boleh scan'); } });
  const s = await c.init();
  assert.equal(s.needsSettings, true);
  assert.deepEqual(s.config.roots, ['C:\\kuliah']);
  assert.deepEqual(s.config.emails, []);
  assert.equal(store.writes, 0);
  await c.startScan();
  assert.equal(c.getState().scanning, false);
});

test('pertama jalan dengan email global: config awal disimpan lalu scan', async () => {
  const store = memStore();
  const c = make({ store, detectEmails: async () => ['me@example.com'], defaultRoots: ['C:\\kuliah'] });
  const s0 = await c.init();
  assert.equal(s0.needsSettings, false);
  assert.deepEqual(store.config.emails, ['me@example.com']);
  assert.equal(s0.view, null);
  await c.startScan();
  await tick();
  const s = c.getState();
  assert.equal(s.view.total, 2);
  assert.equal(s.meta.repoCount, 1);
  assert.equal(s.scanning, false);
  assert.equal(s.error, null);
  assert.equal(store.cacheWrites.length, 1);
});

test('cache hanya ditampilkan bila fingerprint cocok; config tersimpan rusak kembali ke default', async () => {
  const c1 = make({ store: memStore({ config, cache: matchingCache }) });
  const s1 = await c1.init();
  assert.equal(s1.view.total, 2);
  assert.equal(s1.scanning, false);
  const c2 = make({ store: memStore({ config, cache: { ...matchingCache, fingerprint: 'lama' } }) });
  assert.equal((await c2.init()).view, null);
  const bad = memStore({ config: { roots: 'rusak', authorMode: 'emails', emails: [] }, cache: matchingCache });
  const c3 = make({ store: bad, detectEmails: async () => ['me@example.com'], defaultRoots: ['C:\\kuliah'] });
  const s3 = await c3.init();
  assert.equal(s3.needsSettings, false);
  assert.deepEqual(s3.config.roots, ['C:\\kuliah']);
  assert.equal(s3.view, null);
});

test('menyimpan settings membatalkan scan berjalan dan hasil lama diabaikan', async () => {
  const calls = [];
  const scan = (cfg, { signal }) => { const d = deferred(); calls.push({ cfg, signal, d }); return d.promise; };
  const store = memStore({ config });
  const c = make({ store, scan });
  await c.init();
  const p1 = c.startScan();
  await tick();
  assert.equal(calls.length, 1);
  const saved = await c.saveConfig({ ...settings, roots: ['D:\\repo baru'] });
  assert.equal(saved.ok, true);
  assert.equal(calls[0].signal.aborted, true);
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(c.getState().view, null);
  calls[0].d.resolve(makeResult(fp, { '2026-12-23': 9 }));
  await p1;
  await tick();
  assert.equal(c.getState().view, null);
  assert.equal(store.cacheWrites.length, 0);
  const newFp = configFingerprint(saved.state.config);
  calls[1].d.resolve(makeResult(newFp, { '2026-12-22': 1 }));
  await tick();
  await tick();
  const s = c.getState();
  assert.equal(s.view.total, 1);
  assert.equal(s.view.cells.find((x) => x.date === '2026-12-22').count, 1);
  assert.equal(store.cacheWrites.length, 1);
  assert.equal(store.cacheWrites[0].fingerprint, newFp);
});

test('refresh berulang saat scan berjalan digabung menjadi satu scan tertunda', async () => {
  const calls = [];
  const scan = (cfg, { signal }) => { const d = deferred(); calls.push({ cfg, signal, d }); return d.promise; };
  const c = make({ store: memStore({ config }), scan });
  await c.init();
  const first = c.startScan();
  await tick();
  c.refresh();
  c.refresh();
  assert.equal(c.getState().pendingRescan, true);
  assert.equal(calls.length, 1);
  calls[0].d.resolve(makeResult(fp, { '2026-12-23': 1 }));
  await first;
  await tick();
  assert.equal(calls.length, 2);
  calls[1].d.resolve(makeResult(fp, { '2026-12-23': 2 }));
  await tick();
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(c.getState().view.total, 2);
  assert.equal(c.getState().pendingRescan, false);
});

test('Git tidak tersedia menghasilkan error yang ramah tanpa menulis cache', async () => {
  const store = memStore({ config });
  const c = make({ store, scan: async () => ({ ...makeResult(fp, {}), gitAvailable: false }) });
  await c.init();
  await c.startScan();
  await tick();
  const s = c.getState();
  assert.equal(s.error, 'Git tidak ditemukan. Pastikan Git terpasang dan ada di PATH.');
  assert.equal(s.view, null);
  assert.equal(store.cacheWrites.length, 0);
});

test('updatePrefs menyimpan preferensi tanpa menghapus tampilan atau memicu scan', async () => {
  let scans = 0;
  const store = memStore({ config });
  const c = make({ store, scan: async (cfg) => { scans++; return makeResult(configFingerprint(cfg), { '2026-12-23': 2 }); } });
  await c.init();
  await c.startScan();
  await tick();
  const s = await c.updatePrefs({ alwaysOnTop: false, launchAtLogin: false });
  assert.equal(store.config.alwaysOnTop, false);
  assert.equal(store.config.launchAtLogin, false);
  assert.equal(s.view.total, 2);
  assert.equal(scans, 1);
});
