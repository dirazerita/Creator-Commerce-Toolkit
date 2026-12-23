# Arsitektur Creator Commerce Toolkit

Dokumen ini menjelaskan susunan kode dan aturan yang dipakai di semua modul.

## Ringkas

- **Electron + React + TypeScript + Vite** (electron-vite). Main process bundel CJS (`out/main`), preload (`out/preload`), renderer (`out/renderer`).
- **IPC aman**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Renderer hanya memakai `window.cct.invoke(channel, ...args)` dengan awalan kanal yang diizinkan (`app:`, `dialog:`, `jobs:`, `templates:`, `license:`, `settings:`, `video:`, `clipper:`, `seller:`) dan `window.cct.on(event)` untuk `jobs:update`, `clipper:progress`, `app:event`.
- **Proses berat** (FFmpeg, whisper.cpp, sharp) berjalan di main process / child process, tidak di renderer.
- **SQLite** lewat `sql.js` (WebAssembly, tanpa modul native) di `src/main/core/db.ts`. Tabel: `kv`, `templates`, `jobs`, `projects`, `price_history`.
- **FFmpeg** dari `ffmpeg-static`, **ffprobe** dari `ffprobe-static` (di-unpack dari asar). **whisper.cpp** sebagai binary sidecar di `resources/bin/whisper/` (diunduh workflow CI dari rilis resmi whisper.cpp) atau path manual di Pengaturan. Model whisper diunduh saat pertama dipakai ke `userData/models`.
- **sharp** untuk foto, **SheetJS (`xlsx`)** untuk Excel/CSV.
- Semua teks UI dan pesan error dalam **Bahasa Indonesia**.

## Struktur folder

```
src/shared/            Logika murni tanpa Node/Electron (bisa diuji & dipakai renderer)
  types.ts             Tipe bersama (Job, Settings, Template, LicenseState, ProbeInfo…)
  constants.ts         Preset platform, kualitas, batas gratis, model whisper, variabel template
  template.ts          renderTemplate({nama_produk}), parseNumber, formatRupiah, hashtag
  subtitle.ts          Segment/Word, SRT parse/format, chunk kata, pemetaan waktu
  ass.ts               Pembuat ASS untuk hook/teks/subtitle (burn via libass)
  filename.ts          sanitize, pola rename, cocokkan nama file ke produk
  margin.ts            Kalkulator margin & harga minimum
  errors.ts            UserError + friendlyError (pesan Bahasa Indonesia)
  templates-builtin.ts Perpustakaan template bawaan + checklist posting

src/main/
  index.ts             Bootstrap, jendela, CSP, protokol media, registrasi modul, --smoke-test
  app-ipc.ts           Handler bersama (status, dialog, antrean, template, lisensi, pengaturan, update)
  smoke.ts             Smoke test tanpa UI untuk CI
  core/runtime.ts      Path binary/font/temp (tanpa import electron)
  core/ffmpeg.ts       runFfmpeg (progres, batal), probe, extractFrame, detectSilence
  core/jobs.ts         Antrean batch (registerRunner, createJob, cancel, retryFailed, riwayat)
  core/db.ts           SQLite (kv, proyek)
  core/license.ts      Token lisensi Ed25519 offline, aktivasi online, batas paket
  core/templates.ts    CRUD template + impor/ekspor
  core/ipc.ts          handle(channel, fn) -> {ok,data}|{ok:false,error}
  core/events.ts       broadcast(event, payload)
  core/media-protocol.ts  cct-media:// untuk pratinjau video/foto lokal
  modules/video/       Batch Video Affiliate Studio
  modules/clipper/     AI Clipper & Subtitle Studio
  modules/seller/      Seller Listing & Promo Batch Studio

src/renderer/src/
  App.tsx              Sidebar & navigasi
  lib/api.ts           call(), mediaUrl(), useJob(), useActiveJobs(), useAsync(), usePersistentState()
  lib/nav.ts           useNav()
  components/ui.tsx    Button, Card, Field, Input, Select, Toggle, Tabs, Modal, DropZone, Alert, toast…
  components/JobPanel.tsx      Panel progres pekerjaan (batal, ulangi gagal, salin log, buka folder)
  components/TemplateField.tsx Pilih template + chip variabel
  components/LimitNotice.tsx   Peringatan batas paket gratis
  pages/               Beranda, Antrean, Template, Lisensi, Pengaturan
  modules/<modul>/     Halaman tiap modul
```

## Pola modul

1. File pipeline (mis. `modules/video/render.ts`) **tidak mengimpor `electron`**, agar bisa diuji di Node dengan FFmpeg sistem (`CCT_FFMPEG_PATH`, `CCT_FFPROBE_PATH`).
2. `modules/<modul>/ipc.ts` mengekspor `register<Modul>Module()` yang:
   - memanggil `registerRunner('<modul>', { runItem, concurrency, beforeJob, afterJob })` dari `core/jobs`,
   - mendaftarkan handler `handle('<modul>:aksi', fn)`.
3. Memulai batch: handler membuat pekerjaan dengan `createJob({ module, name, outputDir, options, items:[{label, payload}] })` lalu mengembalikan `Job`. Renderer menampilkan `<JobPanel job={useJob(id)} />`.
4. Sebelum membuat pekerjaan, panggil `assertWithinLimit('videoPerBatch' | 'clipsPerVideo' | 'skuPerProject', jumlah)` dari `core/license`.
5. Error dilempar sebagai `UserError('pesan Bahasa Indonesia')` atau error biasa (diterjemahkan `friendlyError`). Error satu item tidak menghentikan item lain.
6. Jalankan FFmpeg dengan `cwd` = folder kerja sementara dan path ASS/font relatif (`subtitles=overlay.ass:fontsdir=fonts`) agar aman untuk path Windows (huruf drive, spasi, tanda kutip).

## Lisensi

- Token = `base64url(payload JSON).base64url(tanda tangan Ed25519)`. Payload: `{v, code, plan, deviceId, maxDevices, issuedAt, updatesUntil, name?}`.
- Aplikasi memverifikasi offline dengan kunci publik di `src/main/core/license-public-key.ts` (bisa diganti saat build lewat `MAIN_VITE_LICENSE_PUBLIC_KEY`).
- Aktivasi online: `POST {licenseServerUrl}/activate.php` → `{ok, token}`. Lepas: `POST {licenseServerUrl}/deactivate.php`. Contoh server PHP di `server/`.
- Aktivasi manual: admin menjalankan `npm run license:issue -- --plan pro --device <ID>` lalu pengguna menempel token di halaman Lisensi.
