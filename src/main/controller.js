const { validateConfig, normalizeConfig, configFingerprint } = require('../shared/config');
const { localDateKey } = require('../shared/dates');
const { buildCalendarView } = require('../shared/heatmap');
const { scanRepos } = require('./scanner');

const GIT_ERROR = 'Git tidak ditemukan. Pastikan Git terpasang dan ada di PATH.';

function isAbortError(error, signal) {
  return Boolean(signal?.aborted) || error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

function metaFromResult(result) {
  return {
    repoCount: result.repoCount,
    failedRepos: Array.isArray(result.failedRepos) ? result.failedRepos.map((repo) => ({ ...repo })) : [],
    scannedAt: result.scannedAt,
    gitAvailable: result.gitAvailable,
  };
}

function createController({
  store,
  scan = scanRepos,
  detectEmails,
  defaultRoots = [],
  now = () => new Date(),
  onUpdate = () => {},
}) {
  let generation = 0;
  let activeAbort = null;
  let scanPromise = null;

  const initialConfig = normalizeConfig({
    roots: defaultRoots,
    authorMode: 'emails',
    emails: [],
    alwaysOnTop: true,
    launchAtLogin: true,
    windowBounds: null,
  });

  const state = {
    config: initialConfig,
    needsSettings: true,
    scanning: false,
    pendingRescan: false,
    view: null,
    meta: null,
    error: null,
  };

  function getState() {
    return { ...state };
  }

  function emit() {
    onUpdate(getState());
  }

  function applyView(result) {
    state.view = buildCalendarView(result.days, localDateKey(now()));
    state.meta = metaFromResult(result);
    state.error = null;
  }

  async function init() {
    const raw = await store.readConfig();
    const stored = validateConfig(raw);

    state.scanning = false;
    state.pendingRescan = false;
    state.view = null;
    state.meta = null;
    state.error = null;

    if (stored.ok) {
      state.config = stored.value;
      state.needsSettings = false;

      const cache = await store.readCache();
      if (cache && cache.fingerprint === configFingerprint(state.config)) {
        applyView(cache);
      }
    } else {
      let emails = [];
      if (typeof detectEmails === 'function') {
        try {
          const detected = await detectEmails();
          if (Array.isArray(detected)) emails = detected;
        } catch {
          emails = [];
        }
      }

      const config = normalizeConfig({
        roots: defaultRoots,
        authorMode: 'emails',
        emails,
        alwaysOnTop: true,
        launchAtLogin: true,
        windowBounds: null,
      });
      state.config = config;
      const configValidation = validateConfig(config);
      state.needsSettings = !configValidation.ok;

      if (configValidation.ok) {
        await store.writeConfig(configValidation.value);
      }
    }

    emit();
    return getState();
  }

  function startScan(reason = 'manual') {
    if (state.needsSettings) return Promise.resolve();

    if (state.scanning) {
      state.pendingRescan = true;
      emit();
      return scanPromise || Promise.resolve();
    }

    const token = ++generation;
    const abort = new AbortController();
    activeAbort = abort;
    state.scanning = true;
    emit();

    const configSnapshot = state.config;

    const promise = (async () => {
      try {
        const result = await scan(configSnapshot, { signal: abort.signal, reason });
        if (token !== generation) return;

        if (!result || result.gitAvailable === false) {
          state.error = GIT_ERROR;
          state.view = null;
          state.meta = null;
        } else {
          applyView(result);
          try {
            await store.writeCache(result);
          } catch {
            // Cache write failures must not break the UI state.
          }
        }
      } catch (error) {
        if (token !== generation) return;
        if (!isAbortError(error, abort.signal)) {
          state.error = `Scan gagal: ${error?.message || String(error)}`;
        }
      } finally {
        if (token === generation) {
          state.scanning = false;
          emit();
          if (state.pendingRescan) {
            state.pendingRescan = false;
            startScan('pending');
          }
        }
      }
    })();

    scanPromise = promise;
    return promise;
  }

  function refresh() {
    return startScan('manual');
  }

  async function saveConfig(raw) {
    const validation = validateConfig(raw);
    if (!validation.ok) return { ok: false, errors: validation.errors };

    try {
      await store.writeConfig(validation.value);
    } catch (error) {
      return {
        ok: false,
        errors: [`Gagal menyimpan pengaturan: ${error?.message || String(error)}`],
      };
    }

    generation += 1;
    if (activeAbort) activeAbort.abort();
    state.scanning = false;
    state.pendingRescan = false;
    activeAbort = null;
    scanPromise = null;
    state.config = validation.value;
    state.view = null;
    state.meta = null;
    state.error = null;
    state.needsSettings = false;
    emit();

    startScan('config');
    return { ok: true, state: getState() };
  }

  async function updatePrefs(patch = {}) {
    const next = { ...state.config };
    if (typeof patch.alwaysOnTop === 'boolean') next.alwaysOnTop = patch.alwaysOnTop;
    if (typeof patch.launchAtLogin === 'boolean') next.launchAtLogin = patch.launchAtLogin;

    const config = normalizeConfig(next);
    await store.writeConfig(config);
    state.config = config;
    emit();
    return getState();
  }

  async function setWindowBounds(bounds = {}) {
    const { x, y } = bounds || {};
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const config = normalizeConfig({
      ...state.config,
      windowBounds: { x: Math.round(x), y: Math.round(y) },
    });
    await store.writeConfig(config);
    state.config = config;
  }

  return {
    init,
    getState,
    startScan,
    refresh,
    saveConfig,
    updatePrefs,
    setWindowBounds,
  };
}

module.exports = { createController };
