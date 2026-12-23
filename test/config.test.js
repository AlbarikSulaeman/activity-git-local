const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeConfig, validateConfig, configFingerprint } = require('../src/shared/config');

const valid = { roots: ['C:\\kuliah'], authorMode: 'emails', emails: ['me@example.com'] };

test('defaults untuk config kosong', () => {
  assert.deepEqual(normalizeConfig({}), {
    version: 1, roots: [], authorMode: 'emails', emails: [],
    alwaysOnTop: true, launchAtLogin: true, windowBounds: null,
  });
});

test('normalisasi root dan email: trim, dedupe, lowercase, trailing slash', () => {
  const c = normalizeConfig({ roots: [' C:\\kuliah\\ ', 'c:\\KULIAH', 'D:\\repo lain\\'], emails: [' Me@Example.com ', 'me@example.com'] });
  assert.deepEqual(c.roots, ['C:\\kuliah', 'D:\\repo lain']);
  assert.deepEqual(c.emails, ['me@example.com']);
});

test('windowBounds tidak valid menjadi null, valid dibulatkan', () => {
  assert.equal(normalizeConfig({ windowBounds: { x: 'a', y: 2 } }).windowBounds, null);
  assert.deepEqual(normalizeConfig({ windowBounds: { x: 10.6, y: 20.2 } }).windowBounds, { x: 11, y: 20 });
});

test('validasi menolak folder kosong, path relatif, email kosong/tidak valid', () => {
  assert.deepEqual(validateConfig({ roots: [], authorMode: 'emails', emails: ['me@example.com'] }).errors, ['Minimal satu folder harus dipilih.']);
  assert.deepEqual(validateConfig({ roots: ['relatif'], authorMode: 'emails', emails: ['me@example.com'] }).errors, ['Folder tidak valid: relatif']);
  assert.deepEqual(validateConfig({ roots: ['C:\\kuliah'], authorMode: 'emails', emails: [] }).errors, ['Minimal satu email penulis harus diisi.']);
  assert.deepEqual(validateConfig({ roots: ['C:\\kuliah'], authorMode: 'emails', emails: ['bukan-email'] }).errors, ['Format email tidak valid: bukan-email']);
  assert.equal(validateConfig(valid).ok, true);
});

test('mode all boleh tanpa email', () => {
  assert.equal(validateConfig({ roots: ['C:\\kuliah'], authorMode: 'all', emails: [] }).ok, true);
});

test('fingerprint stabil terhadap urutan/case dan berubah saat folder, mode, atau email berubah', () => {
  const a = configFingerprint(normalizeConfig(valid));
  assert.equal(a, configFingerprint(normalizeConfig({ ...valid, emails: ['ME@example.com'] })));
  assert.equal(
    configFingerprint(normalizeConfig({ ...valid, roots: ['C:\\lain', 'C:\\kuliah'] })),
    configFingerprint(normalizeConfig({ ...valid, roots: ['C:\\kuliah', 'C:\\lain'] }))
  );
  assert.notEqual(a, configFingerprint(normalizeConfig({ ...valid, roots: ['C:\\lain'] })));
  assert.notEqual(a, configFingerprint(normalizeConfig({ ...valid, authorMode: 'all' })));
  assert.notEqual(a, configFingerprint(normalizeConfig({ ...valid, emails: ['other@example.com'] })));
  assert.equal(a, configFingerprint(normalizeConfig({ ...valid, alwaysOnTop: false, windowBounds: { x: 1, y: 2 } })));
});
