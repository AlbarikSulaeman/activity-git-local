# Local Activity Widget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Widget desktop Windows berbasis Electron yang menampilkan heatmap kontribusi 53 minggu dari commit repo Git lokal yang dipilih pengguna.

**Architecture:** Main process Node memiliki scanner Git, config, cache, tray, dan window; renderer HTML/CSS/JS vanilla hanya menggambar view model yang dikirim lewat preload/IPC. Modul murni di `src/shared/` menangani tanggal, heatmap, parsing Git, dan config; orkestrasi scan yang bisa diuji ada di `src/main/controller.js`.

**Tech Stack:** Node 24 (CommonJS), Electron, electron-builder (NSIS x64), `node:test`, Git CLI.

**Spec:** `docs/superpowers/specs/2026-12-23-local-activity-widget-design.md`

## Global Constraints

- Proyek di `C:\kuliah\local-activity-widget`; nama aplikasi "Local Activity"; UI berbahasa Indonesia, kode berbahasa Inggris.
- Target Windows 11 x64; hanya dependensi dev `electron` dan `electron-builder`; tanpa framework/bundler dan tanpa akses jaringan saat runtime.
- Git selalu dipanggil read-only lewat `execFile`/`spawn` argumen array, `shell: false`, `windowsHide: true`, timeout 20 detik, konkurensi scan maksimal 4.
- Config dan cache di `%APPDATA%\local-activity-widget\{config,cache}.json`, ditulis atomik, dengan `version: 1`.
- Renderer: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP `default-src 'self'`, tanpa konten remote.
- Hitung commit unik per hash dari semua branch lokal + HEAD, tanpa merge, memakai author date dalam zona waktu lokal; filter email case-insensitive exact match atau mode `all`.
- Folder yang dipantau bebas dipilih di drive mana pun; pencarian repo maksimal 6 level, tanpa mengikuti symlink/junction, melewati folder berat.
- Semua teks dari data (nama repo, error, path) dimasukkan ke DOM lewat `textContent`, bukan `innerHTML`.
- Setiap task diakhiri dengan `npm test` hijau dan satu commit.

## Review Focus

1. **Config/cache rusak atau cache dari pengaturan lama** — harus kembali aman ke default/loading, bukan crash atau menampilkan data pengaturan lama. Test: Task 6 (JSON rusak, versi salah) dan Task 7 (fingerprint beda, config tersimpan tidak valid).
2. **Menyimpan settings saat scan masih berjalan** — scan lama harus dibatalkan, hasilnya tidak boleh muncul atau masuk cache. Test: Task 7 (abort + hasil generasi lama diabaikan).
3. **Repo kosong/unborn, root hilang, atau satu repo rusak** — scan tetap selesai; repo bermasalah dilewati. Test: Task 4 (`readRepoCommits` repo kosong), Task 5 (repo gagal tidak menggagalkan scan).
4. **Path dengan spasi, repo bersarang, dan junction** — repo ditemukan benar, tidak mendescend ke dalam repo, dan tidak mengikuti junction. Test: Task 4 (discovery).
5. **Author date dekat tengah malam/zona waktu** — pengelompokan memakai tanggal lokal, bukan UTC. Test: Task 2 (`localDateKey` malam hari) dan Task 3 (agregasi per tanggal).

---

### Task 1: Scaffold proyek dan modul config

**Files:**
- Create: `package.json`, `.gitignore`, `README.md`, `src/shared/config.js`, `test/config.test.js`
- Commit juga: `docs/superpowers/specs/2026-12-23-local-activity-widget-design.md`, `docs/superpowers/plans/2026-12-23-local-activity-widget.md`

**Interfaces:**
- Consumes: tidak ada.
- Produces: `CONFIG_VERSION = 1`; `normalizeConfig(raw) -> config`; `validateConfig(raw) -> { ok: true, value } | { ok: false, errors: string[] }`; `configFingerprint(config) -> string` (SHA-256 hex dari roots lowercase terurut, `authorMode`, emails lowercase terurut; mengabaikan `alwaysOnTop`, `launchAtLogin`, `windowBounds`).

- [x] **Step 1: Inisialisasi proyek**

Di `C:\kuliah\local-activity-widget`: `git init -b main`; buat `.gitignore` berisi `node_modules/`, `release/`, `*.log`; buat `package.json` dengan `"name": "local-activity-widget"`, `"productName": "Local Activity"`, `"version": "1.0.0"`, `"private": true`, `"main": "src/main/main.js"`, `"scripts": { "start": "electron .", "test": "node --test", "icons": "node scripts/generate-icons.js", "pack": "electron-builder --dir", "dist": "electron-builder --win nsis" }`; `README.md` sementara berisi judul dan "Dokumentasi lengkap menyusul."

- [x] **Step 2: Tulis test config yang gagal**

`test/config.test.js`:
```js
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
```

- [x] **Step 3: Jalankan test untuk memastikan gagal**

Run: `npm test`
Expected: FAIL karena `src/shared/config.js` belum ada.

- [x] **Step 4: Implementasi `src/shared/config.js`**

Fungsi: `normalizeConfig` (root: trim, `path.normalize`, buang `\` di akhir kecuali root drive seperti `C:\`, dedupe case-insensitive; email: trim, lowercase, dedupe tanpa membuang format salah; `authorMode` hanya `'all'` atau default `'emails'`; boolean default true; bounds hanya `{x,y}` finite lalu `Math.round`), `validateConfig` (pesan error persis seperti test; email valid jika `/^[^\s@]+@[^\s@]+$/`; akumulasi semua error), `configFingerprint` dengan `node:crypto`.

- [x] **Step 5: Jalankan test dan commit**

Run: `npm test` → semua PASS. Lalu:
```powershell
git add .gitignore package.json README.md src/shared/config.js test/config.test.js docs
git commit -m "chore: scaffold project and config module"
```

---

### Task 2: Tanggal dan view model heatmap

**Files:**
- Create: `src/shared/dates.js`, `src/shared/heatmap.js`, `test/dates.test.js`, `test/heatmap.test.js`

**Interfaces:**
- Consumes: tidak ada.
- Produces:
  - `dates.js`: `localDateKey(date: Date) -> 'YYYY-MM-DD'` (getter lokal); `addDays(key, n) -> key`; `startOfWeek(key) -> key` (Minggu); `formatLongDateId(key) -> 'Rab, 23 Des 2026'`; `MONTH_LABELS_ID = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']`; `WEEKDAY_LABELS_ID = ['Min','Sen','Sel','Rab','Kam','Jum','Sab']`.
  - `heatmap.js`: `levelForCount(count, max) -> 0..4`; `buildCalendarView(daysByDate, todayKey) -> { today, startDate, endDate, total, max, weeks: 53, cells, monthLabels, weekdayLabels }`. `cells` berurutan kolom-major (kolom 0..52, baris 0..6 = Min..Sab), tiap sel `{ date, count, level, inFuture, isToday, column, row, tooltip }`. `monthLabels = [{ column, label }]`; `weekdayLabels = [{ row: 1, label: 'Sen' }, { row: 3, label: 'Rab' }, { row: 5, label: 'Jum' }]`.

- [x] **Step 1: Tulis test tanggal yang gagal**

`test/dates.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { localDateKey, addDays, startOfWeek, formatLongDateId } = require('../src/shared/dates');

test('localDateKey memakai tanggal lokal termasuk dekat tengah malam', () => {
  assert.equal(localDateKey(new Date(2026, 11, 23, 23, 59)), '2026-12-23');
  assert.equal(localDateKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
});

test('addDays melintasi bulan, tahun, dan kabisat', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-12-23', -52 * 7), '2025-12-24');
});

test('startOfWeek hari Minggu dan format tanggal Indonesia', () => {
  assert.equal(startOfWeek('2026-12-23'), '2026-12-20');
  assert.equal(startOfWeek('2026-12-20'), '2026-12-20');
  assert.equal(formatLongDateId('2026-12-23'), 'Rab, 23 Des 2026');
  assert.equal(formatLongDateId('2026-08-01'), 'Sab, 1 Agu 2026');
});
```

- [x] **Step 2: Tulis test heatmap yang gagal**

`test/heatmap.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { levelForCount, buildCalendarView } = require('../src/shared/heatmap');

test('levelForCount memakai kuartil dari max', () => {
  assert.equal(levelForCount(0, 10), 0);
  assert.equal(levelForCount(1, 10), 1);
  assert.equal(levelForCount(3, 10), 2);
  assert.equal(levelForCount(5, 10), 2);
  assert.equal(levelForCount(6, 10), 3);
  assert.equal(levelForCount(10, 10), 4);
  assert.equal(levelForCount(3, 0), 0);
});

test('grid 53 minggu, mulai Minggu, sel masa depan redup tanpa tooltip', () => {
  const days = { '2025-12-20': 99, '2025-12-21': 2, '2026-12-23': 5, '2026-12-24': 100 };
  const v = buildCalendarView(days, '2026-12-23');
  assert.equal(v.startDate, '2025-12-21');
  assert.equal(v.endDate, '2026-12-26');
  assert.equal(v.cells.length, 371);
  assert.equal(v.total, 7);
  assert.equal(v.max, 5);
  assert.deepEqual({ date: v.cells[0].date, row: v.cells[0].row, column: v.cells[0].column, count: v.cells[0].count }, { date: '2025-12-21', row: 0, column: 0, count: 2 });
  const today = v.cells.find((c) => c.isToday);
  assert.deepEqual({ date: today.date, row: today.row, column: today.column, count: today.count, level: today.level }, { date: '2026-12-23', row: 3, column: 52, count: 5, level: 4 });
  const future = v.cells.filter((c) => c.inFuture);
  assert.equal(future.length, 3);
  assert.ok(future.every((c) => c.count === 0 && c.level === 0 && c.tooltip === ''));
});

test('tooltip dan label bulan Indonesia', () => {
  const v = buildCalendarView({ '2026-12-23': 3 }, '2026-12-23');
  assert.equal(v.cells.find((c) => c.date === '2026-12-23').tooltip, 'Rab, 23 Des 2026 · 3 commit');
  assert.equal(v.cells.find((c) => c.date === '2026-12-22').tooltip, 'Sel, 22 Des 2026 · Tidak ada commit');
  assert.deepEqual(v.monthLabels[0], { column: 0, label: 'Des' });
  assert.ok(v.monthLabels.some((m) => m.column === 1 && m.label === 'Jan'));
  assert.equal(v.monthLabels.at(-1).label, 'Des');
  assert.deepEqual(v.weekdayLabels.map((w) => w.label), ['Sen', 'Rab', 'Jum']);
});
```

- [x] **Step 3: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena modul belum ada.

- [x] **Step 4: Implementasi `dates.js` dan `heatmap.js`**

Aritmetika tanggal memakai `Date.UTC` dari komponen `YYYY-MM-DD` (aman DST). `buildCalendarView`: `startDate = addDays(startOfWeek(todayKey), -52 * 7)`, `endDate = addDays(startOfWeek(todayKey), 6)`; total dan max hanya untuk tanggal `startDate..todayKey`; nilai hari non-finite/negatif dianggap 0; sel `> todayKey` dipaksa `count 0, level 0, tooltip ''`. Tooltip nol: `"{formatLongDateId(date)} · Tidak ada commit"`. `monthLabels`: kolom 0 memakai bulan `startDate`; setiap kolom lain diberi label bila salah satu tanggalnya tanggal 1, dengan bulan tanggal 1 tersebut.

- [x] **Step 5: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/shared/dates.js src/shared/heatmap.js test/dates.test.js test/heatmap.test.js
git commit -m "feat: add calendar dates and heatmap view model"
```

---

### Task 3: Parsing output Git, filter penulis, agregasi harian

**Files:**
- Create: `src/shared/gitlog.js`, `test/gitlog.test.js`

**Interfaces:**
- Consumes: `localDateKey` dari `src/shared/dates.js`.
- Produces: `parseGitLog(output) -> [{ hash, authorEmail, authorDate }]`; `filterCommits(commits, { authorMode, emails }) -> commits`; `countCommitsByDay(commits, dateKeyFn = localDateKey) -> Record<date, number>`. `authorDate` tetap string ISO dari Git; `dateKeyFn` menerima `Date`.

- [x] **Step 1: Tulis test yang gagal**

`test/gitlog.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseGitLog, filterCommits, countCommitsByDay } = require('../src/shared/gitlog');
const { localDateKey } = require('../src/shared/dates');

