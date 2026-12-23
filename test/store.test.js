const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../src/main/store');
const { normalizeConfig } = require('../src/shared/config');

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'local-activity-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, store: createStore(dir) };
}
const validConfig = normalizeConfig({ roots: ['C:\\kuliah'], emails: ['me@example.com'] });
const validCache = { version: 1, fingerprint: 'abc', days: { '2026-12-23': 2 }, total: 2, repoCount: 1, failedRepos: [], scannedAt: '2026-12-23T10:00:00.000Z', gitAvailable: true };

test('config dan cache roundtrip, menimpa file lama tanpa file tmp tersisa', async (t) => {
  const { dir, store } = await tempStore(t);
  assert.equal(await store.readConfig(), null);
  await store.writeConfig(validConfig);
  await store.writeConfig({ ...validConfig, alwaysOnTop: false });
  assert.equal((await store.readConfig()).alwaysOnTop, false);
  await store.writeCache(validCache);
  await store.writeCache({ ...validCache, total: 3 });
  assert.equal((await store.readCache()).total, 3);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['cache.json', 'config.json']);
});

test('file hilang atau JSON rusak menghasilkan null', async (t) => {
  const { dir, store } = await tempStore(t);
  await fs.writeFile(path.join(dir, 'config.json'), '{rusak');
  await fs.writeFile(path.join(dir, 'cache.json'), 'bukan json');
  assert.equal(await store.readConfig(), null);
  assert.equal(await store.readCache(), null);
});

test('writeConfig menolak config invalid tanpa membuat file', async (t) => {
  const { dir, store } = await tempStore(t);
  await assert.rejects(() => store.writeConfig({ roots: [], authorMode: 'emails', emails: [] }), /Minimal satu folder/);
  await assert.rejects(() => fs.access(path.join(dir, 'config.json')));
});

test('readCache menolak versi salah dan bentuk days tidak valid', async (t) => {
  const { dir, store } = await tempStore(t);
  await fs.writeFile(path.join(dir, 'cache.json'), JSON.stringify({ ...validCache, version: 2 }));
  assert.equal(await store.readCache(), null);
  await fs.writeFile(path.join(dir, 'cache.json'), JSON.stringify({ ...validCache, days: { '2026-12-23': -1 } }));
  assert.equal(await store.readCache(), null);
});
