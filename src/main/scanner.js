const path = require('node:path');
const { configFingerprint } = require('../shared/config');
const { localDateKey } = require('../shared/dates');
const { buildCalendarView } = require('../shared/heatmap');
const { filterCommits, countCommitsByDay } = require('../shared/gitlog');
const { discoverRepos } = require('./discovery');
const { readRepoCommits, checkGitAvailable } = require('./git');

function createAbortError() {
  const error = new Error('Scan dibatalkan');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw createAbortError();
}

function isAbortError(error, signal) {
  return Boolean(signal?.aborted) || error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

function normalizeConcurrency(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

async function scanRepos(
  config,
  {
    discoverReposImpl = discoverRepos,
    readRepoCommitsImpl = readRepoCommits,
    checkGitAvailableImpl = checkGitAvailable,
    signal,
    now = new Date(),
    concurrency = 4,
  } = {}
) {
  throwIfAborted(signal);

  const fingerprint = configFingerprint(config);
  const scannedAt = now.toISOString();

  const gitStatus = await checkGitAvailableImpl();
  throwIfAborted(signal);

  if (!gitStatus || gitStatus.available !== true) {
    return {
      version: 1,
      fingerprint,
      days: {},
      total: 0,
      repoCount: 0,
      failedRepos: [],
      scannedAt,
      gitAvailable: false,
    };
  }

  const roots = Array.isArray(config?.roots) ? config.roots : [];
  const discovered = await discoverReposImpl(roots);
  throwIfAborted(signal);
  const repos = Array.isArray(discovered) ? discovered : [];

  const allCommits = [];
  const failedRepos = [];
  let repoCount = 0;
  let nextIndex = 0;
  let abortError = null;
  let rejectAbort;
  const abortPromise = new Promise((resolve, reject) => {
    rejectAbort = reject;
  });
  abortPromise.catch(() => {});

  const markAbort = (error) => {
    if (abortError) return;
    abortError = error?.name === 'AbortError' ? error : createAbortError();
    rejectAbort(abortError);
  };

  const onAbort = () => markAbort(createAbortError());
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  const worker = async () => {
    while (!abortError && !signal?.aborted) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= repos.length) return;
      const repo = repos[index];
      try {
        const commits = await readRepoCommitsImpl(repo, { signal });
        if (abortError || signal?.aborted) return;
        repoCount += 1;
        if (Array.isArray(commits)) allCommits.push(...commits);
      } catch (error) {
        if (isAbortError(error, signal) || abortError) {
          markAbort(error);
          return;
        }
        failedRepos.push({
          name: path.basename(repo),
          reason: error?.message || String(error),
        });
      }
    }
  };

  try {
    const workerCount = Math.min(normalizeConcurrency(concurrency), repos.length);
    if (workerCount > 0) {
      const workers = Array.from({ length: workerCount }, () => worker());
      await Promise.race([Promise.all(workers), abortPromise]);
    }
    throwIfAborted(signal);
    if (abortError) throw abortError;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
  }

  const filtered = filterCommits(allCommits, {
    authorMode: config?.authorMode,
    emails: config?.emails,
  });
  const days = countCommitsByDay(filtered, localDateKey);
  const total = buildCalendarView(days, localDateKey(now)).total;
  failedRepos.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return {
    version: 1,
    fingerprint,
    days,
    total,
    repoCount,
    failedRepos,
    scannedAt,
    gitAvailable: true,
  };
}

module.exports = { scanRepos };