const rec = (hash, email, date) => `${hash}\x1f${email}\x1f${date}\x1e\n`;
const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);

test('parseGitLog membaca record valid dan melewati record rusak', () => {
  const out = rec(A, 'Me@Example.com', '2026-12-23T10:00:00+07:00') + 'rusak\x1fdata\x1e\n' + rec(B, 'x@y.com', 'bukan-tanggal') + rec(A, 'me@example.com', '2026-12-22T23:30:00-05:00');
  assert.deepEqual(parseGitLog(out), [
    { hash: A, authorEmail: 'me@example.com', authorDate: '2026-12-23T10:00:00+07:00' },
    { hash: A, authorEmail: 'me@example.com', authorDate: '2026-12-22T23:30:00-05:00' },
  ]);
  assert.deepEqual(parseGitLog(''), []);
});

test('filterCommits: exact match case-insensitive, atau semua penulis di mode all', () => {
  const commits = [{ hash: A, authorEmail: 'me@example.com' }, { hash: B, authorEmail: 'other@example.com' }, { hash: C, authorEmail: 'ME@EXAMPLE.COM' }];
  assert.deepEqual(filterCommits(commits, { authorMode: 'emails', emails: ['me@example.com'] }).map((c) => c.hash), [A, C]);
  assert.equal(filterCommits(commits, { authorMode: 'all', emails: [] }).length, 3);
});

test('countCommitsByDay dedupe per hash dan memakai tanggal lokal', () => {
  const commits = [
    { hash: A, authorDate: new Date(2026, 11, 23, 23, 59).toISOString() },
    { hash: A, authorDate: new Date(2026, 11, 23, 1, 0).toISOString() },
    { hash: B, authorDate: new Date(2026, 11, 24, 0, 1).toISOString() },
    { hash: 'rusak', authorDate: 'bukan-tanggal' },
  ];
  assert.deepEqual(countCommitsByDay(commits, localDateKey), { '2026-12-23': 1, '2026-12-24': 1 });
});
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena `src/shared/gitlog.js` belum ada.

- [x] **Step 3: Implementasi `src/shared/gitlog.js`**

`parseGitLog`: split `\x1e`, trim `\r\n` tiap record, split `\x1f` harus 3 bagian, hash cocok `/^[0-9a-f]{40}([0-9a-f]{24})?$/i`, `Date.parse(authorDate)` valid; lowercase hash/email. `countCommitsByDay`: `Set` hash untuk dedupe, abaikan tanggal invalid, panggil `dateKeyFn(new Date(authorDate))`, tambah 1.

- [x] **Step 4: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/shared/gitlog.js test/gitlog.test.js
git commit -m "feat: parse and aggregate local git log output"
```

---

### Task 4: Penemuan repo, pembacaan Git, dan fixture test

**Files:**
- Create: `src/main/discovery.js`, `src/main/git.js`, `test/helpers/git-fixture.js`, `test/discovery.test.js`, `test/git.test.js`

**Interfaces:**
- Consumes: `parseGitLog` dari `src/shared/gitlog.js`.
- Produces:
  - `discovery.js`: `MAX_DEPTH = 6`; `IGNORED_DIRS`; `discoverRepos(roots: string[]) -> Promise<string[]>` (path absolut, unik case-insensitive, terurut).
  - `git.js`: `GIT_TIMEOUT_MS = 20000`; `checkGitAvailable({ execFileImpl } = {}) -> Promise<{ available, version }>`; `readRepoCommits(repoPath, { signal, timeoutMs = GIT_TIMEOUT_MS, execFileImpl } = {}) -> Promise<commit[]>`; `readGlobalEmails({ execFileImpl } = {}) -> Promise<string[]>`.
  - `test/helpers/git-fixture.js`: `runGit(cwd, args, { env } = {}) -> Promise<{ stdout, stderr }>`; `makeTempDir() -> Promise<string>`; `initRepo(repoPath, { email, name } = {}) -> Promise<repoPath>`; `commitFile(repoPath, { file, content, message, email, name, date } = {}) -> Promise<hash>`; `removeDir(dir) -> Promise<void>`.

- [x] **Step 1: Buat helper fixture Git**

`test/helpers/git-fixture.js`:
```js
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const execFileAsync = promisify(execFile);

async function runGit(cwd, args, { env = {} } = {}) {
  const { stdout, stderr } = await execFileAsync('git', args, { cwd, env: { ...process.env, ...env }, windowsHide: true, encoding: 'utf8' });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'local-activity-'));
}

async function initRepo(repoPath, { email = 'alice@example.com', name = 'Alice' } = {}) {
  await fs.mkdir(repoPath, { recursive: true });
  await runGit(repoPath, ['init', '-q', '-b', 'main']);
  await runGit(repoPath, ['config', 'user.name', name]);
  await runGit(repoPath, ['config', 'user.email', email]);
  return repoPath;
}

async function commitFile(repoPath, { file = 'file.txt', content = 'x', message = 'commit', email = 'alice@example.com', name = 'Alice', date = new Date() } = {}) {
  await fs.writeFile(path.join(repoPath, file), content);
  await runGit(repoPath, ['add', file]);
  const when = date.toISOString();
  await runGit(repoPath, ['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', message], { env: { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  return (await runGit(repoPath, ['rev-parse', 'HEAD'])).stdout;
}

function removeDir(dir) {
  return fs.rm(dir, { recursive: true, force: true });
}

module.exports = { runGit, makeTempDir, initRepo, commitFile, removeDir };
```

- [x] **Step 2: Tulis test discovery dan Git yang gagal**

`test/discovery.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { discoverRepos } = require('../src/main/discovery');
const { makeTempDir, removeDir } = require('./helpers/git-fixture');

const mk = async (p) => fs.mkdir(p, { recursive: true });
const mkRepo = async (p) => { await mk(path.join(p, '.git')); return p; };

test('menemukan root repo, repo bertingkat, spasi, dan tidak mendescend ke dalam repo', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  await mkRepo(root);
  const nested = await mkRepo(path.join(root, 'a', 'repo anak'));
  await mkRepo(path.join(nested, 'subrepo'));
  await mkRepo(path.join(root, 'node_modules', 'diabaikan'));
  assert.deepEqual(await discoverRepos([root]), [root]);
  await fs.rm(path.join(root, '.git'), { recursive: true, force: true });
  assert.deepEqual(await discoverRepos([root]), [nested]);
});

test('batas kedalaman 6 dan dedupe root yang tumpang tindih', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const atDepth6 = await mkRepo(path.join(root, 'a', 'b', 'c', 'd', 'e', 'f'));
  await mkRepo(path.join(root, 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7'));
  assert.deepEqual(await discoverRepos([root, path.join(root, 'a', 'b'), root + path.sep]), [atDepth6]);
});

test('tidak mengikuti junction dan root hilang diabaikan', async (t) => {
  const base = await makeTempDir();
  t.after(() => removeDir(base));
  const root = await mk(path.join(base, 'root'));
  const outside = await mkRepo(path.join(base, 'outside'));
  await fs.symlink(outside, path.join(root, 'link'), 'junction');
  assert.deepEqual(await discoverRepos([root, path.join(base, 'tidak-ada')]), []);
});
```

`test/git.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { checkGitAvailable, readRepoCommits, readGlobalEmails } = require('../src/main/git');
const { makeTempDir, initRepo, commitFile, runGit, removeDir } = require('./helpers/git-fixture');

test('checkGitAvailable dan readGlobalEmails', async () => {
  const git = await checkGitAvailable();
  assert.equal(git.available, true);
  assert.match(git.version, /^git version /);
  const fake = async () => ({ stdout: 'a@x.com\nb@x.com\na@x.com\n', stderr: '' });
  assert.deepEqual(await readGlobalEmails({ execFileImpl: fake }), ['a@x.com', 'b@x.com']);
});

test('repo kosong menghasilkan array kosong', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'empty'));
  assert.deepEqual(await readRepoCommits(repo), []);
});

