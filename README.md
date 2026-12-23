# Local Activity

Local Activity adalah widget desktop Windows yang menampilkan heatmap 53 minggu
dari commit Git lokal. Aplikasi berjalan tanpa jaringan dan menghitung hanya
data yang ada di komputer pengguna.

## Fitur

- Heatmap kontribusi ala GitHub dengan rentang setahun terakhir.
- Pilihan folder yang dipantau, termasuk folder di drive mana pun.
- Filter berdasarkan satu atau beberapa email penulis, atau semua penulis.
- Widget selalu di atas, posisi tersimpan, tray icon, dan mulai saat login.
- Cache aman dengan fingerprint pengaturan dan pemindaian ulang otomatis.

## Kebutuhan

- Windows 10/11 x64.
- Git tersedia di `PATH`.
- Untuk development: Node.js 24 dan npm 11.

## Menjalankan dari source

```powershell
npm install
npm start
```

Mode development tidak mendaftarkan aplikasi ke startup Windows. Toggle
"Mulai otomatis saat login" dinonaktifkan pada mode ini.

## Pengujian

```powershell
npm test
```

Test menggunakan runner bawaan Node.js dan fixture Git sementara.

## Build Windows

```powershell
npm run pack
npm run dist
```

`npm run pack` membuat folder `release/win-unpacked/`. `npm run dist` membuat
installer NSIS per-user di `release/`.

Installer NSIS:

- tidak memerlukan akses admin;
- memungkinkan pemilihan folder instalasi;
- membuat shortcut desktop dan Start Menu;
- dapat dijalankan setelah instalasi.

Pada aplikasi terpasang, mulai otomatis saat login aktif secara default dan
dapat dimatikan melalui Settings atau menu tray.

## Penggunaan

1. Buka Settings lewat tombol gear.
2. Tambah satu atau beberapa folder yang dipantau. Folder boleh berupa repo
   itu sendiri atau folder induk yang berisi repo.
3. Pilih "Hanya email tertentu" dan isi satu email per baris, atau pilih
   "Semua penulis".
4. Simpan. Aplikasi akan memindai repo hingga kedalaman 6 level.

Pencarian melewati folder berat seperti `node_modules`, `vendor`, `dist`,
`build`, dan `.venv`, serta tidak mengikuti symlink/junction.

## Aturan penghitungan

- Commit diambil dari semua branch lokal dan HEAD, termasuk detached HEAD.
- Commit merge dikecualikan.
- Commit remote-only, tag, stash, dan reflog tidak dihitung.
- Tanggal dikelompokkan berdasarkan author date dalam zona waktu lokal.
- Hash commit didedupikasi, meski reachable dari banyak branch.
- Mode email memakai pencocokan exact, case-insensitive.

## Data dan privasi

Config dan cache disimpan di:

```text
%APPDATA%\local-activity-widget\
```

Aplikasi tidak mengirim data ke jaringan. Git hanya dipanggil dalam mode
read-only tanpa shell. Satu repo yang rusak tidak menggagalkan pemindaian
repo lainnya.

## Struktur proyek

- `src/main/` - Electron main process, scanner, config, cache, dan tray.
- `src/preload/` - API sempit untuk renderer.
- `src/renderer/` - UI HTML/CSS/JavaScript vanilla.
- `src/shared/` - tanggal, parsing Git, config, dan view model heatmap.
- `test/` - unit dan integration test.

## Ikon

Ikon aplikasi dan tray dibuat tanpa dependensi tambahan:

```powershell
npm run icons
```
