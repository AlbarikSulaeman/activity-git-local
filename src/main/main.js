'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  dialog,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  screen,
} = require('electron');

const { createController } = require('./controller');
const { readGlobalEmails } = require('./git');
const { scanRepos } = require('./scanner');
const { createStore } = require('./store');
const { ensureVisible, placeSettingsAbove } = require('./window-position');

const APP_USER_MODEL_ID = 'com.localactivity.widget';
const DATA_DIR_NAME = 'local-activity-widget';
const DEFAULT_ROOT = 'C:\\kuliah';
const WIDGET_SIZE = { width: 800, height: 250 };
const SETTINGS_SIZE = { width: 800, height: 560 };
const SCAN_INTERVAL_MS = 60000;
const MOVE_DEBOUNCE_MS = 300;

app.setPath('userData', path.join(app.getPath('appData'), DATA_DIR_NAME));
app.setAppUserModelId(APP_USER_MODEL_ID);

const gotSingleInstanceLock = app.requestSingleInstanceLock();

let win = null;
let tray = null;
let controller = null;
let isQuitting = false;
let ipcRegistered = false;
let scanTimer = null;
let moveTimer = null;
let pendingBounds = null;
let settingsOpen = false;
let widgetBoundsBeforeSettings = null;

function defaultRoots() {
  return fs.existsSync(DEFAULT_ROOT) ? [DEFAULT_ROOT] : [];
}

function getWindow() {
  return win && !win.isDestroyed() ? win : null;
}

function rendererState() {
  if (!controller) return null;
  return { ...controller.getState(), canAutoStart: app.isPackaged };
}

function broadcastState() {
  const current = getWindow();
  if (!current) return;
  if (!current.webContents || current.webContents.isDestroyed()) return;
  current.webContents.send('activity:state', rendererState());
}

function applyAlwaysOnTop(enabled) {
  const current = getWindow();
  if (!current) return;
  current.setAlwaysOnTop(Boolean(enabled));
}

function applyLaunchAtLogin(enabled) {
  if (!app.isPackaged || process.env.LOCAL_ACTIVITY_DISABLE_AUTOSTART === '1') return;
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: [],
    });
  } catch (error) {
    console.error('Gagal mengatur mulai saat login:', error);
  }
}

async function setAlwaysOnTopPreference(enabled) {
  const value = Boolean(enabled);
  try {
    const state = await controller.updatePrefs({ alwaysOnTop: value });
    applyAlwaysOnTop(state.config.alwaysOnTop);
  } catch (error) {
    console.error('Gagal menyimpan preferensi selalu di atas:', error);
    rebuildTrayMenu();
  }
}

async function setLaunchAtLoginPreference(enabled) {
  const value = Boolean(enabled);
  try {
    const state = await controller.updatePrefs({ launchAtLogin: value });
    applyLaunchAtLogin(state.config.launchAtLogin);
  } catch (error) {
    console.error('Gagal menyimpan preferensi mulai saat login:', error);
    rebuildTrayMenu();
  }
}

function toggleWindowVisibility() {
  const current = getWindow();
  if (!current) return;
  if (current.isVisible()) current.hide();
  else current.show();
  rebuildTrayMenu();
}

function enterSettings() {
  const current = getWindow();
  if (!current || settingsOpen) return;
  const bounds = current.getBounds();
  widgetBoundsBeforeSettings = bounds;
  settingsOpen = true;
  const workArea = screen.getDisplayMatching(bounds).workArea;
  current.setBounds(placeSettingsAbove(bounds, SETTINGS_SIZE, workArea));
}

function exitSettings() {
  const current = getWindow();
  if (!current || !settingsOpen) return;
  settingsOpen = false;
  const anchor = widgetBoundsBeforeSettings || current.getBounds();
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const position = ensureVisible(
    { x: anchor.x, y: anchor.y },
    WIDGET_SIZE,
    workAreas,
    screen.getPrimaryDisplay().workArea
  );
  current.setBounds({ x: position.x, y: position.y, ...WIDGET_SIZE });
  widgetBoundsBeforeSettings = null;
}

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;

  const state = controller ? controller.getState() : null;
  const config = state && state.config ? state.config : {};
  const current = getWindow();
  const visible = Boolean(current && current.isVisible());

  const menu = Menu.buildFromTemplate([
    {
      label: visible ? 'Sembunyikan' : 'Tampilkan',
      click: toggleWindowVisibility,
    },
    {
      label: 'Segarkan',
      click: () => {
        if (controller) void controller.refresh();
      },
    },
    { type: 'separator' },
    {
      label: 'Selalu di atas',
      type: 'checkbox',
      checked: Boolean(config.alwaysOnTop),
      click: (menuItem) => {
        void setAlwaysOnTopPreference(menuItem.checked);
      },
    },
    {
      label: 'Mulai saat login',
      type: 'checkbox',
      checked: Boolean(config.launchAtLogin),
      enabled: app.isPackaged,
      click: (menuItem) => {
        void setLaunchAtLoginPreference(menuItem.checked);
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '../../assets/tray.png')));
  tray.setToolTip('Local Activity');
  tray.on('click', toggleWindowVisibility);
  rebuildTrayMenu();
}

