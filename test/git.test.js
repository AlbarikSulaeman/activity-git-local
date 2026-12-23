const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { checkGitAvailable, readRepoCommits, readGlobalEmails } = require('../src/main/git');
const { makeTempDir, initRepo, commitFile, runGit, removeDir } = require('./helpers/git-fixture');

test('checkGitAvailable dan readGlobalEmails', async () => {
  const git = await checkGitAvailable();
  assert.equal(git.available, true);
  assert.match(git.version, /^git version /);
  const fake = async () => ({ stdout: 'a@x.com\nb@x.com\na@x.com\n', stderr: '' });
  assert.deepEqual(await readGlobalEmails({ execFileImpl: fake }), ['a@x.com', 'b@x.com']);
});

test('repo kosong menghasilkan array kosong', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'empty'));
  assert.deepEqual(await readRepoCommits(repo), []);
});

test('mengambil semua branch lokal + detached HEAD, tanpa merge dan remote-only', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'repo'));
  const a = await commitFile(repo, { file: 'a.txt', message: 'A' });
  await runGit(repo, ['checkout', '-q', '-b', 'feature']);
  const b = await commitFile(repo, { file: 'b.txt', message: 'B' });
  await runGit(repo, ['checkout', '-q', 'main']);
  const c = await commitFile(repo, { file: 'c.txt', message: 'C' });
  const d = await commitFile(repo, { file: 'd.txt', message: 'D (remote only)' });
  await runGit(repo, ['update-ref', 'refs/remotes/origin/other', d]);
  await runGit(repo, ['reset', '-q', '--hard', c]);
  await runGit(repo, ['merge', '-q', '--no-ff', '-m', 'merge feature', 'feature']);
  const merge = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
  const local = await readRepoCommits(repo);
  assert.deepEqual(new Set(local.map((x) => x.hash)), new Set([a, b, c]));
  assert.equal(local.some((x) => x.hash === merge || x.hash === d), false);
  await runGit(repo, ['checkout', '-q', '--detach', d]);
  const detached = await readRepoCommits(repo);
  assert.equal(detached.some((x) => x.hash === d), true);
});

test('folder bukan repo ditolak dengan error', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  await assert.rejects(() => readRepoCommits(root), /not a git repository/i);
});
