const { localDateKey } = require('./dates');

const HASH_RE = /^[0-9a-f]{40}([0-9a-f]{24})?$/i;
const EDGE_NEWLINES_RE = /^[\r\n]+|[\r\n]+$/g;

function parseGitLog(output) {
  if (typeof output !== 'string' || output.length === 0) return [];
  const commits = [];
  for (const rawRecord of output.split('\x1e')) {
    const record = rawRecord.replace(EDGE_NEWLINES_RE, '');
    if (!record) continue;
    const parts = record.split('\x1f');
    if (parts.length !== 3) continue;
    const [hash, authorEmail, authorDate] = parts;
    if (!HASH_RE.test(hash)) continue;
    if (Number.isNaN(Date.parse(authorDate))) continue;
    commits.push({
      hash: hash.toLowerCase(),
      authorEmail: authorEmail.toLowerCase(),
      authorDate,
    });
  }
  return commits;
}

function filterCommits(commits, { authorMode, emails } = {}) {
  const list = Array.isArray(commits) ? commits : [];
  if (authorMode === 'all') return list.slice();
  const allowed = new Set(
    (Array.isArray(emails) ? emails : [])
      .filter((email) => typeof email === 'string')
      .map((email) => email.toLowerCase())
  );
  return list.filter(
    (commit) =>
      commit &&
      typeof commit.authorEmail === 'string' &&
      allowed.has(commit.authorEmail.toLowerCase())
  );
}

function countCommitsByDay(commits, dateKeyFn = localDateKey) {
  const days = {};
  const seen = new Set();
  const list = Array.isArray(commits) ? commits : [];
  for (const commit of list) {
    if (!commit) continue;
    if (commit.authorDate == null) continue;
    const date = new Date(commit.authorDate);
    if (Number.isNaN(date.getTime())) continue;
    if (seen.has(commit.hash)) continue;
    seen.add(commit.hash);
    const key = dateKeyFn(date);
    days[key] = (days[key] || 0) + 1;
  }
  return days;
}

module.exports = {
  parseGitLog,
  filterCommits,
  countCommitsByDay,
};
