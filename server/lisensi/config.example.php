<?php
// Salin file ini menjadi config.local.php lalu isi. JANGAN unggah config.local.php ke repo publik.
return [
    // Isi dari license-keys/sodium-secret-key.b64 (hasil: npm run license:init). Rahasia!
    'secret_key_b64' => '',
    // Lokasi database SQLite. Sebaiknya di luar public_html, mis. __DIR__ . '/../../lisensi-data/lisensi.sqlite'
    'db_path' => __DIR__ . '/data/lisensi.sqlite',
    // Token admin untuk admin.php (minimal 24 karakter acak). Kosongkan untuk menonaktifkan admin.php lewat web.
    'admin_token' => '',
    // Batas pindah PC mandiri per lisensi dalam 30 hari.
    'max_transfers_per_30_days' => 3,
    // Batas permintaan aktivasi per IP per jam.
    'rate_limit_per_hour' => 30,
];