test('mengambil semua branch lokal + detached HEAD, tanpa merge dan remote-only', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'repo'));
  const a = await commitFile(repo, { file: 'a.txt', message: 'A' });
  await runGit(repo, ['checkout', '-q', '-b', 'feature']);
  const b = await commitFile(repo, { file: 'b.txt', message: 'B' });
  await runGit(repo, ['checkout', '-q', 'main']);
  const c = await commitFile(repo, { file: 'c.txt', message: 'C' });
  const d = await commitFile(repo, { file: 'd.txt', message: 'D (remote only)' });
  await runGit(repo, ['update-ref', 'refs/remotes/origin/other', d]);
  await runGit(repo, ['reset', '-q', '--hard', c]);
  await runGit(repo, ['merge', '-q', '--no-ff', '-m', 'merge feature', 'feature']);
  const merge = (await runGit(repo, ['rev-parse', 'HEAD'])).stdout;
  const local = await readRepoCommits(repo);
  assert.deepEqual(new Set(local.map((x) => x.hash)), new Set([a, b, c]));
  assert.equal(local.some((x) => x.hash === merge || x.hash === d), false);
  await runGit(repo, ['checkout', '-q', '--detach', d]);
  const detached = await readRepoCommits(repo);
  assert.equal(detached.some((x) => x.hash === d), true);
});

test('folder bukan repo ditolak dengan error', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  await assert.rejects(() => readRepoCommits(root), /not a git repository/i);
});
```

- [x] **Step 3: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena `discovery.js` dan `git.js` belum ada.

- [x] **Step 4: Implementasi `discovery.js` dan `git.js`**

`discoverRepos`: untuk tiap root, `walk(dir, depth)`; bila `fs.lstat(path.join(dir, '.git'))` ada (file atau folder) → tambahkan `path.resolve(dir)` dan berhenti; bila `depth === 6` berhenti; `readdir` dengan `withFileTypes`; lewati symlink, file, dan nama folder (lowercase) di `IGNORED_DIRS = new Set(['node_modules','vendor','dist','build','.next','.nuxt','target','venv','.venv','__pycache__'])`; error baca folder diabaikan; hasil di-dedupe lowercase dan diurutkan.

`git.js`: `execFileImpl` default adalah `promisify(execFile)` (impl yang diinjeksi harus mengembalikan `Promise<{ stdout, stderr }>`). `checkGitAvailable` memanggil `git --version` (`timeout: 10000`, `windowsHide: true`, `encoding: 'utf8'`), gagal → `{ available: false, version: null }`. `readRepoCommits` memanggil `git -C <repoPath> log --no-merges --format=%H%x1f%ae%x1f%aI%x1e --encoding=UTF-8 --branches HEAD --` dengan `timeout`, `maxBuffer: 50 * 1024 * 1024`, `signal`, `windowsHide: true`; error yang stderr-nya memuat `unknown revision`, `bad default revision`, atau `does not have any commits` → `[]`; error karena abort diteruskan; error lain dilempar dengan pesan stderr. Hasil di-parse dengan `parseGitLog`. `readGlobalEmails` menjalankan `git config --global --get-all user.email`, split baris, trim, lowercase, dedupe; gagal → `[]`.

- [x] **Step 5: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/main/discovery.js src/main/git.js test/helpers/git-fixture.js test/discovery.test.js test/git.test.js
git commit -m "feat: discover git repos and read local commits"
```

---

### Task 5: Orkestrasi scan

**Files:**
- Create: `src/main/scanner.js`, `test/scanner.test.js`

**Interfaces:**
- Consumes: `discoverRepos`, `readRepoCommits`, `checkGitAvailable` (Task 4); `filterCommits`, `countCommitsByDay` (Task 3); `localDateKey`, `buildCalendarView` (Task 2); `configFingerprint` (Task 1).
- Produces: `scanRepos(config, { discoverReposImpl, readRepoCommitsImpl, checkGitAvailableImpl, signal, now = new Date(), concurrency = 4 } = {}) -> Promise<{ version: 1, fingerprint, days, total, repoCount, failedRepos: [{ name, reason }], scannedAt, gitAvailable }>`.

- [x] **Step 1: Tulis test scanner yang gagal**

`test/scanner.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { scanRepos } = require('../src/main/scanner');
const { normalizeConfig, configFingerprint } = require('../src/shared/config');
const { localDateKey } = require('../src/shared/dates');
const { makeTempDir, initRepo, commitFile, removeDir } = require('./helpers/git-fixture');

const cfg = normalizeConfig({ roots: ['C:\\kuliah'], emails: ['me@example.com'] });
const now = new Date(2026, 11, 23, 12, 0, 0);
const commit = (hash, email, date) => ({ hash, authorEmail: email, authorDate: new Date(date).toISOString() });
const base = { discoverReposImpl: async () => ['C:\\r1'], readRepoCommitsImpl: async () => [], checkGitAvailableImpl: async () => ({ available: true, version: 'git version 2' }), now };

test('Git tidak tersedia', async () => {
  const r = await scanRepos(cfg, { ...base, checkGitAvailableImpl: async () => ({ available: false, version: null }) });
  assert.equal(r.gitAvailable, false);
  assert.deepEqual(r.days, {});
  assert.equal(r.total, 0);
});

test('agregasi lintas repo: filter email, dedupe hash, total rentang tampilan', async () => {
  const data = {
    'C:\\r1': [commit('a'.repeat(40), 'me@example.com', new Date(2026, 11, 23, 9)), commit('b'.repeat(40), 'other@example.com', new Date(2026, 11, 23, 9))],
    'C:\\r2': [commit('a'.repeat(40), 'ME@example.com', new Date(2026, 11, 23, 10)), commit('c'.repeat(40), 'me@example.com', new Date(2026, 11, 22, 9))],
  };
  const r = await scanRepos(cfg, { ...base, discoverReposImpl: async () => ['C:\\r1', 'C:\\r2'], readRepoCommitsImpl: async (p) => data[p] });
  assert.equal(r.fingerprint, configFingerprint(cfg));
  assert.deepEqual(r.days, { '2026-12-23': 1, '2026-12-22': 1 });
  assert.equal(r.total, 2);
  assert.equal(r.repoCount, 2);
  assert.equal(r.scannedAt, now.toISOString());
});

test('konkurensi dibatasi dan repo gagal tidak menggagalkan scan', async () => {
  let active = 0, maxActive = 0;
  const repos = Array.from({ length: 8 }, (_, i) => `C:\\r${i}`);
  const readRepoCommitsImpl = async (p, { signal }) => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    if (p === 'C:\\r3') throw new Error('boom');
    return [commit(String(repos.indexOf(p)).repeat(40), 'me@example.com', new Date(2026, 11, 23, 9))];
  };
  const r = await scanRepos(cfg, { ...base, discoverReposImpl: async () => repos, readRepoCommitsImpl });
  assert.ok(maxActive <= 4 && maxActive >= 2);
  assert.equal(r.repoCount, 7);
  assert.deepEqual(r.failedRepos, [{ name: 'r3', reason: 'boom' }]);
  assert.equal(r.total, 7);
});

test('scan yang dibatalkan melempar AbortError', async () => {
  const controller = new AbortController();
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const readRepoCommitsImpl = (p, { signal }) => new Promise((resolve, reject) => {
    started();
    signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
  });
  const p = scanRepos(cfg, { ...base, signal: controller.signal, readRepoCommitsImpl });
  await startedPromise;
  controller.abort();
  await assert.rejects(p, { name: 'AbortError' });
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(scanRepos(cfg, { ...base, signal: aborted.signal }), { name: 'AbortError' });
});

test('integrasi nyata dengan repo Git sementara', async (t) => {
  const root = await makeTempDir();
  t.after(() => removeDir(root));
  const repo = await initRepo(path.join(root, 'repo satu'));
  await commitFile(repo, { date: new Date() });
  const real = normalizeConfig({ roots: [root], emails: ['alice@example.com'] });
  const r = await scanRepos(real, { now: new Date() });
  assert.equal(r.gitAvailable, true);
  assert.equal(r.repoCount, 1);
  assert.deepEqual(r.failedRepos, []);
  assert.equal(r.days[localDateKey(new Date())], 1);
  assert.equal(r.total, 1);
});
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena `src/main/scanner.js` belum ada.

- [x] **Step 3: Implementasi `src/main/scanner.js`**

Cek `signal?.aborted` di awal (lempar Error `name = 'AbortError'`). Cek Git; bila tidak tersedia kembalikan hasil kosong dengan `gitAvailable: false`. Jalankan `discoverReposImpl(config.roots)`; worker pool berukuran `concurrency` mengambil indeks repo satu per satu, memanggil `readRepoCommitsImpl(repo, { signal })`; penolakan karena abort menghentikan seluruh scan, penolakan lain dicatat `{ name: path.basename(repo), reason: err.message }`; `repoCount` = jumlah repo yang berhasil. Setelah semua selesai, cek abort lagi, `filterCommits` seluruh commit, `countCommitsByDay`, hitung `total = buildCalendarView(days, localDateKey(now)).total`, urutkan `failedRepos` berdasarkan `name`, kembalikan objek hasil dengan `version: 1`.

- [x] **Step 4: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/main/scanner.js test/scanner.test.js
git commit -m "feat: scan local repositories with bounded concurrency"
```

