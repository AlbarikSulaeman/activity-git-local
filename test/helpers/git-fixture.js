const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const execFileAsync = promisify(execFile);

async function runGit(cwd, args, { env = {} } = {}) {
  const { stdout, stderr } = await execFileAsync('git', args, { cwd, env: { ...process.env, ...env }, windowsHide: true, encoding: 'utf8' });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'local-activity-'));
}

async function initRepo(repoPath, { email = 'alice@example.com', name = 'Alice' } = {}) {
  await fs.mkdir(repoPath, { recursive: true });
  await runGit(repoPath, ['init', '-q', '-b', 'main']);
  await runGit(repoPath, ['config', 'user.name', name]);
  await runGit(repoPath, ['config', 'user.email', email]);
  return repoPath;
}

async function commitFile(repoPath, { file = 'file.txt', content = 'x', message = 'commit', email = 'alice@example.com', name = 'Alice', date = new Date() } = {}) {
  await fs.writeFile(path.join(repoPath, file), content);
  await runGit(repoPath, ['add', file]);
  const when = date.toISOString();
  await runGit(repoPath, ['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', message], { env: { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  return (await runGit(repoPath, ['rev-parse', 'HEAD'])).stdout;
}

function removeDir(dir) {
  return fs.rm(dir, { recursive: true, force: true });
}

module.exports = { runGit, makeTempDir, initRepo, commitFile, removeDir };
