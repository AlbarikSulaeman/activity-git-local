const {
  MONTH_LABELS_ID,
  WEEKDAY_LABELS_ID,
  addDays,
  startOfWeek,
  formatLongDateId,
} = require('./dates');

const WEEKS = 53;
const ROWS = 7;
const WEEKDAY_LABEL_ROWS = [1, 3, 5];

function normalizeCount(value) {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function levelForCount(count, max) {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (!Number.isFinite(max) || max <= 0) return 0;
  const level = Math.ceil((count / max) * 4);
  return Math.min(4, Math.max(1, level));
}

function countForDate(daysByDate, date) {
  if (!daysByDate || typeof daysByDate !== 'object') return 0;
  if (!Object.prototype.hasOwnProperty.call(daysByDate, date)) return 0;
  return normalizeCount(daysByDate[date]);
}

function tooltipFor(date, count) {
  return count > 0
    ? `${formatLongDateId(date)} · ${count} commit`
    : `${formatLongDateId(date)} · Tidak ada commit`;
}

function buildCalendarView(daysByDate, todayKey) {
  const weekStart = startOfWeek(todayKey);
  const startDate = addDays(weekStart, -52 * ROWS);
  const endDate = addDays(weekStart, ROWS - 1);

  const cells = [];
  let total = 0;
  let max = 0;

  for (let column = 0; column < WEEKS; column++) {
    for (let row = 0; row < ROWS; row++) {
      const date = addDays(startDate, column * ROWS + row);
      const inFuture = date > todayKey;
      const isToday = date === todayKey;
      const count = inFuture ? 0 : countForDate(daysByDate, date);
      if (!inFuture) {
        total += count;
        if (count > max) max = count;
      }
      cells.push({
        date,
        count,
        level: 0,
        inFuture,
        isToday,
        column,
        row,
        tooltip: '',
      });
    }
  }

  for (const cell of cells) {
    if (cell.inFuture) continue;
    cell.level = levelForCount(cell.count, max);
    cell.tooltip = tooltipFor(cell.date, cell.count);
  }

  const monthLabels = [];
  for (let column = 0; column < WEEKS; column++) {
    if (column === 0) {
      monthLabels.push({ column, label: MONTH_LABELS_ID[Number(startDate.slice(5, 7)) - 1] });
      continue;
    }
    for (let row = 0; row < ROWS; row++) {
      const date = addDays(startDate, column * ROWS + row);
      if (date.slice(8, 10) === '01') {
        monthLabels.push({ column, label: MONTH_LABELS_ID[Number(date.slice(5, 7)) - 1] });
        break;
      }
    }
  }

  return {
    today: todayKey,
    startDate,
    endDate,
    total,
    max,
    weeks: WEEKS,
    cells,
    monthLabels,
    weekdayLabels: WEEKDAY_LABEL_ROWS.map((row) => ({ row, label: WEEKDAY_LABELS_ID[row] })),
  };
}

module.exports = {
  levelForCount,
  buildCalendarView,
};
