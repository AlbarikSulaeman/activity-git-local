const path = require('node:path');
const crypto = require('node:crypto');

const CONFIG_VERSION = 1;

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;
const DRIVE_ROOT_RE = /^[a-zA-Z]:\\$/;

function normalizeRoot(root) {
  let value = root.trim();
  if (!value) return '';
  value = path.win32.normalize(value);
  if (value.length > 1 && value.endsWith('\\') && !DRIVE_ROOT_RE.test(value)) {
    value = value.slice(0, -1);
  }
  return value;
}

function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  const roots = [];
  const seenRoots = new Set();
  if (Array.isArray(input.roots)) {
    for (const item of input.roots) {
      if (typeof item !== 'string') continue;
      const root = normalizeRoot(item);
      if (!root) continue;
      const key = root.toLowerCase();
      if (seenRoots.has(key)) continue;
      seenRoots.add(key);
      roots.push(root);
    }
  }

  const emails = [];
  const seenEmails = new Set();
  if (Array.isArray(input.emails)) {
    for (const item of input.emails) {
      if (typeof item !== 'string') continue;
      const email = item.trim().toLowerCase();
      if (!email || seenEmails.has(email)) continue;
      seenEmails.add(email);
      emails.push(email);
    }
  }

  const authorMode = input.authorMode === 'all' ? 'all' : 'emails';

  let windowBounds = null;
  const bounds = input.windowBounds;
  if (
    bounds &&
    typeof bounds === 'object' &&
    !Array.isArray(bounds) &&
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y)
  ) {
    windowBounds = { x: Math.round(bounds.x), y: Math.round(bounds.y) };
  }

  return {
    version: CONFIG_VERSION,
    roots,
    authorMode,
    emails,
    alwaysOnTop: typeof input.alwaysOnTop === 'boolean' ? input.alwaysOnTop : true,
    launchAtLogin: typeof input.launchAtLogin === 'boolean' ? input.launchAtLogin : true,
    windowBounds,
  };
}

function validateConfig(raw) {
  const value = normalizeConfig(raw);
  const errors = [];

  if (value.roots.length === 0) {
    errors.push('Minimal satu folder harus dipilih.');
  } else {
    for (const root of value.roots) {
      if (!path.win32.isAbsolute(root)) {
        errors.push(`Folder tidak valid: ${root}`);
      }
    }
  }

  if (value.authorMode === 'emails') {
    if (value.emails.length === 0) {
      errors.push('Minimal satu email penulis harus diisi.');
    } else {
      for (const email of value.emails) {
        if (!EMAIL_RE.test(email)) {
          errors.push(`Format email tidak valid: ${email}`);
        }
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value };
}

function configFingerprint(config) {
  const normalized = normalizeConfig(config);
  const payload = {
    roots: normalized.roots.map((root) => root.toLowerCase()).sort(),
    authorMode: normalized.authorMode,
    emails: normalized.emails.map((email) => email.toLowerCase()).sort(),
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

module.exports = {
  CONFIG_VERSION,
  normalizeConfig,
  validateConfig,
  configFingerprint,
};
