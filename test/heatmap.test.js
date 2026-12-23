const test = require('node:test');
const assert = require('node:assert/strict');
const { levelForCount, buildCalendarView } = require('../src/shared/heatmap');

test('levelForCount memakai kuartil dari max', () => {
  assert.equal(levelForCount(0, 10), 0);
  assert.equal(levelForCount(1, 10), 1);
  assert.equal(levelForCount(3, 10), 2);
  assert.equal(levelForCount(5, 10), 2);
  assert.equal(levelForCount(6, 10), 3);
  assert.equal(levelForCount(10, 10), 4);
  assert.equal(levelForCount(3, 0), 0);
});

test('grid 53 minggu, mulai Minggu, sel masa depan redup tanpa tooltip', () => {
  const days = { '2025-12-20': 99, '2025-12-21': 2, '2026-12-23': 5, '2026-12-24': 100 };
  const v = buildCalendarView(days, '2026-12-23');
  assert.equal(v.startDate, '2025-12-21');
  assert.equal(v.endDate, '2026-12-26');
  assert.equal(v.cells.length, 371);
  assert.equal(v.total, 7);
  assert.equal(v.max, 5);
  assert.deepEqual({ date: v.cells[0].date, row: v.cells[0].row, column: v.cells[0].column, count: v.cells[0].count }, { date: '2025-12-21', row: 0, column: 0, count: 2 });
  const today = v.cells.find((c) => c.isToday);
  assert.deepEqual({ date: today.date, row: today.row, column: today.column, count: today.count, level: today.level }, { date: '2026-12-23', row: 3, column: 52, count: 5, level: 4 });
  const future = v.cells.filter((c) => c.inFuture);
  assert.equal(future.length, 3);
  assert.ok(future.every((c) => c.count === 0 && c.level === 0 && c.tooltip === ''));
});

test('tooltip dan label bulan Indonesia', () => {
  const v = buildCalendarView({ '2026-12-23': 3 }, '2026-12-23');
  assert.equal(v.cells.find((c) => c.date === '2026-12-23').tooltip, 'Rab, 23 Des 2026 · 3 commit');
  assert.equal(v.cells.find((c) => c.date === '2026-12-22').tooltip, 'Sel, 22 Des 2026 · Tidak ada commit');
  assert.deepEqual(v.monthLabels[0], { column: 0, label: 'Des' });
  assert.ok(v.monthLabels.some((m) => m.column === 1 && m.label === 'Jan'));
  assert.equal(v.monthLabels.at(-1).label, 'Des');
  assert.deepEqual(v.weekdayLabels.map((w) => w.label), ['Sen', 'Rab', 'Jum']);
});
