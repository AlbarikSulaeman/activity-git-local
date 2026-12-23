const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { parseGitLog } = require('../shared/gitlog');

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 20000;
const MAX_BUFFER = 50 * 1024 * 1024;
const EMPTY_REPO_RE = /unknown revision|bad (?:default )?revision|does not have any commits/i;

function isAbortError(error, signal) {
  return Boolean(signal && signal.aborted) || error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

async function checkGitAvailable({ execFileImpl = execFileAsync } = {}) {
  try {
    const { stdout } = await execFileImpl('git', ['--version'], {
      timeout: 10000,
      windowsHide: true,
      encoding: 'utf8',
    });
    return { available: true, version: String(stdout || '').trim() };
  } catch {
    return { available: false, version: null };
  }
}

async function readRepoCommits(repoPath, { signal, timeoutMs = GIT_TIMEOUT_MS, execFileImpl = execFileAsync } = {}) {
  const args = [
    '-C',
    repoPath,
    'log',
    '--no-merges',
    '--format=%H%x1f%ae%x1f%aI%x1e',
    '--encoding=UTF-8',
    '--branches',
    'HEAD',
    '--',
  ];
  try {
    const { stdout } = await execFileImpl('git', args, {
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      signal,
      windowsHide: true,
      encoding: 'utf8',
    });
    return parseGitLog(stdout);
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
    if (EMPTY_REPO_RE.test(stderr)) return [];
    throw new Error(stderr || error?.message || 'git log failed');
  }
}

async function readGlobalEmails({ execFileImpl = execFileAsync } = {}) {
  try {
    const { stdout } = await execFileImpl('git', ['config', '--global', '--get-all', 'user.email'], {
      timeout: 10000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const seen = new Set();
    const emails = [];
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const email = line.trim().toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      emails.push(email);
    }
    return emails;
  } catch {
    return [];
  }
}

module.exports = {
  GIT_TIMEOUT_MS,
  checkGitAvailable,
  readRepoCommits,
  readGlobalEmails,
};
