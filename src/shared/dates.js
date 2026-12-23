const MONTH_LABELS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WEEKDAY_LABELS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function parseKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
}

function utcDate(key) {
  const { year, month, day } = parseKey(key);
  return new Date(Date.UTC(year, month - 1, day));
}

function keyFromUtcDate(date) {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function localDateKey(date) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function addDays(key, n) {
  const date = utcDate(key);
  return keyFromUtcDate(new Date(date.getTime() + n * DAY_MS));
}

function startOfWeek(key) {
  const day = utcDate(key).getUTCDay();
  return addDays(key, -day);
}

function formatLongDateId(key) {
  const date = utcDate(key);
  const weekday = WEEKDAY_LABELS_ID[date.getUTCDay()];
  const month = MONTH_LABELS_ID[date.getUTCMonth()];
  return `${weekday}, ${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`;
}

module.exports = {
  MONTH_LABELS_ID,
  WEEKDAY_LABELS_ID,
  localDateKey,
  addDays,
  startOfWeek,
  formatLongDateId,
};
