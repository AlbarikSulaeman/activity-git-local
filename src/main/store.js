const fs = require('node:fs/promises');
const path = require('node:path');
const { validateConfig } = require('../shared/config');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidCache(cache) {
  if (!isPlainObject(cache)) return false;
  if (cache.version !== 1) return false;
  if (typeof cache.fingerprint !== 'string' || cache.fingerprint.length === 0) return false;
  if (!isPlainObject(cache.days)) return false;
  for (const value of Object.values(cache.days)) {
    if (!Number.isInteger(value) || value < 0) return false;
  }
  if (typeof cache.total !== 'number' || !Number.isFinite(cache.total) || cache.total < 0) return false;
  if (!Number.isInteger(cache.repoCount) || cache.repoCount < 0) return false;
  if (!Array.isArray(cache.failedRepos)) return false;
  if (typeof cache.scannedAt !== 'string') return false;
  if (typeof cache.gitAvailable !== 'boolean') return false;
  return true;
}

async function atomicWriteJson(filePath, value, fsImpl) {
  await fsImpl.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsImpl.writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await fsImpl.rename(tmpPath, filePath);
  } catch (error) {
    try {
      await fsImpl.rm(tmpPath, { force: true });
    } catch {
      // Ignore cleanup failures; surface the original write error.
    }
    throw error;
  }
}

async function readJson(filePath, fsImpl) {
  try {
    const text = await fsImpl.readFile(filePath, 'utf8');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function createStore(dataDir, { fsImpl = fs } = {}) {
  const configPath = path.join(dataDir, 'config.json');
  const cachePath = path.join(dataDir, 'cache.json');

  return {
    dataDir,
    configPath,
    cachePath,
    async readConfig() {
      const parsed = await readJson(configPath, fsImpl);
      return isPlainObject(parsed) ? parsed : null;
    },
    async writeConfig(config) {
      const validation = validateConfig(config);
      if (!validation.ok) {
        throw new Error(validation.errors.join(' '));
      }
      await atomicWriteJson(configPath, validation.value, fsImpl);
    },
    async readCache() {
      const parsed = await readJson(cachePath, fsImpl);
      return isValidCache(parsed) ? parsed : null;
    },
    async writeCache(result) {
      await atomicWriteJson(cachePath, result, fsImpl);
    },
  };
}

module.exports = { createStore };
