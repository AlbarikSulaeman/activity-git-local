'use strict';

const api = window.localActivity;
const formatInt = new Intl.NumberFormat('id-ID');
const timeFormatter = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

const WEEKS = 53;
const DAYS = 7;

const totalLabel = document.getElementById('total-label');
const metaLabel = document.getElementById('meta-label');
const grid = document.getElementById('grid');
const monthLabels = document.getElementById('month-labels');
const weekdayLabels = document.getElementById('weekday-labels');
const chartMessage = document.getElementById('chart-message');
const chartMessageText = document.getElementById('chart-message-text');
const retryBtn = document.getElementById('retry-btn');
const scanStatus = document.getElementById('scan-status');
const warningBtn = document.getElementById('warning-btn');
const tooltip = document.getElementById('tooltip');
const card = document.querySelector('.card');
const refreshBtn = document.getElementById('refresh-btn');
const settingsBtn = document.getElementById('settings-btn');
const closeBtn = document.getElementById('close-btn');
const widgetView = document.getElementById('widget-view');
const settingsView = document.getElementById('settings-view');
const settingsForm = document.getElementById('settings-form');
const rootsList = document.getElementById('roots-list');
const addFolderBtn = document.getElementById('add-folder-btn');
const authorModeEmails = document.getElementById('author-mode-emails');
const authorModeAll = document.getElementById('author-mode-all');
const emailField = document.getElementById('email-field');
const emailsInput = document.getElementById('emails-input');
const alwaysOnTopInput = document.getElementById('always-on-top-input');
const launchAtLoginInput = document.getElementById('launch-at-login-input');
const launchAtLoginHint = document.getElementById('launch-at-login-hint');
const formError = document.getElementById('form-error');
const cancelSettingsBtn = document.getElementById('cancel-settings-btn');
const saveSettingsBtn = document.getElementById('save-settings-btn');

let latestState = null;
let settingsOpen = false;
let draft = null;
let saving = false;

function hideTooltip() {
  tooltip.hidden = true;
  tooltip.textContent = '';
  tooltip.style.left = '';
  tooltip.style.top = '';
}

function positionTooltip(cell) {
  const cardRect = card.getBoundingClientRect();
  const originLeft = cardRect.left + card.clientLeft;
  const originTop = cardRect.top + card.clientTop;
  const areaWidth = card.clientWidth;
  const areaHeight = card.clientHeight;
  const cellRect = cell.getBoundingClientRect();
  const tipRect = tooltip.getBoundingClientRect();

  let left = cellRect.left + cellRect.width / 2 - tipRect.width / 2 - originLeft;
  const minLeft = 8;
  const maxLeft = Math.max(minLeft, areaWidth - tipRect.width - 8);
  left = Math.min(Math.max(left, minLeft), maxLeft);

  const gap = 6;
  let top = cellRect.top - originTop - tipRect.height - gap;
  if (top < 4) top = cellRect.bottom - originTop + gap;
  const maxTop = Math.max(4, areaHeight - tipRect.height - 4);
  top = Math.min(Math.max(top, 4), maxTop);

  tooltip.style.left = `${Math.round(left)}px`;
  tooltip.style.top = `${Math.round(top)}px`;
}

function showTooltip(cell) {
  const text = cell.dataset.tooltip;
  if (!text) {
    hideTooltip();
    return;
  }
  tooltip.textContent = text;
  tooltip.hidden = false;
  positionTooltip(cell);
}

function findCell(target) {
  if (!(target instanceof Element)) return null;
  const cell = target.closest('.cell');
  return cell && grid.contains(cell) ? cell : null;
}

function renderHeader(state, view, meta) {
  if (view) {
    totalLabel.textContent = `${formatInt.format(view.total)} commit dalam setahun terakhir`;
  } else if (state.scanning) {
    totalLabel.textContent = 'Memindai commit lokal…';
  } else {
    totalLabel.textContent = 'Belum ada data';
  }

  metaLabel.textContent = meta ? `${meta.repoCount} repo` : '';
}

function renderGrid(view) {
  grid.replaceChildren();

  if (!view || !Array.isArray(view.cells)) {
    grid.setAttribute('aria-label', 'Heatmap aktivitas commit belum tersedia');
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const cell of view.cells) {
    const el = document.createElement('div');
    el.className = `cell level-${cell.level}`;
    if (cell.inFuture) el.classList.add('future');
    if (cell.isToday) el.classList.add('today');
    if (!cell.inFuture) el.dataset.tooltip = cell.tooltip || '';
    fragment.appendChild(el);
  }
  grid.appendChild(fragment);
  grid.setAttribute(
    'aria-label',
    `Heatmap aktivitas commit: ${formatInt.format(view.total)} commit dalam setahun terakhir`
  );
}