---

### Task 6: Penyimpanan config dan cache

**Files:**
- Create: `src/main/store.js`, `test/store.test.js`

**Interfaces:**
- Consumes: `validateConfig`, `normalizeConfig` (Task 1).
- Produces: `createStore(dataDir, { fsImpl } = {}) -> { dataDir, configPath, cachePath, readConfig(), writeConfig(config), readCache(), writeCache(result) }`. `readConfig` mengembalikan objek mentah atau `null`; `writeConfig` memvalidasi lalu menulis config ternormalisasi; `readCache` mengembalikan cache tervalidasi atau `null`; semua penulisan atomik lewat file `.tmp` lalu `rename`.

- [x] **Step 1: Tulis test store yang gagal**

`test/store.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createStore } = require('../src/main/store');
const { normalizeConfig } = require('../src/shared/config');

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'local-activity-store-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return { dir, store: createStore(dir) };
}
const validConfig = normalizeConfig({ roots: ['C:\\kuliah'], emails: ['me@example.com'] });
const validCache = { version: 1, fingerprint: 'abc', days: { '2026-12-23': 2 }, total: 2, repoCount: 1, failedRepos: [], scannedAt: '2026-12-23T10:00:00.000Z', gitAvailable: true };

test('config dan cache roundtrip, menimpa file lama tanpa file tmp tersisa', async (t) => {
  const { dir, store } = await tempStore(t);
  assert.equal(await store.readConfig(), null);
  await store.writeConfig(validConfig);
  await store.writeConfig({ ...validConfig, alwaysOnTop: false });
  assert.equal((await store.readConfig()).alwaysOnTop, false);
  await store.writeCache(validCache);
  await store.writeCache({ ...validCache, total: 3 });
  assert.equal((await store.readCache()).total, 3);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['cache.json', 'config.json']);
});

test('file hilang atau JSON rusak menghasilkan null', async (t) => {
  const { dir, store } = await tempStore(t);
  await fs.writeFile(path.join(dir, 'config.json'), '{rusak');
  await fs.writeFile(path.join(dir, 'cache.json'), 'bukan json');
  assert.equal(await store.readConfig(), null);
  assert.equal(await store.readCache(), null);
});

test('writeConfig menolak config invalid tanpa membuat file', async (t) => {
  const { dir, store } = await tempStore(t);
  await assert.rejects(() => store.writeConfig({ roots: [], authorMode: 'emails', emails: [] }), /Minimal satu folder/);
  await assert.rejects(() => fs.access(path.join(dir, 'config.json')));
});

test('readCache menolak versi salah dan bentuk days tidak valid', async (t) => {
  const { dir, store } = await tempStore(t);
  await fs.writeFile(path.join(dir, 'cache.json'), JSON.stringify({ ...validCache, version: 2 }));
  assert.equal(await store.readCache(), null);
  await fs.writeFile(path.join(dir, 'cache.json'), JSON.stringify({ ...validCache, days: { '2026-12-23': -1 } }));
  assert.equal(await store.readCache(), null);
});
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena `src/main/store.js` belum ada.

- [x] **Step 3: Implementasi `src/main/store.js`**

`configPath = path.join(dataDir, 'config.json')`, `cachePath = path.join(dataDir, 'cache.json')`. `atomicWriteJson(filePath, value, fsImpl)`: `mkdir(dirname, { recursive: true })`, tulis `${filePath}.${process.pid}.${Date.now()}.tmp` dengan JSON 2 spasi + newline, lalu `rename` ke target; hapus file tmp bila gagal. `readConfig`: baca + `JSON.parse`, hanya objek non-array, selain itu `null`. `writeConfig`: `validateConfig`, lempar `Error(errors.join(' '))` bila gagal, tulis `validation.value`. `isValidCache`: `version === 1`, `fingerprint` string non-kosong, `days` objek biasa dengan semua nilai bilangan bulat >= 0, `total` >= 0, `repoCount` bilangan bulat >= 0, `failedRepos` array, `scannedAt` string, `gitAvailable` boolean. `readCache`: parse + `isValidCache` → objek atau `null`. `writeCache`: tulis hasil apa adanya.

- [x] **Step 4: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/main/store.js test/store.test.js
git commit -m "feat: persist config and cache atomically"
```

---

### Task 7: Controller siklus hidup scan

**Files:**
- Create: `src/main/controller.js`, `test/controller.test.js`

**Interfaces:**
- Consumes: `validateConfig`, `normalizeConfig`, `configFingerprint` (Task 1); `buildCalendarView`, `localDateKey` (Task 2); `scanRepos` (Task 5).
- Produces: `createController({ store, scan = scanRepos, detectEmails, defaultRoots = [], now = () => new Date(), onUpdate = () => {} }) -> controller` dengan method:
  - `init() -> Promise<State>`; `getState() -> State`; `startScan(reason?) -> Promise<void>`; `refresh() -> Promise<void>`; `saveConfig(raw) -> Promise<{ ok: true, state } | { ok: false, errors }>`; `updatePrefs({ alwaysOnTop?, launchAtLogin? }) -> Promise<State>`; `setWindowBounds({ x, y }) -> Promise<void>` (tanpa emit).
  - `State = { config, needsSettings, scanning, pendingRescan, view, meta, error }`; `meta = { repoCount, failedRepos, scannedAt, gitAvailable } | null`. `config` selalu objek config ternormalisasi (tidak pernah null).
  - Git tidak tersedia ⇒ `error = 'Git tidak ditemukan. Pastikan Git terpasang dan ada di PATH.'`, `view = null`, `meta = null`, cache tidak ditulis.

- [x] **Step 1: Tulis test controller yang gagal**

