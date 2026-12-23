# Local Activity — Design Widget Aktivitas Commit Lokal

Tanggal: 2026-12-23
Status: menunggu persetujuan

## Ringkasan

Local Activity adalah widget desktop Windows yang menampilkan peta kontribusi ala
GitHub (grid 53 minggu) berdasarkan commit dari repo Git lokal di komputer
pengguna. Widget selalu terlihat di desktop, diperbarui otomatis, dan bisa dibuka
otomatis saat login.

Lokasi proyek: `C:\kuliah\local-activity-widget`.
Nama aplikasi: **Local Activity**.

## Kenapa

Pengguna ingin melihat kebiasaan commit lokal sekilas tanpa membuka GitHub.
Karena tujuannya "praktis", widget harus selalu terlihat, tidak merepotkan saat
dipakai, dan langsung memberi gambaran aktivitas setahun terakhir.

## Tujuan, Non-Tujuan, Anti-Tujuan

**Tujuan**

- Menampilkan grid kontribusi 53 minggu yang mirip grafik kontribusi GitHub.
- Menghitung commit dari repo Git lokal yang bisa dipilih folder induknya.
- Selalu terlihat di desktop, ringan diurus, dan mulai otomatis saat login.
- Tetap berfungsi tanpa internet dan tanpa akun GitHub.

**Non-tujuan (v1)**

- Tidak mengambil data dari GitHub API atau repo remote.
- Tidak menampilkan PR, issue, review, atau status push.
- Tidak mengubah repo Git, konfigurasi Git, atau membuat commit.
- Tidak multi-user/team dan tidak menyediakan installer macOS/Linux.
- Tidak ada code signing atau auto-update.

**Anti-tujuan (kalau terjadi, anggap gagal)**

- Memindai seluruh disk tanpa batas.
- Membuat widget yang mengganggu fokus atau mencuri fokus saat muncul.
- Menjalankan perintah shell dari input pengguna atau memodifikasi repo.
- Membuat widget yang diam-diam menghitung commit orang lain sebagai milik pengguna.

## Batasan

- Target: Windows 11 x64 (mesin ini).
- Toolchain tersedia: Node 24, npm 11, Git 2.56. Tidak ada Rust/.NET.
- Runtime tidak butuh internet. Pemasangan paket saat development butuh npm.
- UI berbahasa Indonesia; kode, nama file, dan identifier berbahasa Inggris.

## Pendekatan yang Dipertimbangkan

1. **Electron (dipilih pengguna).** Jendela frameless yang selalu di atas,
   tampilan HTML/CSS sehingga heatmap bisa dibuat sangat mirip GitHub, dan bisa
   jalan otomatis saat login. Trade-off: memakai sekitar 100–200 MB RAM karena
   membawa runtime Chromium.
2. **Rainmeter skin.** Jauh lebih ringan, tetapi butuh Rainmeter terpasang dan
   pembuatan skin lebih repot untuk tampilan dan interaksi.
3. **PowerShell + WPF.** Tanpa runtime besar, tetapi heatmap dan interaksi jauh
   lebih repot dan hasilnya kurang mulus.

Electron dipilih karena paling cepat jadi, paling fleksibel untuk tampilan
GitHub-like, dan toolchain-nya sudah tersedia.

## Keputusan Produk

Yang sudah ditentukan pengguna: widget desktop, memakai Electron.

Yang merupakan keputusan pembuat (bukan dari pengguna, bisa dikoreksi):

- Nama "Local Activity" dan lokasi proyek di `C:\kuliah\local-activity-widget`.
- Tampilan tahun penuh (53 kolom) dengan tema gelap ala GitHub.
- Folder yang dipantau bisa lebih dari satu dan pengguna bebas memilih folder
  mana pun di drive mana pun, bukan hanya di bawah `C:\kuliah`. `C:\kuliah`
  hanya saran awal bila ada dan bisa dihapus/diganti; bila tidak ada, settings
  terbuka dan meminta folder. Folder yang dipilih boleh berupa repo itu sendiri,
  folder induk berisi banyak repo, atau folder biasa yang di dalamnya ada repo.
- Email penulis diambil dari `git config --global user.email` saat pertama jalan.
  Bila email global tidak ada, settings otomatis terbuka dan pengguna harus
  memasukkan email atau secara eksplisit memilih "Semua penulis" sebelum bisa
  menyimpan; widget tidak pernah diam-diam menghitung semua penulis.
- Commit dihitung dari semua branch lokal, bukan hanya branch aktif.
- Cache hanya ditampilkan bila dibuat dengan pengaturan folder dan penulis yang
  sama dengan pengaturan saat ini.
