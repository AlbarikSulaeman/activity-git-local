'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'assets');
const ICON_PNG = path.join(ASSETS_DIR, 'icon.png');
const TRAY_PNG = path.join(ASSETS_DIR, 'tray.png');
const ICON_ICO = path.join(ASSETS_DIR, 'icon.ico');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ICO_SIZES = [16, 32, 48, 64, 128, 256];
const ICO_HEADER_PREFIX = Buffer.from([0x00, 0x00, 0x01, 0x00, 0x06, 0x00]);

const BACKGROUND = [0x0d, 0x11, 0x17];
const BORDER = [0x30, 0x36, 0x3d];
const LEVEL_COLORS = [
  [0x16, 0x1b, 0x22],
  [0x0e, 0x44, 0x29],
  [0x00, 0x6d, 0x32],
  [0x26, 0xa6, 0x41],
  [0x39, 0xd3, 0x53],
];

// Pola 5x4 sel ala kontribusi GitHub (nilai 0..4).
const PATTERN = [
  [0, 1, 1, 2, 1],
  [1, 2, 3, 2, 0],
  [1, 3, 4, 3, 2],
  [0, 2, 3, 1, 2],
];

const SUPERSAMPLE = 4;

function insideRoundedRect(px, py, x, y, width, height, radius) {
  if (px < x || py < y || px > x + width || py > y + height) return false;
  const r = Math.min(radius, width / 2, height / 2);
  const cx = Math.min(Math.max(px, x + r), x + width - r);
  const cy = Math.min(Math.max(py, y + r), y + height - r);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function fillRoundedRect(buffer, hiSize, x, y, width, height, radius, color) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(hiSize, Math.ceil(x + width));
  const y1 = Math.min(hiSize, Math.ceil(y + height));
  const [r, g, b] = color;

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      if (!insideRoundedRect(px + 0.5, py + 0.5, x, y, width, height, radius)) continue;
      const offset = (py * hiSize + px) * 4;
      buffer[offset] = r;
      buffer[offset + 1] = g;
      buffer[offset + 2] = b;
      buffer[offset + 3] = 0xff;
    }
  }
}

function renderHighRes(size) {
  const hiSize = size * SUPERSAMPLE;
  const scale = hiSize / 256;
  const buffer = new Uint8Array(hiSize * hiSize * 4);

  const outerRadius = 56 * scale;
  const borderWidth = Math.max(SUPERSAMPLE, 3 * scale);
  fillRoundedRect(buffer, hiSize, 0, 0, hiSize, hiSize, outerRadius, BORDER);
  fillRoundedRect(
    buffer,
    hiSize,
    borderWidth,
    borderWidth,
    hiSize - borderWidth * 2,
    hiSize - borderWidth * 2,
    Math.max(0, outerRadius - borderWidth),
    BACKGROUND
  );

  const cols = PATTERN[0].length;
  const rows = PATTERN.length;
  const inset = 52 * scale;
  const gapRatio = 0.22;
  const areaW = hiSize - inset * 2;
  const areaH = hiSize - inset * 2;
  const cellW = areaW / (cols + (cols - 1) * gapRatio);
  const cellH = areaH / (rows + (rows - 1) * gapRatio);
  const cell = Math.min(cellW, cellH);
  const gap = cell * gapRatio;
  const gridW = cols * cell + (cols - 1) * gap;
  const gridH = rows * cell + (rows - 1) * gap;
  const originX = (hiSize - gridW) / 2;
  const originY = (hiSize - gridH) / 2;
  const cellRadius = cell * 0.22;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const level = PATTERN[row][col];
      fillRoundedRect(
        buffer,
        hiSize,
        originX + col * (cell + gap),
        originY + row * (cell + gap),
        cell,
        cell,
        cellRadius,
        LEVEL_COLORS[level]
      );
    }
  }

  return buffer;
}

function downsample(highRes, hiSize, size) {
  const out = Buffer.alloc(size * size * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const offset = ((y * SUPERSAMPLE + sy) * hiSize + (x * SUPERSAMPLE + sx)) * 4;
          const alpha = highRes[offset + 3] / 255;
          sumR += highRes[offset] * alpha;
          sumG += highRes[offset + 1] * alpha;
          sumB += highRes[offset + 2] * alpha;
          sumA += alpha;
        }
      }

      const offset = (y * size + x) * 4;
      if (sumA > 0) {
        out[offset] = Math.round(sumR / sumA);
        out[offset + 1] = Math.round(sumG / sumA);
        out[offset + 2] = Math.round(sumB / sumA);
        out[offset + 3] = Math.round((sumA / samples) * 255);
      }
    }
  }

  return out;
}

