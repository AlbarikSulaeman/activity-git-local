const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_DEPTH = 6;
const IGNORED_DIRS = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'target',
  'venv',
  '.venv',
  '__pycache__',
]);

async function hasGitEntry(dir) {
  try {
    await fs.lstat(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

async function walk(dir, depth, found) {
  if (await hasGitEntry(dir)) {
    const resolved = path.resolve(dir);
    found.set(resolved.toLowerCase(), resolved);
    return;
  }
  if (depth >= MAX_DEPTH) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
    await walk(path.join(dir, entry.name), depth + 1, found);
  }
}

async function discoverRepos(roots) {
  const found = new Map();
  for (const root of Array.isArray(roots) ? roots : []) {
    if (typeof root !== 'string' || root.length === 0) continue;
    await walk(path.resolve(root), 0, found);
  }
  return [...found.values()].sort();
}

module.exports = { MAX_DEPTH, IGNORED_DIRS, discoverRepos };