- Close (X) menyembunyikan widget ke tray; Quit lewat menu tray.
- Auto-start saat login aktif secara default pada build terpaket.

## Perilaku Produk

### Tampilan utama

- Jendela frameless, transparan di luar kartu, tidak muncul di taskbar, dan
  selalu di atas jendela lain secara default.
- Ukuran ringkas sekitar 800 x 250 px (tidak resizable). Posisi default di kanan
  bawah area kerja layar utama (di atas taskbar), lalu posisi diingat setelah
  dipindahkan.
- Kartu bergaya GitHub dark: latar `#0d1117`, border `#30363d`, sudut membulat,
  teks terang, dan sel hijau bertingkat. Font sistem (Segoe UI Variable).
- Header berisi judul kecil, total commit dalam rentang yang ditampilkan
  ("N commit dalam setahun terakhir"), jumlah repo, dan waktu pembaruan terakhir.
  Di kanan ada tombol refresh dan gear (settings).
- Grid: 53 kolom minggu, 7 baris hari, kolom pertama = Minggu, sesuai GitHub.
  Label bulan singkat berbahasa Indonesia (Jan, Feb, Mar, Apr, Mei, Jun, Jul,
  Agu, Sep, Okt, Nov, Des). Label hari: Sen, Rab, Jum.
- Sel masa depan di minggu berjalan ditampilkan sebagai kotak kosong redup dan
  tidak punya tooltip. Sel hari ini diberi outline tipis.
- Hover sel menampilkan tooltip: tanggal lengkap dan jumlah commit, misalnya
  "Rab, 23 Des 2026 · 3 commit". Untuk 0: "Tidak ada commit".
- Skala warna: 0 = kosong; 1–4 = `ceil(count / max * 4)` dibatasi 1..4, dengan
  `max` adalah jumlah commit tertinggi dalam rentang yang ditampilkan. Jika
  `max` = 0 semua sel kosong.
- Legenda di bawah: "Sedikit" [0][1][2][3][4] "Banyak".
- Rentang: mulai Minggu dari minggu 52 minggu lalu sampai Sabtu minggu ini.
  Total di header = jumlah commit dari tanggal mulai sampai hari ini (tidak
  termasuk hari masa depan).
- Anda bisa menggeser jendela dengan menahan area header (drag region Electron);
  tombol dan grid tidak ikut menjadi drag region.

### State khusus

- **Memindai:** widget tetap menampilkan hasil terakhir (dari cache) dengan
  indikator kecil "Memperbarui…" sampai scan selesai.
- **Belum ada data:** pesan "Belum ada commit di rentang ini" di area grid tetap
  digambar kosong, plus ajakan membuka settings bila folder/email belum diatur.
- **Error:** bila Git tidak ditemukan, tampilkan pesan jelas dan tombol Coba lagi.
  Bila sebagian repo gagal dibaca, repo itu dilewati dan ikon peringatan kecil
  muncul dengan tooltip berisi nama repo yang gagal.

### Settings (di dalam jendela yang sama)

- Gear membuka tampilan settings yang menggantikan isi widget; jendela melebar
  ke tinggi sekitar 500 px dan kembali ke ukuran widget saat ditutup.
- Isi:
  - **Folder yang dipantau:** daftar folder, tombol "Tambah folder" yang membuka
    dialog pemilih folder native Windows tanpa batasan ke folder proyek atau
    drive tertentu, dan hapus per baris. Pengguna bisa memilih folder di drive
    mana pun yang terlihat oleh Windows (termasuk folder repo itu sendiri atau
    folder induk yang berisi banyak repo). Minimal satu folder harus ada untuk
    menyimpan.
  - **Penulis yang dihitung:** pilihan radio "Hanya email tertentu" (default)
    atau "Semua penulis". Pada mode email, tampil daftar email (satu per baris
    atau chip), tidak case-sensitive, dan minimal satu email wajib diisi untuk
    menyimpan. Saat pertama kali, daftar diisi dari
    `git config --global user.email` bila ada; bila tidak ada, settings otomatis
    terbuka dan tidak bisa disimpan sampai email diisi atau "Semua penulis"
    dipilih.
  - **Selalu di atas:** toggle, default aktif.
  - **Mulai otomatis saat login:** toggle, default aktif untuk build terpaket.
    Di mode development toggle ditampilkan nonaktif dengan keterangan bahwa opsi
    ini berlaku di aplikasi terpasang, agar tidak mendaftarkan `electron.exe` ke
    startup Windows.
  - Tombol **Simpan** dan **Batal**. Simpan memvalidasi, menulis config, memicu
    scan ulang, lalu kembali ke tampilan widget. Batal membuang perubahan.
