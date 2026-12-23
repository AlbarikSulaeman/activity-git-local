const test = require('node:test');
const assert = require('node:assert/strict');
const { localDateKey, addDays, startOfWeek, formatLongDateId } = require('../src/shared/dates');

test('localDateKey memakai tanggal lokal termasuk dekat tengah malam', () => {
  assert.equal(localDateKey(new Date(2026, 11, 23, 23, 59)), '2026-12-23');
  assert.equal(localDateKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
});

test('addDays melintasi bulan, tahun, dan kabisat', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-12-23', -52 * 7), '2025-12-24');
});

test('startOfWeek hari Minggu dan format tanggal Indonesia', () => {
  assert.equal(startOfWeek('2026-12-23'), '2026-12-20');
  assert.equal(startOfWeek('2026-12-20'), '2026-12-20');
  assert.equal(formatLongDateId('2026-12-23'), 'Rab, 23 Des 2026');
  assert.equal(formatLongDateId('2026-08-01'), 'Sab, 1 Agu 2026');
});
