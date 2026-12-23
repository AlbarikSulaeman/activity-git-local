const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { scanRepos } = require('../src/main/scanner');
const { normalizeConfig, configFingerprint } = require('../src/shared/config');
const { localDateKey } = require('../src/shared/dates');
const { makeTempDir, initRepo, commitFile, removeDir } = require('./helpers/git-fixture');

const cfg = normalizeConfig({ roots: ['C:\\kuliah'], emails: ['me@example.com'] });
const now = new Date(2026, 11, 23, 12, 0, 0);
const commit = (hash, email, date) => ({ hash, authorEmail: email, authorDate: new Date(date).toISOString() });
const base = { discoverReposImpl: async () => ['C:\\r1'], readRepoCommitsImpl: async () => [], checkGitAvailableImpl: async () => ({ available: true, version: 'git version 2' }), now };

test('Git tidak tersedia', async () => {
  const r = await scanRepos(cfg, { ...base, checkGitAvailableImpl: async () => ({ available: false, version: null }) });
  assert.equal(r.gitAvailable, false);
  assert.deepEqual(r.days, {});
  assert.equal(r.total, 0);
});

test('agregasi lintas repo: filter email, dedupe hash, total rentang tampilan', async () => {
  const data = {
    'C:\\r1': [commit('a'.repeat(40), 'me@example.com', new Date(2026, 11, 23, 9)), commit('b'.repeat(40), 'other@example.com', new Date(2026, 11, 23, 9))],
    'C:\\r2': [commit('a'.repeat(40), 'ME@example.com', new Date(2026, 11, 23, 10)), commit('c'.repeat(40), 'me@example.com', new Date(2026, 11, 22, 9))],
  };
  const r = await scanRepos(cfg, { ...base, discoverReposImpl: async () => ['C:\\r1', 'C:\\r2'], readRepoCommitsImpl: async (p) => data[p] });
  assert.equal(r.fingerprint, configFingerprint(cfg));
  assert.deepEqual(r.days, { '2026-12-23': 1, '2026-12-22': 1 });
  assert.equal(r.total, 2);
  assert.equal(r.repoCount, 2);
  assert.equal(r.scannedAt, now.toISOString());
});

test('konkurensi dibatasi dan repo gagal tidak menggagalkan scan', async () => {
  let active = 0, maxActive = 0;
  const repos = Array.from({ length: 8 }, (_, i) => `C:\\r${i}`);
  const readRepoCommitsImpl = async (p, { signal }) => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    if (p === 'C:\\r3') throw new Error('boom');
    return [commit(String(repos.indexOf(p)).repeat(40), 'me@example.com', new Date(2026, 11, 23, 9))];
  };
  const r = await scanRepos(cfg, { ...base, discoverReposImpl: async () => repos, readRepoCommitsImpl });
  assert.ok(maxActive <= 4 && maxActive >= 2);
  assert.equal(r.repoCount, 7);
  assert.deepEqual(r.failedRepos, [{ name: 'r3', reason: 'boom' }]);
  assert.equal(r.total, 7);
});

test('scan yang dibatalkan melempar AbortError', async () => {
  const controller = new AbortController();
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const readRepoCommitsImpl = (p, { signal }) => new Promise((resolve, reject) => {
    started();
    signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
  });
  const p = scanRepos(cfg, { ...base, signal: controller.signal, readRepoCommitsImpl });
  await startedPromise;
  controller.abort();
  await assert.rejects(p, { name: 'AbortError' });
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(scanRepos(cfg, { ...base, signal: aborted.signal }), { name: 'AbortError' });
});

test('integrasi nyata dengan repo Git sementara', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'repo satu'));
  await commitFile(repo, { date: new Date() });
  const real = normalizeConfig({ roots: [root], emails: ['alice@example.com'] });
  const r = await scanRepos(real, { now: new Date() });
  assert.equal(r.gitAvailable, true);
  assert.equal(r.repoCount, 1);
  assert.deepEqual(r.failedRepos, []);
  assert.equal(r.days[localDateKey(new Date())], 1);
  assert.equal(r.total, 1);
});