`test/controller.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createController } = require('../src/main/controller');
const { normalizeConfig, configFingerprint } = require('../src/shared/config');

const tick = () => new Promise((resolve) => setImmediate(resolve));
const now = () => new Date(2026, 11, 23, 12, 0, 0);
const settings = { roots: ['C:\\kuliah'], authorMode: 'emails', emails: ['me@example.com'], alwaysOnTop: true, launchAtLogin: true };
const config = normalizeConfig(settings);
const fp = configFingerprint(config);
const makeResult = (fingerprint, days) => ({ version: 1, fingerprint, days, total: Object.values(days).reduce((a, b) => a + b, 0), repoCount: 1, failedRepos: [], scannedAt: now().toISOString(), gitAvailable: true });
const matchingCache = { ...makeResult(fp, { '2026-12-23': 2 }), total: 2 };

function memStore(initial = {}) {
  return {
    config: initial.config ?? null, cache: initial.cache ?? null, writes: 0, cacheWrites: [],
    async readConfig() { return this.config ? structuredClone(this.config) : null; },
    async writeConfig(c) { this.writes++; this.config = structuredClone(c); },
    async readCache() { return this.cache ? structuredClone(this.cache) : null; },
    async writeCache(r) { this.cacheWrites.push(structuredClone(r)); this.cache = structuredClone(r); },
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function make(deps = {}) {
  return createController({
    store: deps.store ?? memStore(),
    scan: deps.scan ?? (async (cfg) => makeResult(configFingerprint(cfg), { '2026-12-23': 2 })),
    detectEmails: deps.detectEmails ?? (async () => []),
    defaultRoots: deps.defaultRoots ?? [],
    now,
    onUpdate: deps.onUpdate ?? (() => {}),
  });
}

test('pertama jalan tanpa email global: butuh settings dan tidak scan', async () => {
  const store = memStore();
  const c = make({ store, defaultRoots: ['C:\\kuliah'], scan: async () => { throw new Error('tidak boleh scan'); } });
  const s = await c.init();
  assert.equal(s.needsSettings, true);
  assert.deepEqual(s.config.roots, ['C:\\kuliah']);
  assert.deepEqual(s.config.emails, []);
  assert.equal(store.writes, 0);
  await c.startScan();
  assert.equal(c.getState().scanning, false);
});

test('pertama jalan dengan email global: config awal disimpan lalu scan', async () => {
  const store = memStore();
  const c = make({ store, detectEmails: async () => ['me@example.com'], defaultRoots: ['C:\\kuliah'] });
  const s0 = await c.init();
  assert.equal(s0.needsSettings, false);
  assert.deepEqual(store.config.emails, ['me@example.com']);
  assert.equal(s0.view, null);
  await c.startScan();
  await tick();
  const s = c.getState();
  assert.equal(s.view.total, 2);
  assert.equal(s.meta.repoCount, 1);
  assert.equal(s.scanning, false);
  assert.equal(s.error, null);
  assert.equal(store.cacheWrites.length, 1);
});

test('cache hanya ditampilkan bila fingerprint cocok; config tersimpan rusak kembali ke default', async () => {
  const c1 = make({ store: memStore({ config, cache: matchingCache }) });
  const s1 = await c1.init();
  assert.equal(s1.view.total, 2);
  assert.equal(s1.scanning, false);
  const c2 = make({ store: memStore({ config, cache: { ...matchingCache, fingerprint: 'lama' } }) });
  assert.equal((await c2.init()).view, null);
  const bad = memStore({ config: { roots: 'rusak', authorMode: 'emails', emails: [] }, cache: matchingCache });
  const c3 = make({ store: bad, detectEmails: async () => ['me@example.com'], defaultRoots: ['C:\\kuliah'] });
  const s3 = await c3.init();
  assert.equal(s3.needsSettings, false);
  assert.deepEqual(s3.config.roots, ['C:\\kuliah']);
  assert.equal(s3.view, null);
});

test('menyimpan settings membatalkan scan berjalan dan hasil lama diabaikan', async () => {
  const calls = [];
  const scan = (cfg, { signal }) => { const d = deferred(); calls.push({ cfg, signal, d }); return d.promise; };
  const store = memStore({ config });
  const c = make({ store, scan });
  await c.init();
  const p1 = c.startScan();
  await tick();
  assert.equal(calls.length, 1);
  const saved = await c.saveConfig({ ...settings, roots: ['D:\\repo baru'] });
  assert.equal(saved.ok, true);
  assert.equal(calls[0].signal.aborted, true);
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(c.getState().view, null);
  calls[0].d.resolve(makeResult(fp, { '2026-12-23': 9 }));
  await p1;
  await tick();
  assert.equal(c.getState().view, null);
  assert.equal(store.cacheWrites.length, 0);
  const newFp = configFingerprint(saved.state.config);
  calls[1].d.resolve(makeResult(newFp, { '2026-12-24': 1 }));
  await tick();
  await tick();
  const s = c.getState();
  assert.equal(s.view.total, 1);
  assert.equal(s.view.cells.find((x) => x.date === '2026-12-24').count, 1);
  assert.equal(store.cacheWrites.length, 1);
  assert.equal(store.cacheWrites[0].fingerprint, newFp);
});

test('refresh berulang saat scan berjalan digabung menjadi satu scan tertunda', async () => {
  const calls = [];
  const scan = (cfg, { signal }) => { const d = deferred(); calls.push({ cfg, signal, d }); return d.promise; };
  const c = make({ store: memStore({ config }), scan });
  await c.init();
  const first = c.startScan();
  await tick();
  c.refresh();
  c.refresh();
  assert.equal(c.getState().pendingRescan, true);
  assert.equal(calls.length, 1);
  calls[0].d.resolve(makeResult(fp, { '2026-12-23': 1 }));
  await first;
  await tick();
  assert.equal(calls.length, 2);
  calls[1].d.resolve(makeResult(fp, { '2026-12-23': 2 }));
  await tick();
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(c.getState().view.total, 2);
  assert.equal(c.getState().pendingRescan, false);
});

test('Git tidak tersedia menghasilkan error yang ramah tanpa menulis cache', async () => {
  const store = memStore({ config });
  const c = make({ store, scan: async () => ({ ...makeResult(fp, {}), gitAvailable: false }) });
  await c.init();
  await c.startScan();
  await tick();
  const s = c.getState();
  assert.equal(s.error, 'Git tidak ditemukan. Pastikan Git terpasang dan ada di PATH.');
  assert.equal(s.view, null);
  assert.equal(store.cacheWrites.length, 0);
});

test('updatePrefs menyimpan preferensi tanpa menghapus tampilan atau memicu scan', async () => {
  let scans = 0;
  const store = memStore({ config });
  const c = make({ store, scan: async (cfg) => { scans++; return makeResult(configFingerprint(cfg), { '2026-12-23': 2 }); } });
  await c.init();
  await c.startScan();
  await tick();
  const s = await c.updatePrefs({ alwaysOnTop: false, launchAtLogin: false });
  assert.equal(store.config.alwaysOnTop, false);
  assert.equal(store.config.launchAtLogin, false);
  assert.equal(s.view.total, 2);
  assert.equal(scans, 1);
});
```

- [x] **Step 2: Jalankan test untuk memastikan gagal**

Run: `npm test` → FAIL karena `src/main/controller.js` belum ada.

- [x] **Step 3: Implementasi `src/main/controller.js`**

Aturan implementasi:
- `init()`: baca config mentah. Bila lolos `validateConfig`, pakai `value` dan `needsSettings = false`; selain itu panggil `await detectEmails()` (error → `[]`), bentuk default `normalizeConfig({ roots: defaultRoots, authorMode: 'emails', emails, alwaysOnTop: true, launchAtLogin: true, windowBounds: null })`, `needsSettings = !validateConfig(config).ok`; bila valid, langsung `await store.writeConfig(config)`; bila tidak valid, jangan tulis. Cache hanya dibaca bila config tersimpan valid; tampilkan hanya bila `cache.fingerprint === configFingerprint(config)`; isi `view` dengan `buildCalendarView(cache.days, localDateKey(now()))` dan `meta` dari cache. `scanning=false`, `pendingRescan=false`, `error=null`.
- `startScan()`: bila `needsSettings` return. Bila `scanning`, set `pendingRescan=true`, emit, kembalikan `scanPromise`. Selain itu naikkan `generation`, buat `AbortController`, set `scanning=true`, emit, lalu jalankan scan dengan config saat ini dan `signal`. Setelah `await scan`: bila token ≠ `generation` berhenti tanpa mengubah state/cache. Bila `gitAvailable === false`, set error Git dan kosongkan `view/meta`; jika tidak, set `view`, `meta`, `error=null`, dan tulis cache (error menulis cache diabaikan). Bila scan melempar dan token masih berlaku serta bukan `AbortError`, set `error = 'Scan gagal: ' + pesan` dan pertahankan `view/meta` lama. Di `finally` hanya bila token masih berlaku: `scanning=false`, emit, lalu bila `pendingRescan` → reset dan mulai `startScan('pending')`.
- `saveConfig(raw)`: `validateConfig`; gagal → `{ ok:false, errors }`. Tulis config dulu (gagal → `{ ok:false, errors:['Gagal menyimpan pengaturan: ' + pesan] }`). Setelah tersimpan: naikkan `generation`, abort `activeAbort` bila ada, reset `scanning/pendingRescan/activeAbort/scanPromise`, set config baru, kosongkan `view/meta/error`, `needsSettings=false`, emit, mulai `startScan('config')` tanpa ditunggu, kembalikan `{ ok:true, state }`.
- `refresh()` memanggil `startScan('manual')`. `updatePrefs(patch)` hanya menerima `alwaysOnTop`/`launchAtLogin` boolean, ubah config, `await store.writeConfig`, emit, tanpa scan. `setWindowBounds({x,y})` mengubah `windowBounds` (angka finite dibulatkan) dan menulis config tanpa emit. `getState()` mengembalikan salinan objek state (`config` boleh referensi config saat ini).

- [x] **Step 4: Jalankan test dan commit**

Run: `npm test` → semua PASS.
```powershell
git add src/main/controller.js test/controller.test.js
git commit -m "feat: orchestrate scan lifecycle and settings invalidation"
```

---

### Task 8: Shell Electron, ikon, tray, dan UI heatmap

**Files:**
- Modify: `package.json` (dependensi dev + skrip `icons`/`start`)
- Create: `scripts/generate-icons.js`, `assets/icon.png`, `assets/tray.png`, `assets/icon.ico`
- Create: `src/main/window-position.js`, `test/window-position.test.js`
- Create: `src/main/main.js`, `src/preload/preload.js`
- Create: `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.js`

**Interfaces:**
- Consumes: semua modul Task 1–7.
- Produces (renderer): `window.localActivity = { getState(), refresh(), hide(), onState(callback) }` (Task 9 menambah `pickFolder`, `saveSettings`, `setSettingsOpen`). `getState()` dan event `activity:state` mengirim `{ ...State, canAutoStart: boolean }`.
- Produces (`window-position.js`): `WIDGET_MARGIN = 24`; `defaultPosition(workArea, size, margin = 24) -> {x,y}`; `ensureVisible(saved, size, workAreas, primaryWorkArea) -> {x,y}` (pertahankan posisi bila beririsan minimal 80×60 px dengan salah satu workArea lalu clamp agar seluruh widget masuk; selain itu posisi default).
- Konstanta: `WIDGET_SIZE = { width: 800, height: 250 }`; data dir `%APPDATA%\local-activity-widget`; app user model id `com.localactivity.widget`.

- [x] **Step 1: Pasang dependensi dan buat ikon**

Run: `npm install --save-dev electron electron-builder` (versi stabil terbaru, tercatat di `package-lock.json`). Buat `scripts/generate-icons.js` (Node murni, `zlib.deflateSync`, tanpa dependensi): menggambar latar kotak membulat gelap `#0d1117` dengan pola grid sel hijau ala GitHub, lalu menulis:
- `assets/icon.png` 256×256 (PNG RGBA),
- `assets/tray.png` 32×32 (PNG RGBA),
- `assets/icon.ico` berisi 6 gambar PNG (16, 32, 48, 64, 128, 256 px) dengan header ICONDIR yang benar.
Skrip memakai `assert` untuk memastikan file terbentuk. Jalankan `npm run icons`; verifikasi `assets/icon.png` diawali byte PNG `89 50 4E 47` dan `assets/icon.ico` diawali `00 00 01 00 06 00`.

- [x] **Step 2: Tulis test posisi window yang gagal**

