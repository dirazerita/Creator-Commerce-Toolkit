# Server lisensi (PHP, untuk Hostinger)

Server kecil untuk aktivasi lisensi Creator Commerce Toolkit. Tidak memproses video/foto/katalog pengguna.
Butuh PHP 8.1+ dengan `pdo_sqlite` dan `sodium` (keduanya aktif bawaan di Hostinger).

## Pasang

1. Di komputer developer: `npm run license:init` → membuat `license-keys/` (rahasia, jangan di-commit) dan
   menulis kunci publik ke `src/main/core/license-public-key.ts`. Build ulang aplikasi setelah ini.
   (Atau simpan kunci publik di variabel GitHub `LICENSE_PUBLIC_KEY`; workflow memakainya saat build.)
2. Unggah folder `lisensi/` ke hosting, mis. `public_html/lisensi/`.
3. Salin `config.example.php` menjadi `config.local.php`, isi `secret_key_b64` dengan isi
   `license-keys/sodium-secret-key.b64`, dan arahkan `db_path` ke folder di luar `public_html` bila bisa.
4. Di aplikasi: Pengaturan → Alamat server lisensi = `https://domain-anda.com/lisensi`.

## Endpoint

| URL | Kirim (JSON, POST) | Balasan |
|---|---|---|
| `activate.php` | `{code, deviceId, deviceName?, appVersion?, transfer?}` | `{ok:true, token}` atau `{ok:false, error}` |
| `deactivate.php` | `{code, deviceId}` | `{ok:true}` |
| `admin.php` | `{token, action, ...}` (atau lewat CLI) | hasil aksi |

- Batas perangkat sesuai paket (Pro 1 PC, Studio 3 PC).
- **Pindah PC tanpa admin**: dari aplikasi lama tekan "Pindah PC", atau di PC baru centang "pindah dari PC lama"
  (perangkat terlama dilepas otomatis, dibatasi `max_transfers_per_30_days`).
- Token ditandatangani Ed25519; aplikasi memverifikasinya offline, jadi tetap jalan tanpa internet setelah aktivasi.

## Admin lewat SSH/CLI

```
php admin.php buat pro 12 "Nama Pembeli" email@contoh.id
php admin.php buat studio 12 "Nama Agensi"
php admin.php daftar
php admin.php perpanjang CCTP-XXXX-XXXX-XXXX-XXXX 12
php admin.php reset CCTP-XXXX-XXXX-XXXX-XXXX
php admin.php nonaktifkan CCTP-XXXX-XXXX-XXXX-XXXX
```

## Aktivasi manual tanpa server

Pengguna mengirim **ID perangkat** (halaman Lisensi). Admin menjalankan
`npm run license:issue -- --plan pro --device ID-PERANGKAT --name "Nama"` lalu mengirim token ke pengguna untuk ditempel.

## Belum ada

Integrasi pembayaran otomatis (Midtrans/Xendit/lainnya) yang membuat kode setelah bayar belum dibuat; untuk sekarang
kode dibuat manual dengan `admin.php buat`.