- Selama settings terbuka, tombol refresh tidak ditampilkan.

### Tray dan siklus hidup

- Hanya boleh ada satu instance. Membuka aplikasi lagi menampilkan widget yang
  sudah ada.
- Tray icon dengan menu: Tampilkan/Sembunyikan, Segarkan, Selalu di atas
  (checkbox), Mulai saat login (checkbox), dan Keluar.
- Tombol X di widget menyembunyikan ke tray, tidak keluar aplikasi.
- Keluar benar-benar menghentikan proses dan tray.
- Karena selalu di atas, widget tidak boleh merebut fokus saat muncul/refresh.
- Scan ulang dipicu saat: aplikasi siap, setiap 60 detik, setelah settings
  disimpan, saat menu Segarkan diklik, dan saat widget difokuskan.
- Scan berikutnya tidak dimulai bila scan sebelumnya masih berjalan.
- Posisi jendela disimpan saat dipindahkan dan divalidasi terhadap monitor yang
  ada saat ini; bila monitor sudah tidak ada, kembali ke posisi default.

## Aturan Penghitungan Commit

1. **Penemuan repo.** Setiap folder yang dipantau boleh berada di drive mana pun
   dan tidak harus berupa repo. Telusuri setiap folder yang dipantau sampai
   kedalaman maksimal 6, tidak mengikuti symlink/junction, dan melewati folder berat
   (`node_modules`, `vendor`, `dist`, `build`, `.next`, `.nuxt`, `target`,
   `venv`, `.venv`, `__pycache__`). Folder yang memiliki `.git` (direktori atau
   file worktree) adalah repo; setelah ditemukan, jangan telusuri isinya lagi.
   Folder root itu sendiri boleh jadi repo. Bare repo tidak dicari.
2. **Pengambilan commit.** Untuk tiap repo jalankan Git read-only tanpa shell
   untuk mengambil commit yang reachable dari semua branch lokal dan HEAD
   (termasuk detached HEAD). Commit yang hanya ada di remote-tracking branch,
   tag, stash, atau reflog tidak dihitung. Repo tanpa commit dilewati.
3. **Filter.** Merge commit dikecualikan. Pada mode `emails`, hanya commit
   dengan email penulis yang sama dengan salah satu email di daftar
   (case-insensitive, exact match) yang dihitung. Pada mode `all` (hanya bisa
   dipilih eksplisit di settings), semua penulis dihitung.
4. **Tanggal.** Pengelompokan hari memakai tanggal author date (bukan committer
   date) yang dikonversi ke zona waktu lokal mesin saat scan.
5. **Deduplikasi.** Commit dihitung sekali berdasarkan SHA-1/SHA-256 hash-nya,
   meski reachable dari banyak branch.
6. **Agregasi.** Jumlah per hari dijumlahkan dari semua repo. Total header,
   skala warna, dan tooltip dihitung dari data harian ini.

Konsekuensi yang diterima: commit yang di-rebase/amandemen menjadi hash baru
dihitung sebagai commit baru; commit dengan email berbeda tidak dihitung bila
filter email aktif; commit di WSL/remote tidak terlihat.

## Arsitektur

- **Main process (Node/CommonJS):** pemilik tunggal window, tray, config, cache,
  pemindai repo, pemanggilan Git, dan auto-start. Tidak ada logika UI di sini.
- **Preload:** mengekspos API sempit lewat `contextBridge` (ambil state awal,
  minta refresh, ambil/simpan settings, pilih folder, aksi jendela/tray, dan
  listener event scan).
- **Renderer:** HTML/CSS/JavaScript vanilla tanpa framework dan tanpa bundler.
  Tidak punya akses Node. Menggambar heatmap dari hasil agregat main process dan
  menangani interaksi.
- **Modul shared murni:** matematika tanggal/rentang grid, agregasi harian,
  tingkat intensitas, parsing output Git, validasi config. Dipakai unit test
  tanpa Electron.
- **Data flow:** renderer minta state awal → main kirim cache hanya bila
  `fingerprint`-nya cocok dengan config saat ini → main scan di background → main
  kirim hasil terbaru + status ke renderer.
- **Penyimpanan:** `%APPDATA%\local-activity-widget\config.json` dan
  `cache.json`, ditulis atomik (file sementara lalu rename) dengan `version`
  skema. Config rusak/tidak valid → kembali ke default dengan aman, jangan crash.
