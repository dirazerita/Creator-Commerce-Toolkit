<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

// POST {code, deviceId} -> {ok:true}. Melepas lisensi dari satu PC agar bisa dipakai di PC lain.
$in = cct_input();
cct_rate_limit();
$code = cct_clean_code($in['code'] ?? '');
$device = cct_clean_device($in['deviceId'] ?? '');
cct_find_license($code);
cct_db()->prepare("UPDATE activations SET active = 0, released_at = ?, release_reason = 'dilepas' WHERE code = ? AND device_id = ? AND active = 1")
    ->execute([cct_now(), $code, $device]);
cct_json(['ok' => true]);
