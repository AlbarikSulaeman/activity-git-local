const test = require('node:test');
const assert = require('node:assert/strict');
const { parseGitLog, filterCommits, countCommitsByDay } = require('../src/shared/gitlog');
const { localDateKey } = require('../src/shared/dates');

const rec = (hash, email, date) => `${hash}\x1f${email}\x1f${date}\x1e\n`;
const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);

test('parseGitLog membaca record valid dan melewati record rusak', () => {
  const out = rec(A, 'Me@Example.com', '2026-12-23T10:00:00+07:00') + 'rusak\x1fdata\x1e\n' + rec(B, 'x@y.com', 'bukan-tanggal') + rec(A, 'me@example.com', '2026-12-22T23:30:00-05:00');
  assert.deepEqual(parseGitLog(out), [
    { hash: A, authorEmail: 'me@example.com', authorDate: '2026-12-23T10:00:00+07:00' },
    { hash: A, authorEmail: 'me@example.com', authorDate: '2026-12-22T23:30:00-05:00' },
  ]);
  assert.deepEqual(parseGitLog(''), []);
});

test('filterCommits: exact match case-insensitive, atau semua penulis di mode all', () => {
  const commits = [{ hash: A, authorEmail: 'me@example.com' }, { hash: B, authorEmail: 'other@example.com' }, { hash: C, authorEmail: 'ME@EXAMPLE.COM' }];
  assert.deepEqual(filterCommits(commits, { authorMode: 'emails', emails: ['me@example.com'] }).map((c) => c.hash), [A, C]);
  assert.equal(filterCommits(commits, { authorMode: 'all', emails: [] }).length, 3);
});

test('countCommitsByDay dedupe per hash dan memakai tanggal lokal', () => {
  const commits = [
    { hash: A, authorDate: new Date(2026, 11, 23, 23, 59).toISOString() },
    { hash: A, authorDate: new Date(2026, 11, 23, 1, 0).toISOString() },
    { hash: B, authorDate: new Date(2026, 11, 24, 0, 1).toISOString() },
    { hash: 'rusak', authorDate: 'bukan-tanggal' },
  ];
  assert.deepEqual(countCommitsByDay(commits, localDateKey), { '2026-12-23': 1, '2026-12-24': 1 });
});
