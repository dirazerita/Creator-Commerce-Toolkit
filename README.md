# Creator Commerce Toolkit

Aplikasi desktop **Windows** untuk affiliate, kreator, dan seller online Indonesia. Mengolah file milik pengguna sendiri **secara lokal**:
video affiliate, video panjang, dan katalog produk. Tanpa login akun platform, tanpa bot, tanpa langganan bulanan wajib.

Spesifikasi produk: `docs/` dan dokumen "Detail Produk Creator Commerce Toolkit" (versi 1.0, 23 Desember 2026).

## Modul

| Modul | Isi |
|---|---|
| **Batch Video Affiliate Studio** | Impor banyak video/folder, data produk CSV/Excel, preset TikTok/Shopee Video/Reels/Shorts/1:1/16:9, crop tengah/manual/latar blur, hook berotasi di area aman, logo, nama akun, subtitle SRT, kompres, normalisasi audio, potong awal/akhir, kecepatan, thumbnail, rename massal, caption + hashtag + pengingat disclosure, checklist posting, pratinjau ponsel & render pratinjau |
| **AI Clipper & Subtitle Studio** | Proyek video panjang, transkripsi lokal whisper.cpp (model kecil/sedang/besar diunduh saat dipakai), editor transkrip (cari, edit, gabung, pisah, ekspor TXT/SRT), klip dari transkrip, saran potong dari jeda, buang jeda kosong, subtitle kata-per-kata/kalimat, ekspor 9:16 massal + caption + thumbnail |
| **Seller Listing & Promo Batch Studio** | Impor katalog Excel/CSV + pemetaan kolom + validasi, contoh katalog, batch foto (ukuran marketplace, crop/latar putih/blur, frame promo, badge diskon, watermark, kompres, rename SKU, sebelum-sesudah), generator judul & deskripsi, batas karakter, kata berisiko, edit massal, kalkulator margin & harga minimum dengan rumus terlihat, riwayat harga, ekspor CSV/Excel/folder foto/laporan perubahan, backup otomatis |

Fitur bersama: beranda (status FFmpeg & model, statistik, pekerjaan terakhir, paket aktif), antrean batch (progres per file & total, estimasi waktu, batal, ulangi yang gagal, salin log), template (perpustakaan Bahasa Indonesia, variabel, buatan sendiri, impor/ekspor), lisensi (aktivasi online sekali, token offline, pindah PC, batas gratis), pengaturan (folder hasil, kualitas, model subtitle, cek update, laporan error anonim opt-in, backup/pulihkan).

Paket gratis: 5 video/batch, 3 klip/video, 20 SKU/proyek (ditampilkan sebelum proses).

## Teknologi

Electron 45 + React 19 + TypeScript + Vite (electron-vite) · Tailwind CSS 4 · electron-builder (NSIS + Portable x64) ·
FFmpeg (`ffmpeg-static`) & ffprobe (`ffprobe-static`) · whisper.cpp (binary resmi, diunduh CI) · sharp · SheetJS (`xlsx`) ·
SQLite (`sql.js`, WebAssembly) · IPC aman (`contextIsolation`, `sandbox`, tanpa `nodeIntegration`). Detail: [docs/ARSITEKTUR.md](docs/ARSITEKTUR.md).

## Menjalankan

```bash
npm ci
npm run dev          # mode pengembangan
npm test             # tes (butuh ffmpeg & ffprobe di /usr/local/bin untuk tes render)
npm run typecheck
npm run dist:win     # installer Windows di release/ (jalankan di Windows)
```

Untuk transkripsi saat pengembangan, ekstrak `whisper-bin-x64.zip` dari rilis whisper.cpp ke `resources/bin/whisper/`
atau isi lokasi `whisper-cli` di Pengaturan.

## CI (GitHub Actions)

`.github/workflows/build.yml`:
1. **Tes** di Ubuntu: typecheck, 100+ tes vitest (termasuk render FFmpeg dan sharp sungguhan), build.
2. **Windows**: unduh whisper.cpp resmi, build, paket NSIS + Portable, lalu **smoke test aplikasi terpaket**
   (`CreatorCommerceToolkit.exe --smoke-test`): FFmpeg, SQLite, render video 9:16, ekspor klip bersubtitle,
   batch foto sharp, Excel/CSV, dan transkripsi whisper.cpp dengan model tiny pada audio uji.
   Artefak: `CreatorCommerceToolkit-Windows-x64` (Setup + Portable + hasil smoke test).

## Lisensi aplikasi

- Token lisensi Ed25519 diverifikasi offline. Kunci publik di `src/main/core/license-public-key.ts`
  (atau variabel GitHub `LICENSE_PUBLIC_KEY` saat build).
- **Sebelum menjual, buat kunci sendiri:** `npm run license:init -- --force` lalu simpan `license-keys/` di tempat aman (tidak di-commit).
- Server aktivasi PHP untuk Hostinger: [`server/`](server/README.md). Aktivasi manual: `npm run license:issue -- --plan pro --device <ID>`.

## Website

Landing page statis (harga, modul, FAQ, draf syarat lisensi/refund/privasi): [`website/`](website/README.md).

## Batasan produk (sengaja tidak dibangun)

Bot upload, multi-akun, fake engagement, scraping, downloader konten platform, penghapus watermark orang lain,
AI video generation sebagai fitur utama, dan janji penghasilan/viral.

Font antarmuka & teks video: Inter (SIL Open Font License, `resources/fonts/OFL-Inter.txt`).