function isTrustedSender(event) {
  const current = getWindow();
  return Boolean(current) && event.sender === current.webContents;
}

function registerIpcHandlers() {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.handle('activity:get-state', (event) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    return rendererState();
  });

  ipcMain.handle('activity:refresh', (event) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    void controller.refresh();
    return true;
  });

  ipcMain.handle('activity:hide', (event) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    const current = getWindow();
    if (current) current.hide();
    rebuildTrayMenu();
    return true;
  });

  ipcMain.handle('activity:pick-folder', async (event) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    const current = getWindow();
    if (!current) return null;
    const result = await dialog.showOpenDialog(current, {
      title: 'Pilih folder yang dipantau',
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0] || null;
  });

  ipcMain.handle('activity:set-settings-open', (event, open) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    if (typeof open !== 'boolean') throw new Error('Status pengaturan tidak valid');
    if (open) enterSettings();
    else exitSettings();
    return true;
  });

  ipcMain.handle('activity:save-settings', async (event, payload) => {
    if (!isTrustedSender(event)) throw new Error('Pengirim IPC tidak dikenal');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, errors: ['Pengaturan tidak valid.'] };
    }

    try {
      const result = await controller.saveConfig({
        roots: payload.roots,
        authorMode: payload.authorMode,
        emails: payload.emails,
        alwaysOnTop: payload.alwaysOnTop,
        launchAtLogin: payload.launchAtLogin,
      });
      if (!result.ok) return result;

      applyAlwaysOnTop(result.state.config.alwaysOnTop);
      applyLaunchAtLogin(result.state.config.launchAtLogin);
      rebuildTrayMenu();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        errors: [`Gagal menyimpan pengaturan: ${error?.message || String(error)}`],
      };
    }
  });
}

function flushPendingBounds() {
  const bounds = pendingBounds;
  pendingBounds = null;
  if (!bounds || !controller) return;
  void controller.setWindowBounds(bounds).catch((error) => {
    console.error('Gagal menyimpan posisi jendela:', error);
  });
}

function createWindow(state) {
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const position = ensureVisible(
    state.config.windowBounds,
    WIDGET_SIZE,
    workAreas,
    screen.getPrimaryDisplay().workArea
  );

  win = new BrowserWindow({
    width: WIDGET_SIZE.width,
    height: WIDGET_SIZE.height,
    x: position.x,
    y: position.y,
    useContentSize: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    alwaysOnTop: state.config.alwaysOnTop,
    title: 'Local Activity',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  registerIpcHandlers();

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  win.once('ready-to-show', () => {
    if (!win || win.isDestroyed()) return;
    win.showInactive();
  });

  win.webContents.once('did-finish-load', () => {
    broadcastState();
    const currentState = controller.getState();
    if (!currentState.needsSettings) {
      void controller.startScan('startup');
      applyLaunchAtLogin(currentState.config.launchAtLogin);
    }
  });

  win.on('focus', () => {
    if (controller) void controller.refresh();
  });

  win.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    win.hide();
    rebuildTrayMenu();
  });

  win.on('show', () => rebuildTrayMenu());
  win.on('hide', () => rebuildTrayMenu());

  win.on('move', () => {
    if (settingsOpen) return;
    const current = getWindow();
    if (!current) return;
    const bounds = current.getBounds();
    pendingBounds = { x: bounds.x, y: bounds.y };
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      moveTimer = null;
      flushPendingBounds();
    }, MOVE_DEBOUNCE_MS);
  });

  win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

function startScanTimer() {
  if (scanTimer) clearInterval(scanTimer);
  scanTimer = setInterval(() => {
    if (controller) void controller.refresh();
  }, SCAN_INTERVAL_MS);
}

function main() {
  app.on('second-instance', () => {
    const current = getWindow();
    if (!current) return;
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
  });

  app.on('window-all-closed', () => {
    // Widget tetap hidup di tray sampai pengguna memilih "Keluar".
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (scanTimer) {
      clearInterval(scanTimer);
      scanTimer = null;
    }
    if (moveTimer) {
      clearTimeout(moveTimer);
      moveTimer = null;
    }
    if (pendingBounds) flushPendingBounds();
  });

  app
    .whenReady()
    .then(async () => {
      try {
        const store = createStore(app.getPath('userData'));
        controller = createController({
          store,
          scan: scanRepos,
          detectEmails: readGlobalEmails,
          defaultRoots: defaultRoots(),
          onUpdate: () => {
            broadcastState();
            rebuildTrayMenu();
          },
        });

        const state = await controller.init();
        createWindow(state);
        createTray();
        startScanTimer();
      } catch (error) {
        console.error('Gagal memulai Local Activity:', error);
        app.quit();
      }
    })
    .catch((error) => {
      console.error('Gagal menunggu Electron siap:', error);
      app.quit();
    });
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  main();
}