function renderRgba(size) {
  const hiSize = size * SUPERSAMPLE;
  return downsample(renderHighRes(size), hiSize, size);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffers) {
  let crc = 0xffffffff;
  for (const buffer of buffers) {
    for (let i = 0; i < buffer.length; i++) {
      crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32([typeBuffer, data]), 0);
  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function encodePng(width, height, rgba) {
  assert.equal(rgba.length, width * height * 4, 'Ukuran buffer RGBA tidak sesuai');

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy ? rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride)
      : raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderPng(size) {
  const rgba = Buffer.from(renderRgba(size));
  return encodePng(size, size, rgba);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);

  const directory = Buffer.alloc(entries.length * 16);
  let offset = header.length + directory.length;

  entries.forEach((entry, index) => {
    const base = index * 16;
    directory[base] = entry.size >= 256 ? 0 : entry.size;
    directory[base + 1] = entry.size >= 256 ? 0 : entry.size;
    directory[base + 2] = 0;
    directory[base + 3] = 0;
    directory.writeUInt16LE(1, base + 4); // planes
    directory.writeUInt16LE(32, base + 6); // bit count
    directory.writeUInt32LE(entry.png.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += entry.png.length;
  });

  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

function parsePngDimensions(png) {
  assert.ok(png.length >= 24, 'PNG terlalu pendek');
  assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE), 'Signature PNG tidak valid');
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR', 'Chunk pertama harus IHDR');
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    bitDepth: png[24],
    colorType: png[25],
  };
}

function assertGenerated() {
  const icon = fs.readFileSync(ICON_PNG);
  const tray = fs.readFileSync(TRAY_PNG);
  const ico = fs.readFileSync(ICON_ICO);

  assert.ok(icon.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'icon.png bukan PNG');
  assert.ok(tray.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'tray.png bukan PNG');
  assert.ok(ico.subarray(0, 6).equals(ICO_HEADER_PREFIX), 'icon.ico bukan ICO dengan 6 gambar');

  const iconInfo = parsePngDimensions(icon);
  assert.equal(iconInfo.width, 256, 'icon.png harus 256 px');
  assert.equal(iconInfo.height, 256, 'icon.png harus 256 px');
  assert.equal(iconInfo.bitDepth, 8, 'icon.png harus 8-bit');
  assert.equal(iconInfo.colorType, 6, 'icon.png harus RGBA');

  const trayInfo = parsePngDimensions(tray);
  assert.equal(trayInfo.width, 32, 'tray.png harus 32 px');
  assert.equal(trayInfo.height, 32, 'tray.png harus 32 px');
  assert.equal(trayInfo.colorType, 6, 'tray.png harus RGBA');

  const count = ico.readUInt16LE(4);
  assert.equal(count, 6, 'icon.ico harus berisi 6 gambar');
  const foundSizes = [];
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const width = ico[base] === 0 ? 256 : ico[base];
    const height = ico[base + 1] === 0 ? 256 : ico[base + 1];
    const bytes = ico.readUInt32LE(base + 8);
    const offset = ico.readUInt32LE(base + 12);
    const data = ico.subarray(offset, offset + bytes);
    const info = parsePngDimensions(data);
    assert.equal(info.width, width, 'Lebar entri ICO tidak cocok');
    assert.equal(info.height, height, 'Tinggi entri ICO tidak cocok');
    assert.equal(info.colorType, 6, 'Entri ICO harus PNG RGBA');
    assert.ok(offset + bytes <= ico.length, 'Entri ICO keluar batas file');
    foundSizes.push(width);
  }
  assert.deepEqual(foundSizes, ICO_SIZES, 'Ukuran gambar ICO harus 16, 32, 48, 64, 128, 256');

  return { icon: icon.length, tray: tray.length, ico: ico.length };
}

function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const iconPng = renderPng(256);
  const trayPng = renderPng(32);
  const icoEntries = ICO_SIZES.map((size) => ({ size, png: renderPng(size) }));

  fs.writeFileSync(ICON_PNG, iconPng);
  fs.writeFileSync(TRAY_PNG, trayPng);
  fs.writeFileSync(ICON_ICO, encodeIco(icoEntries));

  const sizes = assertGenerated();
  console.log(`ikon dibuat: icon.png ${sizes.icon} B, tray.png ${sizes.tray} B, icon.ico ${sizes.ico} B (${ICO_SIZES.join('/')} px)`);
}

main();