`test/window-position.test.js`:
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultPosition, ensureVisible } = require('../src/main/window-position');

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
```

- [x] **Step 3: Jalankan test untuk memastikan gagal, lalu implementasi `window-position.js`**

Run: `npm test` → FAIL karena modul belum ada. Implementasi keempat fungsi/aturan di atas; lalu `npm test` → PASS.

- [x] **Step 4: Implementasi `src/main/main.js` dan `src/preload/preload.js`**

`main.js`:
- Sebelum `ready`: `app.setPath('userData', path.join(app.getPath('appData'), 'local-activity-widget'))`, `app.setAppUserModelId('com.localactivity.widget')`, `app.requestSingleInstanceLock()` (gagal → `app.quit()`).
- `defaultRoots = () => fs.existsSync('C:\\kuliah') ? ['C:\\kuliah'] : []`; `detectEmails = readGlobalEmails`.
- Setelah `ready`: buat `store = createStore(app.getPath('userData'))`, `controller = createController({ store, scan: scanRepos, detectEmails: readGlobalEmails, defaultRoots: defaultRoots(), onUpdate: () => { broadcastState(); rebuildTrayMenu(); } })`, `state = await controller.init()`.
- `createWindow(state)`: `BrowserWindow` dengan `width: 800, height: 250, useContentSize: true, frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, show: false, alwaysOnTop: state.config.alwaysOnTop, title: 'Local Activity'`, `webPreferences: { preload: path.join(__dirname, '../preload/preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: !app.isPackaged }`. Posisi dari `ensureVisible(state.config.windowBounds, WIDGET_SIZE, displays.map(d => d.workArea), screen.getPrimaryDisplay().workArea)`; `loadFile(path.join(__dirname, '../renderer/index.html'))`. Tolak navigasi dan jendela baru: `win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))` dan `win.webContents.on('will-navigate', (event) => event.preventDefault())`. Daftarkan seluruh handler IPC sebelum `loadFile` dipanggil.
- Tampilkan lewat `showInactive()` saat `ready-to-show` (jangan merebut fokus); setelah `did-finish-load` panggil `broadcastState()`; bila `!state.needsSettings` panggil `controller.startScan('startup')` dan `applyLaunchAtLogin(state.config.launchAtLogin)`. Jalankan `setInterval(() => { void controller.refresh(); }, 60000)` (simpan handle dan `clearInterval` saat `before-quit`) serta `win.on('focus', () => { void controller.refresh(); })`. `broadcastState()` dan `rebuildTrayMenu()` harus aman dipanggil sebelum window/tray dibuat (guard `if (!win || win.isDestroyed())` / `if (!tray)`).
- Tray: `new Tray(nativeImage.createFromPath(path.join(__dirname, '../../assets/tray.png')))`, tooltip "Local Activity", klik kiri toggle tampil/sembunyi. Menu: `Tampilkan`/`Sembunyikan` (dinamis), `Segarkan` → `void controller.refresh()`, separator, checkbox `Selalu di atas` (checked `config.alwaysOnTop`; klik → `setAlwaysOnTopPreference(checked)`), checkbox `Mulai saat login` (checked `config.launchAtLogin`; `enabled: app.isPackaged`; klik → `setLaunchAtLoginPreference(checked)`), separator, `Keluar` → `isQuitting = true; app.quit()`.
- `applyAlwaysOnTop(enabled)` → `win.setAlwaysOnTop(Boolean(enabled))`. `applyLaunchAtLogin(enabled)` → hanya bila `app.isPackaged && process.env.LOCAL_ACTIVITY_DISABLE_AUTOSTART !== '1'`: `app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: [] })`. `setAlwaysOnTopPreference` / `setLaunchAtLoginPreference` memanggil `controller.updatePrefs`, menerapkan efeknya, dan menangkap error ke `console.error`.
- Siklus hidup: close event → bila `!isQuitting` cegah dan `win.hide()` (lalu rebuild tray); `before-quit` set `isQuitting = true`, `clearInterval(scanTimer)`, dan bila debounce posisi masih pending segera panggil `controller.setWindowBounds` dengan posisi terakhir; `window-all-closed` tidak keluar; `second-instance` → tampilkan window; `move` (debounce 300 ms) → `controller.setWindowBounds({x,y})`; `show`/`hide` → rebuild tray.
- IPC (semua cek `event.sender === win.webContents`): `activity:get-state` → `rendererState()`; `activity:refresh` → `void controller.refresh()`, return `true`; `activity:hide` → `win.hide()`, rebuild tray, return `true`. `rendererState() = { ...controller.getState(), canAutoStart: app.isPackaged }`; `broadcastState()` mengirim `rendererState()` lewat `activity:state` bila window belum dihancurkan.

`preload.js`: `contextBridge.exposeInMainWorld('localActivity', { getState: () => ipcRenderer.invoke('activity:get-state'), refresh: () => ipcRenderer.invoke('activity:refresh'), hide: () => ipcRenderer.invoke('activity:hide'), onState: (callback) => { const listener = (_event, state) => callback(state); ipcRenderer.on('activity:state', listener); return () => ipcRenderer.removeListener('activity:state', listener); } })`.

- [x] **Step 5: Implementasi renderer widget (`index.html`, `styles.css`, `app.js`)**

HTML (`index.html`): `<meta charset="utf-8">`, CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:`, tautan `styles.css`, `<script src="app.js" defer></script>`. Struktur: `<main id="app">` berisi `<section id="widget-view" class="card">` dengan:
- header `.card-header`: `.title-area` (drag region, `-webkit-app-region: drag`) berisi eyebrow "LOCAL ACTIVITY", `#total-label`, `#meta-label`; `.actions` (`no-drag`) berisi `#refresh-btn`, `#settings-btn` (atribut `disabled` di task ini), `#close-btn` — masing-masing `<button type="button">` dengan ikon SVG inline dan `aria-label` Indonesia.
- `.chart` (position relative) berisi `#month-labels`, `.chart-body` (`#weekday-labels` + `#grid`), dan overlay `#chart-message` (teks `#chart-message-text` + `#retry-btn` "Coba lagi").
- footer `.card-footer`: legenda "Sedikit" + 5 swatch `.level-0..4` + "Banyak", `#scan-status`, `#warning-btn` (tersembunyi default, glyph `!`), lalu `#tooltip` (role tooltip, hidden).
Tanpa script inline, tanpa sumber remote.

CSS (`styles.css`): `[hidden] { display: none !important; }`, `html, body { margin:0; background:transparent; overflow:hidden; user-select:none; }`; font `'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif`. `#app` padding 10px; `.card` lebar/tinggi `calc(100vw - 20px)` / `calc(100vh - 20px)` (box-sizing border-box), latar `#0d1117`, border `1px solid #30363d`, radius 14px, box-shadow `0 8px 24px rgba(0,0,0,.45)`, padding `14px 18px 12px`, display flex column, justify-content space-between, position relative. Teks utama `#f0f6fc`, muted `#8b949e`, eyebrow 10px uppercase letter-spacing. Tombol aksi 24×24 transparan, warna muted, radius 6px, hover `#21262d`/teks terang, `-webkit-app-region: no-drag`; ikon SVG 14×14. Grid: `.month-labels` margin-left 28px, display grid `grid-template-columns: repeat(53, 10px); column-gap: 3px; height: 12px; font-size: 10px; color: #8b949e;`; `.chart-body` flex gap 6px; `.weekday-labels` display grid `grid-template-rows: repeat(7, 10px); row-gap: 3px; width: 22px; font-size: 10px; color: #8b949e;`; `.grid` display grid `grid-template-columns: repeat(53, 10px); grid-template-rows: repeat(7, 10px); gap: 3px; grid-auto-flow: column;`. `.cell` 10×10 px radius 2px; warna: level-0 `#161b22`, level-1 `#0e4429`, level-2 `#006d32`, level-3 `#26a641`, level-4 `#39d353`; `.future { background: rgba(22,27,34,.4); }`; `.today { box-shadow: 0 0 0 1px rgba(240,246,252,.55); }`. Legenda memakai swatch 10×10 yang sama. `#chart-message` absolute inset 0, flex center, teks 12px, latar `rgba(13,17,23,.86)`, radius 6px, text-align center; tombol retry kecil. `#tooltip` absolute, z-index 10, latar `#1c2128`, border `1px solid #30363d`, teks `#f0f6fc`, font 12px, padding 6px 8px, radius 6px, white-space nowrap, pointer-events none. `#scan-status` 11px muted; `#warning-btn` warna `#d29922`. Animasi spin untuk ikon refresh saat `body.is-scanning`.

`app.js` (tanpa modul eksternal):
- Ambil `api = window.localActivity`, `latestState = null`. Daftarkan `api.onState(handleState)` lalu `api.getState().then(handleState)`; error `console.error`.
- `handleState(state)`: simpan `latestState`, panggil `renderWidget(state)` (di Task 9 ditambah logika membuka settings bila `needsSettings`).
- `renderWidget(state)`: `#total-label` = `${formatInt(view.total)} commit dalam setahun terakhir` bila ada view; `Memindai commit lokal…` bila `scanning`; `Belum ada data` selain itu. `#meta-label` = `${meta.repoCount} repo` bila ada meta. Bangun ulang `#grid` hanya dari `state.view`: untuk tiap sel buat `div.cell`, tambah class `level-${level}`, `future` bila `inFuture`, `today` bila `isToday`; sel non-future diberikan `dataset.tooltip = cell.tooltip`; semua teks lewat `textContent`. Bila view null, kosongkan grid dan label. `#grid` `role="img"` dengan `aria-label` ringkasan total. Bulan: buat 53 `<span>` kosong; isi `textContent` hanya pada span ke-`column` untuk setiap `monthLabels` (tanpa inline style). Hari: buat 7 `<span>` kosong; isi `textContent` hanya pada span ke-`row` (0-based, Min..Sab) untuk `weekdayLabels` (Sen di indeks 1, Rab 3, Jum 5).
- Overlay `#chart-message`: tampil bila `state.error` (teks error + `#retry-btn` terlihat), atau `!state.view && state.scanning` ("Memindai commit lokal…"), atau `!state.view && state.needsSettings` ("Atur folder dan penulis untuk mulai."), atau `state.view && state.view.total === 0` ("Belum ada commit di rentang ini"); selain itu sembunyikan. `#retry-btn` hanya terlihat saat error dan memanggil `api.refresh()`.
- Status: `body.classList.toggle('is-scanning', state.scanning)`; `#scan-status` = "Memperbarui…" bila scanning, else `Diperbarui ${new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date(meta.scannedAt))}` bila meta, else kosong. `#warning-btn`: terlihat bila `meta?.failedRepos?.length > 0`; `title` berisi baris `${name}: ${reason}`; aria-label "Sebagian repo gagal dipindai".
- Tooltip: delegasi `pointerover`/`pointerout` pada `#grid`; cari `.cell` dengan `dataset.tooltip` tidak kosong; isi `textContent`, tampilkan, posisikan di atas sel (atau di bawah bila tidak cukup ruang), clamp horizontal di dalam `.card`; sembunyikan saat keluar atau saat render ulang.
- Klik: `#refresh-btn` → `api.refresh()`; `#close-btn` → `api.hide()`.
- Utilitas: `formatInt = new Intl.NumberFormat('id-ID')`.

- [x] **Step 6: Jalankan seluruh test**

Run: `npm test` → semua PASS (test baru window-position dan test lama).

- [x] **Step 7: Smoke test aplikasi**

Jalankan `npm start` di background, tunggu ±6 detik, lalu ambil tangkapan layar desktop dengan PowerShell (`System.Windows.Forms.Screen` + `System.Drawing.Graphics.CopyFromScreen`) ke file sementara dan periksa gambarnya. Expected: kartu gelap muncul di kanan bawah, total commit dan grid hijau terisi dari repo di `C:\kuliah`, tidak ada error di terminal. Bila desktop tidak tersedia, verifikasi lewat log proses bahwa window selesai dimuat tanpa exception. Hentikan proses aplikasi yang baru dijalankan saja.

- [x] **Step 8: Commit**

```powershell
git add package.json package-lock.json scripts/generate-icons.js assets src/main/main.js src/preload/preload.js src/main/window-position.js src/renderer test/window-position.test.js
git commit -m "feat: add Electron widget shell and activity heatmap UI"
```

---

### Task 9: UI pengaturan, pemilih folder, dan preferensi

**Files:**
- Modify: `src/main/window-position.js`, `test/window-position.test.js`, `src/main/main.js`, `src/preload/preload.js`, `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.js`

**Interfaces:**
- Consumes: IPC dan API Task 7–8; `SETTINGS_SIZE = { width: 800, height: 560 }`.
- Produces:
  - `window-position.js`: `placeSettingsAbove(widgetBounds, settingsSize, workArea) -> { x, y, width, height }` (tepi bawah widget dipertahankan, x/y di-clamp dengan `ensureVisible`).
  - Preload tambahan: `pickFolder() -> Promise<string|null>`, `saveSettings(settings) -> Promise<{ok:true} | {ok:false, errors:string[]}>`, `setSettingsOpen(open: boolean) -> Promise<boolean>`.
  - IPC: `activity:pick-folder`, `activity:save-settings`, `activity:set-settings-open`.

- [x] **Step 1: Tambah test `placeSettingsAbove` yang gagal**

Tambahkan di `test/window-position.test.js` (impor `placeSettingsAbove`):
```js
test('settings tumbuh ke atas dengan tepi bawah tetap, lalu clamp di atas', () => {
  const settings = { width: 800, height: 560 };
  assert.deepEqual(placeSettingsAbove({ x: 1096, y: 766, width: 800, height: 250 }, settings, primary), { x: 1096, y: 456, width: 800, height: 560 });
  assert.deepEqual(placeSettingsAbove({ x: 100, y: 0, width: 800, height: 250 }, settings, primary), { x: 100, y: 0, width: 800, height: 560 });
});
```
Run: `npm test` → FAIL karena `placeSettingsAbove` belum ada. Implementasi: `desiredY = widgetBounds.y + widgetBounds.height - settingsSize.height`, lalu `pos = ensureVisible({ x: widgetBounds.x, y: desiredY }, settingsSize, [workArea], workArea)`, kembalikan `{ x: pos.x, y: pos.y, ...settingsSize }`. Run `npm test` → PASS.

- [x] **Step 2: Tambah handler main process**

Di `src/main/main.js`:
- Tambah `SETTINGS_SIZE = { width: 800, height: 560 }`, `settingsOpen = false`, `widgetBoundsBeforeSettings = null`.
- `enterSettings()`: bila sudah terbuka return; simpan `widgetBoundsBeforeSettings = win.getBounds()`; `settingsOpen = true`; `win.setBounds(placeSettingsAbove(bounds, SETTINGS_SIZE, screen.getDisplayMatching(bounds).workArea))`.
- `exitSettings()`: bila belum terbuka return; `settingsOpen = false`; anchor = `widgetBoundsBeforeSettings ?? win.getBounds()`; hitung `pos = ensureVisible({ x: anchor.x, y: anchor.y }, WIDGET_SIZE, semua workArea display, workArea primary)`; `win.setBounds({ x: pos.x, y: pos.y, ...WIDGET_SIZE })`; reset `widgetBoundsBeforeSettings = null`.
- Handler `move`: abaikan sepenuhnya saat `settingsOpen` (posisi widget asli tidak berubah karena resize).
- IPC (tetap cek pengirim): `activity:pick-folder` → `dialog.showOpenDialog(win, { title: 'Pilih folder yang dipantau', properties: ['openDirectory'] })`, kembalikan `filePaths[0]` atau `null`; `activity:set-settings-open` → validasi boolean lalu `enterSettings()`/`exitSettings()`, return `true`; `activity:save-settings` → bila payload bukan objek return `{ ok:false, errors:['Pengaturan tidak valid.'] }`, ambil hanya `{ roots, authorMode, emails, alwaysOnTop, launchAtLogin }`, panggil `await controller.saveConfig(payload)`; bila gagal kembalikan hasilnya; bila sukses `applyAlwaysOnTop(res.state.config.alwaysOnTop)`, `applyLaunchAtLogin(res.state.config.launchAtLogin)`, `rebuildTrayMenu()`, return `{ ok:true }`; error tak terduga → `{ ok:false, errors:['Gagal menyimpan pengaturan: ' + err.message] }`.

- [x] **Step 3: Tambah metode preload**

Tambahkan ke objek `localActivity`: `pickFolder: () => ipcRenderer.invoke('activity:pick-folder')`, `saveSettings: (settings) => ipcRenderer.invoke('activity:save-settings', settings)`, `setSettingsOpen: (open) => ipcRenderer.invoke('activity:set-settings-open', open)`.

- [x] **Step 4: Tambah UI settings di renderer**

`index.html`: hapus `disabled` dari `#settings-btn`; tambahkan setelah `#widget-view`:
```html
<section id="settings-view" class="card settings-card" hidden>
  <header class="settings-header">
    <div><div class="eyebrow">LOCAL ACTIVITY</div><h1>Pengaturan</h1></div>
  </header>
  <form id="settings-form" novalidate>
    <div class="settings-body">
      <section class="field-group">
        <div class="group-head"><span class="group-title">Folder yang dipantau</span><button type="button" id="add-folder-btn" class="btn small">Tambah folder</button></div>
        <p class="hint">Pilih folder mana pun di drive mana pun. Repo Git di dalamnya dicari hingga 6 level.</p>
        <div id="roots-list" class="roots-list"></div>
      </section>
      <fieldset class="field-group">
        <legend class="group-title">Penulis yang dihitung</legend>
        <label class="radio"><input type="radio" name="authorMode" id="author-mode-emails" value="emails"> Hanya email tertentu</label>
        <label class="radio"><input type="radio" name="authorMode" id="author-mode-all" value="all"> Semua penulis</label>
        <div id="email-field">
          <label for="emails-input" class="hint">Satu email per baris.</label>
          <textarea id="emails-input" rows="3" spellcheck="false" placeholder="nama@example.com"></textarea>
        </div>
      </fieldset>
      <div class="field-group toggles">
        <label class="toggle"><input type="checkbox" id="always-on-top-input"> Selalu di atas jendela lain</label>
        <label class="toggle"><input type="checkbox" id="launch-at-login-input"> Mulai otomatis saat login</label>
        <p id="launch-at-login-hint" class="hint" hidden>Hanya berlaku untuk aplikasi yang sudah dipasang.</p>
      </div>
      <p id="form-error" class="form-error" role="alert" hidden></p>
    </div>
    <footer class="settings-footer">
      <button type="button" id="cancel-settings-btn" class="btn">Batal</button>
      <button type="submit" id="save-settings-btn" class="btn primary">Simpan</button>
    </footer>
  </form>
</section>
```

`styles.css`: `.settings-card` memakai `.card` (tinggi penuh window settings) dengan `overflow: hidden`; `#settings-form` flex column `flex:1; min-height:0`; `.settings-header h1` 16px; `.settings-body` `overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:12px; padding-right:4px`; `.field-group` border 1px solid `#21262d`, radius 8px, padding 10px 12px; `.group-head` flex space-between align center; `.group-title` 12px semibold `#f0f6fc`; `.hint` 11px `#8b949e` margin 0; `.roots-list` max-height 96px overflow-y auto, `.root-row` flex align center gap 8px, path 12px `word-break: break-all`; textarea/input teks latar `#0d1117`, border `#30363d`, teks `#f0f6fc`, radius 6px, font 12px; textarea lebar 100%, resize none, box-sizing border-box; `.radio`, `.toggle` flex align center gap 8px font 13px margin 4px 0; `.form-error` warna `#f85149`, font 12px, `white-space: pre-line`, margin 0; `.settings-footer` flex justify-end gap 8px padding-top 10px; `.btn` latar `#21262d` border `#30363d` teks `#f0f6fc` radius 6px padding 6px 12px font 12px, `.btn.small` padding 4px 8px, `.btn.primary` latar `#238636` border `#2ea043`, semua tombol `-webkit-app-region: no-drag`; `.btn:disabled` opacity .5. Pastikan total tinggi settings muat 540px dan `.settings-body` bisa di-scroll.

`app.js`: tambahkan state `settingsOpen = false`, `draft = null`, `saving = false`; referensi elemen baru.
- `buildDraft(config)`: salinan `{ roots: [...config.roots], authorMode: config.authorMode, emails: [...config.emails], alwaysOnTop: config.alwaysOnTop, launchAtLogin: config.launchAtLogin }`.
- `openSettings()`: bila sudah terbuka atau `!latestState` return; set `settingsOpen = true`, `draft = buildDraft(latestState.config)`; isi radio, `#emails-input.value = draft.emails.join('\n')`, checkbox, `#launch-at-login-input.disabled = latestState.canAutoStart === false`, `#launch-at-login-hint.hidden = latestState.canAutoStart !== false`, `#cancel-settings-btn.disabled = Boolean(latestState.needsSettings)`, sembunyikan `#form-error`; sembunyikan `#widget-view`, tampilkan `#settings-view`; `renderRoots()`, `updateEmailVisibility()`, `void api.setSettingsOpen(true)`.
- `closeSettings()`: bila belum terbuka return; `settingsOpen = false; saving = false`; sembunyikan settings, tampilkan widget, `void api.setSettingsOpen(false)`, panggil `renderWidget(latestState)`.
- `renderRoots()`: kosongkan `#roots-list` dengan `replaceChildren()`; bila kosong tampilkan `<p class="hint">Belum ada folder. Klik "Tambah folder".</p>`; tiap root buat `.root-row` berisi `<span>` dengan `textContent = root` dan `<button type="button" class="btn small">Hapus</button>` dengan `aria-label = Hapus folder ${root}`; klik menghapus indeks dari `draft.roots` lalu `renderRoots()`. Semua teks lewat `textContent`.
- `updateEmailVisibility()`: `#email-field.hidden = !#author-mode-emails.checked`.
- Event: `#settings-btn` → `openSettings()`; `#add-folder-btn` → nonaktifkan sementara, `const path = await api.pickFolder()`, aktifkan lagi; bila `path` dan belum ada di `draft.roots` (bandingkan lowercase), push dan `renderRoots()`; radio `change` → `updateEmailVisibility()`; `#cancel-settings-btn` → bila `!latestState.needsSettings` panggil `closeSettings()`; `#settings-form` `submit` → `event.preventDefault(); saveSettings()`.
- `saveSettings()`: cegah dobel saat `saving`; nonaktifkan `#save-settings-btn`, sembunyikan error; susun payload dari `draft.roots` (salinan), radio terpilih, `#emails-input.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean)`, checkbox; `const res = await api.saveSettings(payload)`; bila `!res?.ok` tampilkan `(res?.errors ?? ['Gagal menyimpan pengaturan.']).join('\n')` di `#form-error` dan biarkan settings terbuka; bila sukses `draft = null; closeSettings()`; `catch` tampilkan error; `finally` aktifkan kembali tombol simpan bila settings masih terbuka.
- `handleState(state)`: setelah `renderWidget`, bila `state.needsSettings && !settingsOpen` panggil `openSettings()`; bila `settingsOpen` perbarui `#cancel-settings-btn.disabled = Boolean(state.needsSettings)` (tanpa menimpa draft).
- Klik gear tidak lagi di-disable; tombol close widget tetap memanggil `api.hide()`.

- [x] **Step 5: Jalankan seluruh test**

Run: `npm test` → semua PASS.

- [x] **Step 6: Smoke test settings end-to-end**

Jalankan aplikasi dengan `APPDATA` diarahkan ke folder sementara (agar config asli tidak tersentuh) dan `npm start -- --remote-debugging-port=9222` di background. Lewat CDP (`http://127.0.0.1:9222/json`, WebSocket, `Runtime.evaluate` + `Page.captureScreenshot`):
1. Klik `#settings-btn`; pastikan `#settings-view` terlihat dan window settings tertangkap di screenshot.
2. Pilih `#author-mode-all`, klik `#save-settings-btn`; tunggu; pastikan `#settings-view` tersembunyi lagi, `#widget-view` terlihat, dan mode `all` tersimpan di `config.json` folder sementara.
3. Klik `#settings-btn` lagi, klik `#cancel-settings-btn`; pastikan kembali ke widget tanpa error.
Hentikan proses aplikasi dan hapus folder sementara. Bila CDP tidak tersedia, verifikasi dengan screenshot desktop dan catat hasilnya.

- [x] **Step 7: Commit**

```powershell
git add src/main/window-position.js test/window-position.test.js src/main/main.js src/preload/preload.js src/renderer
git commit -m "feat: add in-window settings for folders, authors, and preferences"
```

---

### Task 10: Packaging Windows, README, dan verifikasi akhir

**Files:**
- Modify: `package.json` (field `description`, `author`, dan blok `build`), `README.md`

**Interfaces:**
- Consumes: seluruh aplikasi Task 1–9.
- Produces: installer NSIS x64 dan folder `release/win-unpacked/`; dokumentasi penggunaan.

- [x] **Step 1: Tambah konfigurasi electron-builder**

Di `package.json` tambahkan `"description": "Widget desktop aktivitas commit Git lokal ala GitHub"`, `"author": "Local Activity"`, dan:
```json
"build": {
  "appId": "com.localactivity.widget",
  "productName": "Local Activity",
  "directories": { "output": "release", "buildResources": "assets" },
  "files": ["src/**/*", "assets/**/*", "package.json"],
  "win": { "target": [{ "target": "nsis", "arch": ["x64"] }], "icon": "assets/icon.ico" },
  "nsis": {
    "oneClick": false,
    "perMachine": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "runAfterFinish": true
  }
}
```
Run: `npm run pack` → harus menghasilkan `release/win-unpacked/Local Activity.exe` tanpa error. Bila electron-builder menolak `assets/icon.ico`, perbaiki generator ikon (ukuran/format ICO) dan ulangi sampai valid.

- [x] **Step 2: Lengkapi README.md**

Ganti README sementara dengan dokumentasi berisi: deskripsi singkat dan fitur; kebutuhan (Windows 10/11 x64, Git di PATH; Node 24 + npm hanya untuk development); cara menjalankan (`npm install`, `npm start`); cara test (`npm test`); cara build (`npm run dist`, hasil di `release/`); cara memasang installer NSIS (per-user, tanpa admin) dan catatan auto-start (default aktif di aplikasi terpasang, bisa dimatikan di Settings/tray; di mode development toggle dinonaktifkan); cara memakai settings (tambah folder mana pun di drive mana pun, cari repo hingga 6 level, mode email vs semua penulis); aturan penghitungan commit (semua branch lokal + HEAD, tanpa merge, author date lokal, dedupe hash, email case-insensitive); lokasi data `%APPDATA%\local-activity-widget`; privasi (tanpa jaringan, Git hanya dibaca); struktur proyek singkat dan cara mengganti ikon (`npm run icons`).

- [x] **Step 3: Verifikasi lengkap**

1. `npm test` → semua test PASS.
2. `npm run dist` → `release/Local Activity Setup 1.0.0.exe` dan `release/win-unpacked/Local Activity.exe` ada.
3. Smoke test build terpaket dengan data terisolasi (tidak menyentuh config atau autostart pengguna):
   ```powershell
   $env:APPDATA = "$env:TEMP\local-activity-packaged-appdata"
   $env:LOCAL_ACTIVITY_DISABLE_AUTOSTART = "1"
   Start-Process "C:\kuliah\local-activity-widget\release\win-unpacked\Local Activity.exe"
   ```
   Tunggu ±8 detik, ambil screenshot desktop, pastikan widget tampil dengan data dari `C:\kuliah` (config awal dibuat di folder APPDATA sementara, email terdeteksi dari git global), lalu hentikan proses aplikasi tersebut dan hapus folder sementara. Pastikan `HKCU:\Software\Microsoft\Windows\CurrentVersion\Run` tidak mendapat entri baru.
4. Jalankan `npm start` sekali lagi dengan `APPDATA` sementara untuk memastikan mode development tetap berjalan dan toggle auto-start nonaktif.
5. `git status` bersih setelah commit.

- [x] **Step 4: Commit**

```powershell
git add package.json README.md
git commit -m "docs: add Windows packaging config and usage guide"
```

---

## Catatan Self-Review Rencana

- **Cakupan spec:** config/first-run & cache fingerprint (Task 1, 6, 7), heatmap/tooltip/legenda (Task 2, 8), aturan hitung (Task 3, 4, 5), discovery folder mana pun (Task 4), settings folder/penulis/toggle + dialog native (Task 9), tray/auto-start/posisi (Task 8, 9, window-position), keamanan IPC/CSP/Git read-only (Task 4, 5, 8, 9), packaging (Task 10).
- **Konsistensi tipe:** `State`/`meta`/`result` konsisten antara Task 5–9; nama channel IPC dan method preload sama di Task 8–9; `window-position` helper dipakai sesuai sinyalnya.
- **Review Focus:** kelima butir memiliki test di Task 2, 3, 4, 5, 6, 7.