function renderAxisLabels(view) {
  monthLabels.replaceChildren();
  const monthSpans = [];
  for (let i = 0; i < WEEKS; i++) {
    const span = document.createElement('span');
    monthSpans.push(span);
    monthLabels.appendChild(span);
  }
  if (view && Array.isArray(view.monthLabels)) {
    for (const month of view.monthLabels) {
      const target = monthSpans[month.column];
      if (target) target.textContent = month.label;
    }
  }

  weekdayLabels.replaceChildren();
  const weekdaySpans = [];
  for (let i = 0; i < DAYS; i++) {
    const span = document.createElement('span');
    weekdaySpans.push(span);
    weekdayLabels.appendChild(span);
  }
  if (view && Array.isArray(view.weekdayLabels)) {
    for (const day of view.weekdayLabels) {
      const target = weekdaySpans[day.row];
      if (target) target.textContent = day.label;
    }
  }
}

function renderOverlay(state, view) {
  let message = '';
  let showRetry = false;

  if (state.error) {
    message = String(state.error);
    showRetry = true;
  } else if (!view && state.scanning) {
    message = 'Memindai commit lokal…';
  } else if (!view && state.needsSettings) {
    message = 'Atur folder dan penulis untuk mulai.';
  } else if (view && view.total === 0) {
    message = 'Belum ada commit di rentang ini';
  }

  if (message) {
    chartMessageText.textContent = message;
    retryBtn.hidden = !showRetry;
    chartMessage.hidden = false;
  } else {
    chartMessage.hidden = true;
    chartMessageText.textContent = '';
    retryBtn.hidden = true;
  }
}

function renderStatus(state, meta) {
  document.body.classList.toggle('is-scanning', Boolean(state.scanning));

  if (state.scanning) {
    scanStatus.textContent = 'Memperbarui…';
  } else if (meta && meta.scannedAt) {
    const scannedDate = new Date(meta.scannedAt);
    if (Number.isNaN(scannedDate.getTime())) {
      scanStatus.textContent = '';
    } else {
      scanStatus.textContent = `Diperbarui ${timeFormatter.format(scannedDate)}`;
    }
  } else {
    scanStatus.textContent = '';
  }

  const failedRepos = meta && Array.isArray(meta.failedRepos) ? meta.failedRepos : [];
  warningBtn.setAttribute('aria-label', 'Sebagian repo gagal dipindai');
  if (failedRepos.length > 0) {
    warningBtn.hidden = false;
    warningBtn.title = failedRepos.map((repo) => `${repo.name}: ${repo.reason}`).join('\n');
  } else {
    warningBtn.hidden = true;
    warningBtn.removeAttribute('title');
  }
}

function renderWidget(state) {
  const current = state && typeof state === 'object' ? state : {};
  const view = current.view || null;
  const meta = current.meta || null;

  hideTooltip();
  renderHeader(current, view, meta);
  renderGrid(view);
  renderAxisLabels(view);
  renderOverlay(current, view);
  renderStatus(current, meta);
}

function buildDraft(config) {
  return {
    roots: [...config.roots],
    authorMode: config.authorMode,
    emails: [...config.emails],
    alwaysOnTop: config.alwaysOnTop,
    launchAtLogin: config.launchAtLogin,
  };
}

function updateEmailVisibility() {
  emailField.hidden = !authorModeEmails.checked;
}

function renderRoots() {
  rootsList.replaceChildren();
  if (!draft || draft.roots.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Belum ada folder. Klik "Tambah folder".';
    rootsList.appendChild(empty);
    return;
  }

  for (const [index, root] of draft.roots.entries()) {
    const row = document.createElement('div');
    row.className = 'root-row';
    const label = document.createElement('span');
    label.textContent = root;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn small';
    remove.textContent = 'Hapus';
    remove.setAttribute('aria-label', `Hapus folder ${root}`);
    remove.addEventListener('click', () => {
      draft.roots.splice(index, 1);
      renderRoots();
    });
    row.append(label, remove);
    rootsList.appendChild(row);
  }
}