- **Fingerprint cache:** hash deterministik dari `roots` (terurut, dinormalisasi),
  `authorMode`, dan `emails` (lowercase, terurut). Cache dengan fingerprint beda
  tidak pernah ditampilkan; renderer menerima state kosong/loading dan menunggu
  scan baru. Menyimpan settings langsung mengosongkan data lama di renderer.
- **Scan dan perubahan settings:** setiap scan punya ID generasi. Menyimpan
  settings membatalkan scan yang sedang berjalan (proses Git yang masih hidup
  dihentikan), membuang hasil scan lama, lalu memulai scan baru dengan config
  terbaru. Pemicu lain saat scan berjalan (refresh manual, timer, fokus) hanya
  menandai `pendingRescan`; setelah scan selesai, satu scan baru dijalankan
  dengan config terbaru. Hasil dari generasi yang sudah tidak berlaku tidak
  pernah dikirim ke renderer maupun ditulis ke cache.
- **Dependensi:** hanya `electron` dan `electron-builder` sebagai devDependency.
  Tidak ada dependensi runtime tambahan.

### Bentuk data config

- `version`: 1
- `roots`: array path folder yang dipantau
- `authorMode`: `"emails"` (default) atau `"all"`
- `emails`: array string email penulis (wajib tidak kosong bila `authorMode`
  adalah `"emails"`)
- `alwaysOnTop`: boolean
- `launchAtLogin`: boolean
- `windowBounds`: `{ x, y }` atau null

### Bentuk hasil scan (ringkas)

- `fingerprint`: fingerprint config yang dipakai saat scan
- `days`: map `YYYY-MM-DD` → jumlah commit
- `total`: total dalam rentang tampilan
- `repoCount`: jumlah repo yang berhasil dipindai
- `failedRepos`: daftar `{ name, reason }`
- `scannedAt`: ISO timestamp
- `gitAvailable`: boolean

## Keamanan dan Ketahanan

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` untuk
  renderer; preload hanya memakai `contextBridge` dan `ipcRenderer`.
- CSP ketat di HTML (`default-src 'self'`), tanpa konten remote, tanpa navigasi
  atau `window.open` baru.
- Semua argumen IPC divalidasi di main. Path folder dipilih lewat dialog native
  atau berasal dari config tervalidasi.
- Git selalu dipanggil dengan `spawn`/`execFile` argumen array, `shell: false`,
  `windowsHide: true`, timeout per panggilan (20 detik), dan konkurensi scan
  dibatasi (4 repo sekaligus).
- Kegagalan satu repo tidak menggagalkan scan keseluruhan.
- Tidak ada request jaringan saat runtime.

## Pengujian dan Verifikasi

- Unit test (test runner bawaan Node) untuk: parsing output Git, filter email,
  pengelompokan tanggal lintas zona waktu, rentang 53 minggu, sel masa depan,
  tingkat intensitas, total header, validasi/normalisasi config, dan penemuan
  repo pada folder sementara dengan repo Git asli (termasuk folder bernama
  spasi, nested repo, pengecualian folder).
- Integration test untuk scan beberapa repo fixture: hitung total, dedup lintas
  branch, merge dikecualikan, email lain tidak dihitung.
- Smoke test aplikasi Electron: jalankan `npm start`, pastikan window muncul,
  tidak error di console, data tampil, settings bisa disimpan, dan posisi
  tersimpan. Bila memungkinkan ambil tangkapan layar jendela untuk verifikasi
  visual.
- Build terpaket dengan `electron-builder` (target Windows x64) dan pastikan
  hasil build bisa dijalankan. Auto-start hanya diuji pada build terpaket tanpa
  mengubah startup pengguna secara permanen.

## Yang Diserahkan ke Builder

- Versi Electron/electron-builder terbaru yang stabil dan konfigurasi packaging
  (target NSIS atau portable) selama hasil akhirnya mudah dijalankan pengguna.
- Detail visual (ukuran sel, spasi, bayangan, ikon tray) selama tetap mendekati
  GitHub dark dan ukuran ringkas.
- Nama channel IPC, struktur file internal, dan pemilihan ESM/CommonJS di main.
- Apakah settings memakai satu halaman gulir atau beberapa bagian, selama semua
  field dan perilaku di atas ada.
- Membuat ikon aplikasi/tray sederhana bernuansa grid hijau.

## Di Luar Cakupan v1

- Code signing, auto-update, dan installer non-Windows.
- Klik sel untuk melihat daftar commit, filter per repo, atau multi-widget.
- Dukungan Bahasa Inggris dan pengaturan zona waktu manual.
- Sinkronisasi atau pengiriman data ke mana pun.
