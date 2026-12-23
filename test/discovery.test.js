const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { discoverRepos } = require('../src/main/discovery');
const { makeTempDir, removeDir } = require('./helpers/git-fixture');

const mk = async (p) => fs.mkdir(p, { recursive: true });
const mkRepo = async (p) => { await mk(path.join(p, '.git')); return p; };

test('menemukan root repo, repo bertingkat, spasi, dan tidak mendescend ke dalam repo', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  await mkRepo(root);
  const nested = await mkRepo(path.join(root, 'a', 'repo anak'));
  await mkRepo(path.join(nested, 'subrepo'));
  await mkRepo(path.join(root, 'node_modules', 'diabaikan'));
  assert.deepEqual(await discoverRepos([root]), [root]);
  await fs.rm(path.join(root, '.git'), { recursive: true, force: true });
  assert.deepEqual(await discoverRepos([root]), [nested]);
});

test('batas kedalaman 6 dan dedupe root yang tumpang tindih', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const atDepth6 = await mkRepo(path.join(root, 'a', 'b', 'c', 'd', 'e', 'f'));
  await mkRepo(path.join(root, 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7'));
  assert.deepEqual(await discoverRepos([root, path.join(root, 'a', 'b'), root + path.sep]), [atDepth6]);
});

test('tidak mengikuti junction dan root hilang diabaikan', async (t) => {
  const base = await makeTempDir();
  t.after(() => removeDir(base));
  const root = await mk(path.join(base, 'root'));
  const outside = await mkRepo(path.join(base, 'outside'));
  await fs.symlink(outside, path.join(root, 'link'), 'junction');
  assert.deepEqual(await discoverRepos([root, path.join(base, 'tidak-ada')]), []);
});