function openSettings() {
  if (settingsOpen || !latestState || !latestState.config) return;
  settingsOpen = true;
  saving = false;
  draft = buildDraft(latestState.config);

  authorModeEmails.checked = draft.authorMode === 'emails';
  authorModeAll.checked = draft.authorMode === 'all';
  emailsInput.value = draft.emails.join('\n');
  alwaysOnTopInput.checked = draft.alwaysOnTop;
  launchAtLoginInput.checked = draft.launchAtLogin;
  launchAtLoginInput.disabled = latestState.canAutoStart === false;
  launchAtLoginHint.hidden = latestState.canAutoStart !== false;
  cancelSettingsBtn.disabled = Boolean(latestState.needsSettings);
  saveSettingsBtn.disabled = false;
  formError.hidden = true;
  formError.textContent = '';

  widgetView.hidden = true;
  settingsView.hidden = false;
  renderRoots();
  updateEmailVisibility();
  api.setSettingsOpen(true).catch((error) => {
    console.error('Gagal membuka pengaturan:', error);
  });
}

function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  saving = false;
  draft = null;
  settingsView.hidden = true;
  widgetView.hidden = false;
  api.setSettingsOpen(false).catch((error) => {
    console.error('Gagal menutup pengaturan:', error);
  });
  renderWidget(latestState);
}

async function saveSettings() {
  if (saving || !draft) return;
  saving = true;
  saveSettingsBtn.disabled = true;
  formError.hidden = true;
  formError.textContent = '';

  const payload = {
    roots: [...draft.roots],
    authorMode: authorModeEmails.checked ? 'emails' : 'all',
    emails: emailsInput.value
      .split(/\r?\n/)
      .map((email) => email.trim())
      .filter(Boolean),
    alwaysOnTop: alwaysOnTopInput.checked,
    launchAtLogin: launchAtLoginInput.checked,
  };

  try {
    const result = await api.saveSettings(payload);
    if (!result || !result.ok) {
      const errors = result && Array.isArray(result.errors)
        ? result.errors
        : ['Gagal menyimpan pengaturan.'];
      formError.textContent = errors.join('\n');
      formError.hidden = false;
      return;
    }
    closeSettings();
  } catch (error) {
    formError.textContent = `Gagal menyimpan pengaturan: ${error?.message || String(error)}`;
    formError.hidden = false;
  } finally {
    saving = false;
    if (settingsOpen) saveSettingsBtn.disabled = false;
  }
}

function handleState(state) {
  latestState = state;
  renderWidget(state);
  if (state.needsSettings && !settingsOpen) {
    openSettings();
  } else if (settingsOpen) {
    cancelSettingsBtn.disabled = Boolean(state.needsSettings);
  }
}

grid.addEventListener('pointerover', (event) => {
  const cell = findCell(event.target);
  if (!cell) return;
  showTooltip(cell);
});

grid.addEventListener('pointerout', (event) => {
  const cell = findCell(event.target);
  if (!cell) return;
  const related = event.relatedTarget;
  if (related instanceof Node && cell.contains(related)) return;
  hideTooltip();
});

refreshBtn.addEventListener('click', () => {
  if (!api) return;
  api.refresh().catch((error) => console.error('Gagal menyegarkan data:', error));
});

retryBtn.addEventListener('click', () => {
  if (!api) return;
  api.refresh().catch((error) => console.error('Gagal menyegarkan data:', error));
});

closeBtn.addEventListener('click', () => {
  if (!api) return;
  api.hide().catch((error) => console.error('Gagal menyembunyikan widget:', error));
});

settingsBtn.addEventListener('click', openSettings);

addFolderBtn.addEventListener('click', async () => {
  if (!draft) return;
  addFolderBtn.disabled = true;
  try {
    const folder = await api.pickFolder();
    if (folder && !draft.roots.some((root) => root.toLowerCase() === folder.toLowerCase())) {
      draft.roots.push(folder);
      renderRoots();
    }
  } catch (error) {
    console.error('Gagal memilih folder:', error);
  } finally {
    addFolderBtn.disabled = false;
  }
});

authorModeEmails.addEventListener('change', updateEmailVisibility);
authorModeAll.addEventListener('change', updateEmailVisibility);

cancelSettingsBtn.addEventListener('click', () => {
  if (!latestState || latestState.needsSettings) return;
  closeSettings();
});

settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void saveSettings();
});

if (api) {
  api.onState(handleState);
  api
    .getState()
    .then(handleState)
    .catch((error) => console.error('Gagal memuat state:', error));
} else {
  console.error('API localActivity tidak tersedia');
}
