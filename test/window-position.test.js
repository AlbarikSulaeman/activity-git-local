const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultPosition, ensureVisible, placeSettingsAbove } = require('../src/main/window-position');

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const secondary = { x: 1920, y: 0, width: 1920, height: 1040 };
const size = { width: 800, height: 250 };

test('defaultPosition di kanan bawah area kerja', () => {
  assert.deepEqual(defaultPosition(primary, size), { x: 1096, y: 766 });
});

test('posisi tersimpan di monitor sekunder dipertahankan', () => {
  assert.deepEqual(ensureVisible({ x: 2000, y: 100 }, size, [primary, secondary], primary), { x: 2000, y: 100 });
});

test('monitor lama sudah tidak ada kembali ke posisi default', () => {
  assert.deepEqual(ensureVisible({ x: 2500, y: 100 }, size, [primary], primary), { x: 1096, y: 766 });
});

test('posisi sebagian keluar layar di-clamp ke dalam area kerja', () => {
  assert.deepEqual(ensureVisible({ x: 1800, y: 900 }, size, [primary], primary), { x: 1120, y: 790 });
});

test('settings tumbuh ke atas dengan tepi bawah tetap, lalu clamp di atas', () => {
  const settings = { width: 800, height: 560 };
  assert.deepEqual(
    placeSettingsAbove({ x: 1096, y: 766, width: 800, height: 250 }, settings, primary),
    { x: 1096, y: 456, width: 800, height: 560 }
  );
  assert.deepEqual(
    placeSettingsAbove({ x: 100, y: 0, width: 800, height: 250 }, settings, primary),
    { x: 100, y: 0, width: 800, height: 560 }
  );
});
